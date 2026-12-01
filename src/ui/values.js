// BSSTrade — lecture des valeurs de bssmvalues.com et calcul d'un échange.
// Marche dans l'appli (window.NT) et dans Node pour les tests (module.exports).
(function (root) {
  'use strict';

  // Unité du site : le "Sign" (1 Sign = la valeur d'un Star Sign)
  const UNIT = 'Signs';
  const PREFIX = /^(>=|=>|≥|<=|=<|≤|>|<|~|≈)\s*/;
  const UNKNOWN_TEXT = /^(tbd|n\/?a|none|no real value yet|o\/c|offers?|\?+|-+)$/i;

  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

  // Petit calcul + - * / ( ) sans eval
  function arith(src) {
    const s = String(src).replace(/\s+/g, '');
    if (!s || !/^[0-9.+\-*/()]+$/.test(s)) return null;
    let i = 0;
    const factor = () => {
      if (s[i] === '(') { i++; const v = expr(); if (s[i] !== ')') throw new Error('par'); i++; return v; }
      if (s[i] === '-') { i++; return -factor(); }
      if (s[i] === '+') { i++; return factor(); }
      const m = /^(\d+(\.\d*)?|\.\d+)/.exec(s.slice(i));
      if (!m) throw new Error('num');
      i += m[0].length;
      return parseFloat(m[0]);
    };
    const term = () => {
      let v = factor();
      while (s[i] === '*' || s[i] === '/') { const op = s[i++]; const r = factor(); v = op === '*' ? v * r : v / r; }
      return v;
    };
    const expr = () => {
      let v = term();
      while (s[i] === '+' || s[i] === '-') { const op = s[i++]; const r = term(); v = op === '+' ? v + r : v - r; }
      return v;
    };
    try { const v = expr(); return i === s.length && Number.isFinite(v) ? v : null; } catch { return null; }
  }

  // Une valeur du site : "3.5", ">=100", "TBD", ">={Bee Cub}+{Snow Cub}", "2*{Noob Cub}"…
  // lookup(nom) renvoie la valeur moyenne d'un sticker (ou null)
  function parseSide(raw, lookup) {
    if (raw === null || raw === undefined) return null;
    let s = String(raw).trim();
    if (!s) return null;
    let bound = null;
    const m = PREFIX.exec(s);
    if (m) { bound = /[>≥]/.test(m[1]) ? 'min' : /[<≤]/.test(m[1]) ? 'max' : 'approx'; s = s.slice(m[0].length).trim(); }
    if (UNKNOWN_TEXT.test(s)) return { unknown: true, text: s };
    let bad = false;
    const refs = [];
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*[xX*×]?\s*\{/g, '$1*{');
    s = s.replace(/\{([^}]+)\}/g, (_, n) => {
      const v = lookup ? lookup(n.trim()) : null;
      refs.push(n.trim());
      if (v === null || v === undefined) { bad = true; return '0'; }
      return '(' + v + ')';
    });
    if (bad) return { unknown: true, text: String(raw).trim() };
    s = s.replace(/(\d),(\d)/g, '$1.$2');
    const v = arith(s);
    if (v === null) return { unknown: true, text: String(raw).trim() };
    return { value: v, bound, refs };
  }

  // Valeur d'un objet : { min, max, mid, plus (vaut au moins…), unknown, text, refs }
  function evalEntry(rawMin, rawMax, expression, lookup) {
    let lo = parseSide(rawMin, lookup);
    let hi = parseSide(rawMax, lookup);
    let note = null;
    if (expression) {
      const ex = String(expression).trim();
      if (/\{|\d/.test(ex)) { const e = parseSide(ex, lookup); if (e && !e.unknown) { lo = e; hi = null; } }
      else note = ex;
    }
    let min = lo && !lo.unknown ? lo.value : null;
    let max = hi && !hi.unknown ? hi.value : null;
    if (min === null && max === null) {
      return { unknown: true, text: (lo && lo.text) || (hi && hi.text) || note || 'Pas de valeur', note };
    }
    if (min === null) min = max;
    if (max === null) max = min;
    if (min > max) [min, max] = [max, min];
    const plus = !!(lo && lo.bound === 'min' && (!hi || hi.unknown || hi.value === lo.value));
    const capped = !!((lo && lo.bound === 'max') || (hi && hi.bound === 'max'));
    const refs = [...((lo && lo.refs) || []), ...((hi && hi.refs) || [])];
    return { unknown: false, min, max, mid: (min + max) / 2, plus, capped, refs, note };
  }

  function imagePath(image, name) {
    if (image) return String(image).replace('/static/images/', '/images/');
    return '/images/' + String(name).replace(/\s+/g, '_') + '.webp';
  }

  // Évolution sur ~30 jours, en % (null si pas assez d'historique)
  function trendOf(history, current, lookup, now) {
    if (!Array.isArray(history) || history.length < 2 || !current || current.unknown || !(current.mid > 0)) return null;
    const ref = (now || Date.now()) - 30 * 86400000;
    let best = null;
    for (const h of history) {
      const t = Date.parse(h.date);
      if (!Number.isFinite(t) || t > ref) continue;
      if (!best || t > Date.parse(best.date)) best = h;
    }
    if (!best) best = history[0];
    const old = evalEntry(best.value_min, best.value_max, null, lookup);
    if (old.unknown || !(old.mid > 0)) return null;
    const pct = (current.mid - old.mid) / old.mid * 100;
    return { pct, since: best.date };
  }

  // ---------- Catalogue ----------
  function buildCatalog(data, now) {
    const items = new Map();       // id -> objet (sticker ou variante de beequip)
    const stickers = [];
    const beequips = [];
    const groups = [];
    const byName = new Map();      // nom/acronyme normalisé -> sticker

    const sticker = data && data.Sticker && data.Sticker.groups ? data.Sticker.groups : {};
    for (const [group, g] of Object.entries(sticker)) {
      const list = [];
      for (const [name, it] of Object.entries((g && g.items) || {})) {
        const s = {
          kind: 'sticker', id: 's:' + name, name, group, image: imagePath(it.image, name),
          acronyms: it.acronyms || null, demand: typeof it.demand === 'number' ? it.demand : null,
          updated: it.last_updated || null, history: it.history || [], rawMin: it.value_min, rawMax: it.value_max,
          expression: it.value_expression || null,
        };
        s.search = norm(name + ' ' + (s.acronyms || '') + ' ' + group);
        list.push(s); stickers.push(s); items.set(s.id, s);
        byName.set(norm(name), s);
      }
      groups.push({ name: group, icon: g && g.icon ? imagePath(g.icon, group) : (list[0] && list[0].image), count: list.length });
    }
    for (const s of stickers) if (s.acronyms && !byName.has(norm(s.acronyms))) byName.set(norm(s.acronyms), s);

    // valeur d'un sticker par son nom (les formules du site parlent de {Bee Cub}, {Snow Cub}…)
    const resolving = new Set();
    const lookup = (n) => {
      const s = byName.get(norm(n));
      if (!s) return null;
      if (s.val) return s.val.unknown ? null : s.val.mid;
      if (resolving.has(s.id)) return null;
      resolving.add(s.id);
      s.val = evalEntry(s.rawMin, s.rawMax, s.expression, lookup);
      resolving.delete(s.id);
      return s.val.unknown ? null : s.val.mid;
    };
    for (const s of stickers) { if (!s.val) lookup(s.name); if (!s.val) s.val = evalEntry(s.rawMin, s.rawMax, s.expression, lookup); }
    for (const s of stickers) s.trend = trendOf(s.history, s.val, lookup, now);

    const bq = data && data.Beequip ? data.Beequip : {};
    for (const [name, it] of Object.entries(bq)) {
      const b = { kind: 'beequip-group', id: 'g:' + name, name, image: imagePath(it.image, name), beesmas: !!it.is_beesmas, updated: it.last_updated || null, groups: [] };
      let best = 0; let count = 0;
      for (const [sg, variants] of Object.entries(it.stat_groups || {})) {
        const grp = { name: sg, variants: [] };
        for (const [vn, v] of Object.entries(variants || {})) {
          const isNote = typeof v.value_expression === 'string' && /^note$/i.test(v.value_expression.trim());
          const e = {
            kind: 'beequip', id: 'b:' + name + '|' + sg + '|' + vn, name, variant: vn, statGroup: sg, image: b.image,
            demand: typeof v.demand === 'number' ? v.demand : null, history: v.history || [], rawMin: v.value_min, rawMax: v.value_max,
            expression: v.value_expression || null, note: isNote, beesmas: b.beesmas,
          };
          e.val = isNote ? { unknown: true, text: 'Note', note: vn } : evalEntry(e.rawMin, e.rawMax, e.expression, lookup);
          e.trend = trendOf(e.history, e.val, lookup, now);
          e.search = norm(name + ' ' + vn + ' ' + sg);
          if (!e.val.unknown) best = Math.max(best, e.val.max);
          if (!isNote) { items.set(e.id, e); count++; }
          grp.variants.push(e);
        }
        b.groups.push(grp);
      }
      b.best = best; b.count = count;
      b.search = norm(name + ' ' + b.groups.map((g) => g.name).join(' '));
      beequips.push(b);
      items.set(b.id, b);
    }
    return { items, stickers, beequips, groups, lookup, byName };
  }

  // ---------- Échange ----------
  // side = [{ id, qty }], mode = 'mid' | 'low' | 'high'
  function sideTotal(side, cat, mode) {
    const r = { value: 0, min: 0, max: 0, count: 0, unknown: [], plus: [], missing: [], lines: [] };
    for (const line of side || []) {
      const qty = Math.max(1, Math.round(line.qty || 1));
      r.count += qty;
      const it = cat.items.get(line.id);
      if (!it || it.kind === 'beequip-group') { r.missing.push(line); continue; }
      const v = it.val;
      if (!v || v.unknown) { r.unknown.push(it); r.lines.push({ it, qty, value: null }); continue; }
      const one = mode === 'low' ? v.min : mode === 'high' ? v.max : v.mid;
      r.value += one * qty; r.min += v.min * qty; r.max += v.max * qty;
      if (v.plus) r.plus.push(it);
      r.lines.push({ it, qty, value: one * qty });
    }
    return r;
  }

  // fair = écart (en %) sous lequel on dit "équitable"
  function verdict(give, get, cat, opts) {
    const o = Object.assign({ mode: 'mid', fair: 5 }, opts || {});
    const g = sideTotal(give, cat, o.mode);
    const r = sideTotal(get, cat, o.mode);
    const diff = r.value - g.value;
    let pct;
    if (g.value > 0) pct = diff / g.value * 100;
    else pct = r.value > 0 ? Infinity : 0;
    let level;
    if (g.count === 0 && r.count === 0) level = 'empty';
    else if (g.value === 0 && r.value === 0) level = 'unknown';
    else if (Math.abs(pct) <= o.fair) level = 'fair';
    else if (pct > 0) level = pct >= 25 ? 'bigwin' : 'win';
    else level = pct <= -25 ? 'bigloss' : 'loss';
    const worst = r.min - g.max;   // tout ce que tu reçois au prix bas, ce que tu donnes au prix haut
    const best = r.max - g.min;
    return { give: g, get: r, diff, pct, level, worst, best, mode: o.mode, fair: o.fair };
  }

  // ---------- Affichage ----------
  function fmt(v, opts) {
    if (v === null || v === undefined || !Number.isFinite(v)) return '?';
    const a = Math.abs(v);
    const digits = a === 0 ? 0 : a < 0.1 ? 3 : a < 10 ? 2 : a < 1000 ? 1 : 0;
    const s = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: digits }).format(v);
    return opts && opts.sign && v > 0 ? '+' + s : s;
  }
  function fmtRange(val) {
    if (!val || val.unknown) return '';
    if (val.min === val.max) return fmt(val.min) + (val.plus ? ' ou plus' : '');
    return fmt(val.min) + ' – ' + fmt(val.max);
  }
  const DEMAND = ['Aucune demande', 'Demande très faible', 'Demande faible', 'Demande moyenne', 'Forte demande', 'Très forte demande'];

  const NT = { UNIT, norm, arith, parseSide, evalEntry, buildCatalog, sideTotal, verdict, fmt, fmtRange, imagePath, trendOf, DEMAND };
  if (typeof module !== 'undefined' && module.exports) module.exports = NT;
  else root.NT = NT;
})(typeof window !== 'undefined' ? window : globalThis);
