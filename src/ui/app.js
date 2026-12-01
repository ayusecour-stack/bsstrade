// BSSTrade — interface : les deux côtés de l'échange, le verdict et le choix des objets
(() => {
  'use strict';
  window.__errors = [];
  window.addEventListener('error', (e) => window.__errors.push(String(e.message)));
  window.addEventListener('unhandledrejection', (e) => window.__errors.push(String(e.reason && e.reason.message || e.reason)));

  const NT = window.NT;
  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
  const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = NT.fmt;
  const SIDES = { give: 'Tu donnes', get: 'Tu reçois' };

  const I = {
    plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
    minus: '<svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>',
    x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    up: '<svg viewBox="0 0 24 24"><path d="M4 17l6-6 4 4 6-7M14 8h6v6"/></svg>',
    down: '<svg viewBox="0 0 24 24"><path d="M4 7l6 6 4-4 6 7M14 16h6v-6"/></svg>',
    equal: '<svg viewBox="0 0 24 24"><path d="M5 9h14M5 15h14"/></svg>',
    scale: '<svg viewBox="0 0 24 24"><path d="M12 3v18M7 21h10M5 7h14M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z"/></svg>',
    help: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5h.01"/></svg>',
    warn: '<svg viewBox="0 0 24 24"><path d="M12 3l10 18H2zM12 10v5M12 18h.01"/></svg>',
    info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/></svg>',
    ok: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.5 2.5L16 9.5"/></svg>',
    chev: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
    back: '<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>',
    bq: '<svg viewBox="0 0 24 24"><path d="M12 3l2.6 5.6 6 .7-4.4 4.1 1.2 6L12 16.5 6.6 19.4l1.2-6L3.4 9.3l6-.7z"/></svg>',
    grid: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></svg>',
  };

  // ---------- Réglages et échange gardés sur le PC ----------
  const S = Object.assign({ mode: 'mid', fair: 5 }, read('nt.settings'));
  let trade = Object.assign({ give: [], get: [] }, read('nt.trade'));
  if (!Array.isArray(trade.give)) trade.give = [];
  if (!Array.isArray(trade.get)) trade.get = [];
  function read(k) { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } }
  const saveSettings = () => localStorage.setItem('nt.settings', JSON.stringify(S));
  const saveTrade = () => localStorage.setItem('nt.trade', JSON.stringify(trade));

  let cat = null;
  let vs = { fetchedAt: 0, source: 'none', error: null, loading: false };
  const pk = { side: 'give', view: 'all', prev: 'all', q: '', sort: 'value', added: 0, bqFilter: '' };

  // ---------- Petites aides d'affichage ----------
  const imgUrl = (p) => 'nt-img://i/?u=' + encodeURIComponent(p || '');
  const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const imgHtml = (it) => `<img loading="lazy" src="${imgUrl(it.image)}" alt="" data-ph="${esc(initials(it.name))}">`;
  // image introuvable : on met les initiales à la place
  document.addEventListener('error', (e) => {
    const t = e.target;
    if (t && t.tagName === 'IMG' && t.dataset && t.dataset.ph !== undefined) t.replaceWith(el('div', 'ph', esc(t.dataset.ph)));
  }, true);

  const pick = (v) => (S.mode === 'low' ? v.min : S.mode === 'high' ? v.max : v.mid);
  function variantHtml(v) {
    return esc(v)
      .replace(/\{HB\}/g, '<span class="tag hb" title="Bonus de ruche (Hive Bonus)">HB</span>')
      .replace(/\{\+Ability from wax\}/gi, '<span class="tag wax" title="Capacité ajoutée par une cire">+CAPACITÉ</span>')
      .replace(/\{([^}]+)\}/g, '<span class="tag">$1</span>');
  }
  const variantText = (v) => String(v || '').replace(/\{HB\}/g, '[HB]').replace(/\{\+Ability from wax\}/gi, '[+capacité cire]').replace(/\{([^}]+)\}/g, '[$1]');
  function unknownText(v) {
    const t = String((v && v.text) || '').trim();
    if (/^tbd$/i.test(t)) return 'Pas encore de valeur';
    if (/no real value/i.test(t)) return 'Pas de vraie valeur';
    return 'Valeur inconnue';
  }
  function valHtml(it, qty) {
    const v = it.val;
    if (!v || v.unknown) return { cls: 'unk', html: esc(unknownText(v)) };
    const one = pick(v);
    const pre = v.plus ? '≥ ' : v.capped ? '≤ ' : '';
    if (qty > 1) return { cls: '', html: `${pre}${fmt(one * qty)} <small>Signs · ${fmt(one)} ×${qty}</small>` };
    return { cls: '', html: `${pre}${fmt(one)} <small>Signs</small>` };
  }
  function demandHtml(d) {
    if (d === null || d === undefined) return '';
    const n = Math.max(0, Math.min(5, Math.round(d)));
    let h = `<span class="demand d${n}" title="${esc(NT.DEMAND[n])} (${n}/5)">`;
    for (let i = 0; i < 5; i++) h += `<i class="${i < n ? 'on' : ''}"></i>`;
    return h + '</span>';
  }
  const dateFr = (d) => { const t = new Date(d); return isNaN(t) ? '' : t.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }); };
  function trendHtml(t) {
    if (!t || !Number.isFinite(t.pct) || Math.abs(t.pct) < 3) return '';
    const up = t.pct > 0;
    return `<span class="trend ${up ? 'up' : 'down'}" title="${up ? 'Monte' : 'Baisse'} depuis le ${esc(dateFr(t.since))} : ${fmt(t.pct, { sign: true })} %">${up ? '▲' : '▼'} ${fmt(Math.abs(Math.round(t.pct)))} %</span>`;
  }
  function itemTitle(it) {
    const v = it.val;
    const parts = [it.name + (it.variant ? ' — ' + variantText(it.variant) : '')];
    if (it.statGroup) parts.push(it.statGroup);
    if (v && !v.unknown) parts.push('Valeur : ' + NT.fmtRange(v) + ' Signs' + (v.plus ? ' (au moins)' : ''));
    else parts.push(unknownText(v) + (v && v.text ? ' (' + v.text + ')' : ''));
    if (it.demand !== null && it.demand !== undefined) parts.push(NT.DEMAND[Math.round(it.demand)] + ' (' + it.demand + '/5)');
    if (it.trend && Number.isFinite(it.trend.pct)) parts.push('Depuis le ' + dateFr(it.trend.since) + ' : ' + fmt(it.trend.pct, { sign: true }) + ' %');
    if (it.group) parts.push('Catégorie : ' + it.group);
    return parts.join('\n');
  }
  let toastT = 0;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1800); }

  // ---------- Les deux côtés ----------
  function renderSide(side, popIndex) {
    const box = $('#' + side + 'Slots');
    const lines = trade[side];
    const frag = document.createDocumentFragment();
    lines.forEach((line, i) => {
      const it = cat && cat.items.get(line.id);
      const s = el('div', 'slot filled');
      s.dataset.i = i;
      const rm = `<button class="rm" data-act="rm" title="Retirer">${I.x}</button>`;
      if (!it) {
        s.classList.add('missing');
        s.innerHTML = rm + `<div class="img"><div class="ph">?</div></div><div class="s-name">${esc(line.name || 'Objet')}</div><div class="s-var">${cat ? 'n’est plus sur le site' : 'chargement…'}</div>`;
      } else {
        const v = valHtml(it, line.qty);
        s.title = itemTitle(it);
        s.innerHTML = rm
          + `<div class="qty"><b>×${line.qty}</b><button data-act="dec" title="Un de moins">${I.minus}</button><button data-act="inc" title="Un de plus">${I.plus}</button></div>`
          + `<div class="img">${imgHtml(it)}</div>`
          + `<div class="s-name">${esc(it.name)}</div>`
          + (it.variant ? `<div class="s-var">${variantHtml(it.variant)}</div>` : '')
          + `<div class="s-val ${v.cls}">${v.html}</div>`
          + `<div class="s-meta">${demandHtml(it.demand)}${trendHtml(it.trend)}</div>`;
      }
      if (i === popIndex) s.classList.add('pop');
      frag.appendChild(s);
    });
    const empties = Math.max(1, 6 - lines.length);
    for (let k = 0; k < empties; k++) {
      const b = el('button', 'slot empty' + (k === 0 ? ' first' : ''));
      b.dataset.act = 'add';
      b.title = 'Ajouter un objet : ' + SIDES[side].toLowerCase();
      b.innerHTML = `<span class="plus">${I.plus}</span>` + (k === 0 ? '<span>Ajouter un objet</span>' : '');
      if (k > 0) b.style.opacity = String(Math.max(0.25, 0.7 - k * 0.08));
      frag.appendChild(b);
    }
    box.replaceChildren(frag);
    const n = lines.reduce((a, l) => a + l.qty, 0);
    $('#' + side + 'Count').textContent = n ? `${n} objet${n > 1 ? 's' : ''}${lines.length !== n ? ` (${lines.length} différent${lines.length > 1 ? 's' : ''})` : ''}` : 'Aucun objet';
  }

  function renderTrade(pop) {
    renderSide('give', pop && pop.side === 'give' ? pop.i : -1);
    renderSide('get', pop && pop.side === 'get' ? pop.i : -1);
    renderVerdict();
  }

  // ---------- Verdict ----------
  function renderVerdict() {
    const vd = cat ? NT.verdict(trade.give, trade.get, cat, { mode: S.mode, fair: S.fair }) : null;
    const g = vd ? vd.give : { value: 0, min: 0, max: 0, count: 0 };
    const r = vd ? vd.get : { value: 0, min: 0, max: 0, count: 0 };
    const level = vd ? vd.level : 'empty';
    $('#giveTotal').textContent = fmt(g.value);
    $('#getTotal').textContent = fmt(r.value);
    $('#giveRange').textContent = g.count && g.min !== g.max ? `de ${fmt(g.min)} à ${fmt(g.max)}` : '';
    $('#getRange').textContent = r.count && r.min !== r.max ? `de ${fmt(r.min)} à ${fmt(r.max)}` : '';

    const box = $('#verdict');
    box.className = 'verdict ' + level;
    const pctTxt = vd && Number.isFinite(vd.pct) ? fmt(Math.round(vd.pct * 10) / 10, { sign: true }) + ' %' : '';
    let icon = I.scale, label = '', amount = '', pct = '', sub = '';
    if (!cat && vs.error && !vs.loading) { icon = I.warn; label = 'PAS DE VALEURS'; amount = 'Site injoignable'; sub = `Impossible de récupérer les valeurs de bssmvalues.com (${esc(vs.error)}). Vérifie ta connexion : l’appli réessaie toute seule, ou clique sur ↻ en haut.`; }
    else if (!cat) { label = 'CHARGEMENT'; amount = '…'; sub = 'Récupération des valeurs de bssmvalues.com.'; }
    else if (level === 'empty') { label = 'PRÊT'; amount = 'Ajoute des objets'; sub = 'Mets à gauche ce que tu donnes et à droite ce que tu reçois : le résultat s’affiche ici.'; }
    else if (level === 'unknown') { icon = I.help; label = 'VALEUR INCONNUE'; amount = '?'; sub = 'Les objets choisis n’ont pas encore de valeur sur le site.'; }
    else {
      amount = `${fmt(vd.diff, { sign: true })}<small>Signs</small>`;
      if (level === 'fair') {
        icon = I.equal; label = 'ÉCHANGE ÉQUITABLE'; pct = Math.abs(vd.diff) < 1e-9 ? 'pile pareil' : `${pctTxt} · presque pareil`;
        sub = vd.diff >= 0 ? 'Les deux côtés valent à peu près pareil.' : `Presque pareil : il manque ${fmt(-vd.diff)} Signs de son côté pour être pile à égalité.`;
      } else if (level === 'win' || level === 'bigwin') {
        icon = I.up; label = level === 'bigwin' ? 'TU GAGNES GROS' : 'TU GAGNES';
        pct = Number.isFinite(vd.pct) ? `${pctTxt} de valeur` : 'tu ne donnes rien';
        sub = `Tu reçois ${fmt(r.value)} Signs pour ${fmt(g.value)} donnés.`;
      } else {
        icon = I.down; label = level === 'bigloss' ? 'TU PERDS GROS' : 'TU PERDS';
        pct = `${pctTxt} de valeur`;
        sub = `Il faudrait ${fmt(-vd.diff)} Signs de plus de son côté pour que ce soit équitable.`;
      }
    }
    box.innerHTML = `<div class="v-icon">${icon}</div><div class="v-label">${label}</div><div class="v-amount">${amount}</div>`
      + (pct ? `<div class="v-pct">${pct}</div>` : '') + (sub ? `<p class="v-sub">${sub}</p>` : '');

    // balance : penche du côté qui vaut le plus
    const big = Math.max(g.value, r.value);
    const deg = big > 0 ? Math.max(-1, Math.min(1, (r.value - g.value) / big)) * 16 : 0;
    const th = deg * Math.PI / 180, L = 88, cx = 130, cy = 43.5;
    $('#scBeam').style.transform = `rotate(${deg}deg)`;
    $('#scPanL').style.transform = `translate(${cx - L * Math.cos(th)}px, ${cy - L * Math.sin(th)}px)`;
    $('#scPanR').style.transform = `translate(${cx + L * Math.cos(th)}px, ${cy + L * Math.sin(th)}px)`;
    $('#scTxtL').textContent = fmt(g.value);
    $('#scTxtR').textContent = fmt(r.value);

    // comparaison
    const tot = g.value + r.value;
    const gp = tot > 0 ? g.value / tot * 100 : 50;
    let cmp = `<div class="row give"><span>Tu donnes</span><b>${fmt(g.value)} Signs</b></div>`
      + `<div class="bar"><i class="g" style="width:${gp}%"></i><i class="r" style="width:${100 - gp}%"></i></div>`
      + `<div class="row get"><span>Tu reçois</span><b>${fmt(r.value)} Signs</b></div>`;
    if (vd && level !== 'empty' && level !== 'unknown' && Math.abs(vd.best - vd.worst) > 1e-9) {
      cmp += `<div class="range">Avec les fourchettes du site, l’écart va de <b>${fmt(vd.worst, { sign: true })}</b> (pire cas) à <b>${fmt(vd.best, { sign: true })}</b> (meilleur cas).</div>`;
    }
    $('#compare').innerHTML = cmp;
    renderNotes(vd);
  }

  function names(list, max) {
    const uniq = [...new Map(list.map((it) => [it.id, it])).values()];
    const n = uniq.slice(0, max || 3).map((it) => '<b>' + esc(it.name + (it.variant ? ' (' + variantText(it.variant) + ')' : '')) + '</b>').join(', ');
    return uniq.length > (max || 3) ? n + ` et ${uniq.length - (max || 3)} autre(s)` : n;
  }
  function renderNotes(vd) {
    const out = [];
    const ul = $('#notes');
    if (!vd || vd.level === 'empty') { ul.innerHTML = ''; return; }
    const unk = [...vd.give.unknown, ...vd.get.unknown];
    if (unk.length) out.push(['warn', I.warn, `${names(unk)} : pas de valeur sur le site, pas compté dans le calcul.`]);
    const miss = vd.give.missing.length + vd.get.missing.length;
    if (miss) out.push(['bad', I.warn, `${miss} objet${miss > 1 ? 's ne sont' : ' n’est'} plus sur le site : retire-${miss > 1 ? 'les' : 'le'}.`]);
    const lowDemand = vd.get.lines.filter((l) => l.it.demand !== null && l.it.demand <= 1 && l.value > 0).map((l) => l.it);
    if (lowDemand.length) out.push(['warn', I.warn, `${names(lowDemand)} se revend mal (demande faible) : garde-le seulement s’il te plaît.`]);
    const falling = vd.get.lines.filter((l) => l.it.trend && l.it.trend.pct <= -15).map((l) => l.it);
    if (falling.length) out.push(['bad', I.down, `${names(falling)} baisse en ce moment (${fmt(Math.round(falling[0].trend.pct))} % en ~30 jours).`]);
    const rising = vd.give.lines.filter((l) => l.it.trend && l.it.trend.pct >= 15).map((l) => l.it);
    if (rising.length) out.push(['warn', I.up, `${names(rising)} que tu donnes monte en ce moment (${fmt(Math.round(rising[0].trend.pct), { sign: true })} % en ~30 jours).`]);
    const plus = [...vd.give.plus, ...vd.get.plus];
    if (plus.length) out.push(['info', I.info, `${names(plus)} : le site donne un prix minimum (≥), ça peut valoir plus.`]);
    if (!out.length && (vd.level === 'win' || vd.level === 'bigwin' || vd.level === 'fair')) out.push(['good', I.ok, 'Rien de suspect : toutes les valeurs sont connues.']);
    ul.innerHTML = out.slice(0, 4).map(([c, ic, t]) => `<li class="${c}">${ic}<span>${t}</span></li>`).join('');
  }

  // ---------- Modifier l'échange ----------
  function addItem(id, side) {
    side = side || pk.side;
    const it = cat && cat.items.get(id);
    if (!it || it.kind === 'beequip-group') return null;
    const lines = trade[side];
    let i = lines.findIndex((l) => l.id === id);
    if (i >= 0) lines[i].qty = Math.min(999, lines[i].qty + 1);
    else { lines.push({ id, qty: 1, name: it.name, variant: it.variant || null }); i = lines.length - 1; }
    saveTrade();
    renderTrade({ side, i });
    return it;
  }
  function slotClick(side, e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'add') { openPicker(side); return; }
    const s = b.closest('.slot');
    const i = Number(s && s.dataset.i);
    const line = trade[side][i];
    if (!line) return;
    if (act === 'rm') trade[side].splice(i, 1);
    else if (act === 'inc') line.qty = Math.min(999, line.qty + 1);
    else if (act === 'dec') { line.qty -= 1; if (line.qty <= 0) trade[side].splice(i, 1); }
    saveTrade();
    renderTrade();
  }
  $('#giveSlots').addEventListener('click', (e) => slotClick('give', e));
  $('#getSlots').addEventListener('click', (e) => slotClick('get', e));
  document.querySelectorAll('[data-clear]').forEach((b) => b.addEventListener('click', () => { trade[b.dataset.clear] = []; saveTrade(); renderTrade(); }));
  $('#btnSwap').addEventListener('click', () => { trade = { give: trade.get, get: trade.give }; saveTrade(); renderTrade(); toast('Côtés inversés'); });
  $('#btnClear').addEventListener('click', () => { if (!trade.give.length && !trade.get.length) return; trade = { give: [], get: [] }; saveTrade(); renderTrade(); toast('Échange vidé'); });
  $('#btnCopy').addEventListener('click', async () => {
    if (!cat || (!trade.give.length && !trade.get.length)) { toast('Ajoute d’abord des objets'); return; }
    await window.nt.copy(summaryText());
    toast('Résumé copié : colle-le où tu veux');
  });

  function summaryText() {
    const vd = NT.verdict(trade.give, trade.get, cat, { mode: S.mode, fair: S.fair });
    const side = (t) => t.lines.map((l) => `  • ${l.qty > 1 ? l.qty + 'x ' : ''}${l.it.name}${l.it.variant ? ' [' + variantText(l.it.variant) + ']' : ''} : ${l.value === null ? 'pas de valeur' : fmt(l.value) + ' Signs'}`).join('\n') || '  (rien)';
    const res = {
      fair: 'échange équitable', win: 'je gagne', bigwin: 'je gagne gros', loss: 'je perds', bigloss: 'je perds gros', unknown: 'valeur inconnue', empty: '—',
    }[vd.level];
    const pct = Number.isFinite(vd.pct) ? ` (${fmt(Math.round(vd.pct * 10) / 10, { sign: true })} %)` : '';
    return `Échange Bee Swarm (valeurs bssmvalues.com)\nJe donne : ${fmt(vd.give.value)} Signs\n${side(vd.give)}\nJe reçois : ${fmt(vd.get.value)} Signs\n${side(vd.get)}\nRésultat : ${res}, ${fmt(vd.diff, { sign: true })} Signs${pct}`;
  }

  // ---------- Choix des objets ----------
  const picker = $('#picker');
  function openPicker(side, view) {
    if (!cat) { toast('Les valeurs chargent encore…'); return; }
    pk.side = side || pk.side; pk.added = 0; pk.q = ''; pk.bqFilter = '';
    if (view) pk.view = view;
    $('#pkSearch').value = '';
    $('#pkAdded').innerHTML = 'Clique sur un objet pour l’ajouter. Tu peux en ajouter plusieurs d’affilée.';
    picker.hidden = false;
    renderPicker();
    setTimeout(() => $('#pkSearch').focus(), 30);
  }
  function closePicker() { picker.hidden = true; }
  $('#pkClose').addEventListener('click', closePicker);
  $('#pkDone').addEventListener('click', closePicker);
  picker.addEventListener('mousedown', (e) => { if (e.target === picker) closePicker(); });
  $('#pkSide').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-side]');
    if (!b) return;
    pk.side = b.dataset.side; renderPicker(true);
  });
  $('#pkSearch').addEventListener('input', (e) => {
    pk.q = e.target.value;
    if (pk.view.startsWith('bq:') && pk.q) pk.view = pk.prev || 'all';
    renderPickerNav();
    renderPickerMain();
  });
  $('#pkSearch').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const c = $('#pkGrid [data-id], #pkGrid [data-bq]'); if (c) c.click(); }
  });
  $('#pkSort').addEventListener('change', (e) => { pk.sort = e.target.value; renderPickerMain(); });

  function countIn(side, test) { return trade[side].reduce((a, l) => a + (test(l.id) ? l.qty : 0), 0); }

  function renderPicker(keepScroll) {
    document.querySelectorAll('#pkSide button').forEach((b) => b.classList.toggle('on', b.dataset.side === pk.side));
    picker.style.setProperty('--side-accent', pk.side === 'give' ? 'var(--give)' : 'var(--get)');
    $('#pkSort').value = pk.sort;
    renderPickerNav();
    renderPickerMain(keepScroll);
  }

  function renderPickerNav() {
    const nav = $('#pkNav');
    const cur = pk.q ? '' : (pk.view.startsWith('bq:') ? 'beequips' : pk.view);
    let h = '<h4>STICKERS</h4>';
    h += `<button data-view="all" class="${cur === 'all' ? 'on' : ''}"><span class="ni">${I.grid}</span><span>Tous les stickers</span><em>${cat.stickers.length}</em></button>`;
    for (const g of cat.groups) {
      h += `<button data-view="group:${esc(g.name)}" class="${cur === 'group:' + g.name ? 'on' : ''}"><img loading="lazy" src="${imgUrl(g.icon)}" alt="" data-ph=""><span>${esc(g.name)}</span><em>${g.count}</em></button>`;
    }
    h += '<h4>BEEQUIPS</h4>';
    h += `<button data-view="beequips" class="${cur === 'beequips' ? 'on' : ''}"><span class="ni">${I.bq}</span><span>Tous les beequips</span><em>${cat.beequips.length}</em></button>`;
    nav.innerHTML = h;
  }
  $('#pkNav').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-view]');
    if (!b) return;
    pk.view = b.dataset.view; pk.q = ''; $('#pkSearch').value = '';
    renderPicker();
  });

  function sortItems(list) {
    const val = (it) => (it.kind === 'beequip-group' ? it.best : it.val && !it.val.unknown ? pick(it.val) : -1);
    const by = {
      value: (a, b) => val(b) - val(a) || a.name.localeCompare(b.name),
      'value-asc': (a, b) => (val(a) < 0) - (val(b) < 0) || val(a) - val(b) || a.name.localeCompare(b.name),
      name: (a, b) => a.name.localeCompare(b.name) || String(a.variant || '').localeCompare(String(b.variant || '')),
      demand: (a, b) => (b.demand ?? -1) - (a.demand ?? -1) || val(b) - val(a),
    }[pk.sort] || ((a, b) => val(b) - val(a));
    return list.slice().sort(by);
  }

  function cardHtml(it) {
    if (it.kind === 'beequip-group') {
      const n = countIn(pk.side, (id) => id.startsWith('b:' + it.name + '|'));
      return `<button class="card" data-bq="${esc(it.name)}" title="${esc(it.name)} : ${it.count} variantes">`
        + (n ? `<span class="badge">×${n}</span>` : '') + `<span class="more">${I.chev}</span>`
        + `<div class="img">${imgHtml(it)}</div><div class="c-name">${esc(it.name)}</div>`
        + `<div class="c-var">${it.count} variante${it.count > 1 ? 's' : ''}${it.beesmas ? ' · Beesmas' : ''}</div>`
        + `<div class="c-val">${it.best > 0 ? `jusqu’à ${fmt(it.best)} <small>Signs</small>` : '<small>—</small>'}</div></button>`;
    }
    const n = countIn(pk.side, (id) => id === it.id);
    const v = valHtml(it, 1);
    return `<button class="card" data-id="${esc(it.id)}" title="${esc(itemTitle(it))}">`
      + (n ? `<span class="badge">×${n}</span>` : '')
      + `<div class="img">${imgHtml(it)}</div><div class="c-name">${esc(it.name)}</div>`
      + (it.variant ? `<div class="c-var">${variantHtml(it.variant)}</div>` : '')
      + `<div class="c-val ${v.cls}">${v.html}</div><div class="c-meta">${demandHtml(it.demand)}${trendHtml(it.trend)}</div></button>`;
  }

  function searchAll(q) {
    const nq = NT.norm(q);
    const toks = nq.split(' ').filter(Boolean);
    const hit = (s) => toks.every((t) => s.includes(t));
    const rank = (it) => {
      const n = NT.norm(it.name);
      if (n === nq || NT.norm(it.acronyms) === nq) return 0;
      if (n.startsWith(nq)) return 1;
      if (n.split(' ').some((w) => w.startsWith(toks[0]))) return 2;
      return 3;
    };
    const st = cat.stickers.filter((s) => hit(s.search));
    const bq = cat.beequips.filter((b) => hit(NT.norm(b.name)));
    const vars = [];
    for (const b of cat.beequips) for (const g of b.groups) for (const v of g.variants) if (!v.note && hit(v.search)) vars.push(v);
    const order = (list) => { const s = sortItems(list); return pk.sort === 'value' ? s.sort((a, b) => rank(a) - rank(b)) : s; };
    return { st: order(st), bq: order(bq), vars: sortItems(vars) };
  }

  function renderPickerMain(keepScroll) {
    const grid = $('#pkGrid');
    const scroll = $('#pkScroll');
    const top = scroll.scrollTop;
    const title = $('#pkTitle');
    $('#pkSort').hidden = pk.view.startsWith('bq:') && !pk.q;
    let h = '';
    if (pk.q.trim()) {
      const r = searchAll(pk.q);
      const total = r.st.length + r.bq.length + r.vars.length;
      title.innerHTML = `Résultats pour « ${esc(pk.q.trim())} » <small>${total}</small>`;
      if (r.st.length) h += `<div class="pk-sec">STICKERS · ${r.st.length}</div>` + r.st.slice(0, 120).map(cardHtml).join('');
      if (r.bq.length) h += `<div class="pk-sec">BEEQUIPS · ${r.bq.length}</div>` + r.bq.map(cardHtml).join('');
      if (r.vars.length) h += `<div class="pk-sec">VARIANTES DE BEEQUIPS · ${r.vars.length}</div>` + r.vars.slice(0, 90).map(cardHtml).join('');
      if (!total) h = `<div class="pk-empty">Rien trouvé pour « ${esc(pk.q.trim())} ».<br>Essaie le nom anglais du jeu (ex : <b>Bee Cub</b>, <b>Star Sign</b>) ou un sigle (BBV, PPM…).</div>`;
    } else if (pk.view.startsWith('bq:')) {
      h = beequipDetail(pk.view.slice(3));
    } else if (pk.view === 'beequips') {
      title.innerHTML = `Beequips <small>${cat.beequips.length}</small>`;
      h = sortItems(cat.beequips).map(cardHtml).join('');
    } else if (pk.view.startsWith('group:')) {
      const g = pk.view.slice(6);
      const list = cat.stickers.filter((s) => s.group === g);
      title.innerHTML = `${esc(g)} <small>${list.length}</small>`;
      h = sortItems(list).map(cardHtml).join('');
    } else {
      title.innerHTML = `Tous les stickers <small>${cat.stickers.length}</small>`;
      h = sortItems(cat.stickers).map(cardHtml).join('');
    }
    grid.innerHTML = h;
    grid.style.display = pk.view.startsWith('bq:') && !pk.q ? 'block' : '';
    scroll.scrollTop = keepScroll ? top : 0;
    const f = $('#bqFilter');
    if (f) {
      f.addEventListener('input', () => { pk.bqFilter = f.value; filterVariants(); });
      filterVariants();
    }
  }

  function beequipDetail(name) {
    const b = cat.beequips.find((x) => x.name === name);
    $('#pkTitle').innerHTML = b ? `${esc(b.name)} <small>${b.count} variantes</small>` : 'Beequip';
    if (!b) return '<div class="pk-empty">Ce beequip n’est plus sur le site.</div>';
    let h = `<button class="ghost back" data-back="1">${I.back}Retour</button>`;
    h += `<div class="bq-head"><div class="img">${imgHtml(b)}</div><div><h3>${esc(b.name)}</h3><p>Choisis la variante qui correspond à ses stats${b.beesmas ? ' · beequip de Beesmas' : ''}.</p></div>`
      + `<label class="search bq-filter"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg><input id="bqFilter" type="text" autocomplete="off" spellcheck="false" placeholder="Filtrer (ex : 13 wfc)" value="${esc(pk.bqFilter)}"></label></div>`;
    for (const g of b.groups) {
      h += `<div class="bq-group"><h4>${esc(g.name)}</h4>`;
      for (const v of g.variants) {
        if (v.note) { h += `<div class="vrow note" data-s="${esc(v.search)}">${variantHtml(v.variant)}</div>`; continue; }
        const vv = valHtml(v, 1);
        const n = countIn(pk.side, (id) => id === v.id);
        h += `<button class="vrow" data-id="${esc(v.id)}" data-s="${esc(v.search)}" title="${esc(itemTitle(v))}"><span>${variantHtml(v.variant)}${n ? `<span class="cnt">×${n}</span>` : ''}</span>`
          + `<span class="vv ${vv.cls}">${vv.html}</span><span>${demandHtml(v.demand)}</span><span>${trendHtml(v.trend)}</span><span class="add">${I.plus}</span></button>`;
      }
      h += '</div>';
    }
    return h;
  }
  function filterVariants() {
    const toks = NT.norm(pk.bqFilter).split(' ').filter(Boolean);
    document.querySelectorAll('#pkGrid .bq-group').forEach((grp) => {
      let any = false;
      grp.querySelectorAll('.vrow').forEach((r) => { const ok = toks.every((t) => r.dataset.s.includes(t)); r.hidden = !ok; any = any || ok; });
      grp.hidden = !any;
    });
  }

  $('#pkGrid').addEventListener('click', (e) => {
    if (e.target.closest('[data-back]')) { pk.view = pk.prev || 'all'; renderPicker(); return; }
    const bq = e.target.closest('[data-bq]');
    if (bq) {
      if (!pk.view.startsWith('bq:')) pk.prev = pk.q ? pk.prev : pk.view;
      pk.view = 'bq:' + bq.dataset.bq; pk.q = ''; pk.bqFilter = ''; $('#pkSearch').value = '';
      renderPicker();
      setTimeout(() => { const f = $('#bqFilter'); if (f) f.focus(); }, 20);
      return;
    }
    const c = e.target.closest('[data-id]');
    if (!c) return;
    const it = addItem(c.dataset.id);
    if (!it) return;
    pk.added++;
    const n = countIn(pk.side, (id) => id === it.id);
    if (c.classList.contains('vrow')) {
      let cnt = c.querySelector('.cnt');
      if (!cnt) { cnt = el('span', 'cnt'); c.firstElementChild.appendChild(cnt); }
      cnt.textContent = '×' + n;
    } else {
      let badge = c.querySelector('.badge');
      if (!badge) { badge = el('span', 'badge'); c.prepend(badge); }
      badge.textContent = '×' + n;
    }
    c.classList.remove('flash'); void c.offsetWidth; c.classList.add('flash');
    $('#pkAdded').innerHTML = `<b>${esc(it.name)}${it.variant ? ' (' + esc(variantText(it.variant)) + ')' : ''}</b> ajouté à « ${SIDES[pk.side]} »${pk.added > 1 ? ` · ${pk.added} ajouts` : ''}`;
  });

  // ---------- Réglages ----------
  const settings = $('#settings');
  function renderSettings() {
    document.querySelectorAll('#stMode button').forEach((b) => b.classList.toggle('on', b.dataset.v === S.mode));
    document.querySelectorAll('#stFair button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === Number(S.fair)));
    const nV = cat ? [...cat.items.values()].filter((i) => i.kind === 'beequip').length : 0;
    $('#stValues').textContent = cat ? `${cat.stickers.length} stickers et ${nV} variantes de beequips. ${statusLong()}` : 'Chargement…';
    $('#footMode').textContent = 'Prix utilisé : ' + ({ low: 'bas', mid: 'moyen', high: 'haut' }[S.mode]);
  }
  $('#btnSettings').addEventListener('click', () => { renderSettings(); settings.hidden = false; });
  $('#stClose').addEventListener('click', () => { settings.hidden = true; });
  settings.addEventListener('mousedown', (e) => { if (e.target === settings) settings.hidden = true; });
  $('#stMode').addEventListener('click', (e) => { const b = e.target.closest('button[data-v]'); if (!b) return; S.mode = b.dataset.v; saveSettings(); renderSettings(); renderTrade(); });
  $('#stFair').addEventListener('click', (e) => { const b = e.target.closest('button[data-v]'); if (!b) return; S.fair = Number(b.dataset.v); saveSettings(); renderSettings(); renderVerdict(); });
  $('#stSite').addEventListener('click', () => window.nt.openSite('/values'));
  $('#siteLink').addEventListener('click', (e) => { e.preventDefault(); window.nt.openSite('/values'); });

  // ---------- État des valeurs ----------
  function ago(t) {
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 60) return 'à l’instant';
    if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
    if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
    return 'le ' + new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  }
  const when = (t) => new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  function statusLong() {
    if (vs.source === 'live') return `Récupérées sur bssmvalues.com ${ago(vs.fetchedAt)}, mises à jour toutes les 15 minutes.`;
    if (vs.source === 'cache') return `Dernière copie du ${when(vs.fetchedAt)}${vs.error ? ' (site injoignable : ' + vs.error + ')' : ''}.`;
    return '';
  }
  function renderStatus() {
    const st = $('#status');
    let cls = vs.source === 'live' ? 'live' : vs.source === 'none' ? 'error' : 'cache';
    let txt;
    if (vs.loading) { cls += ' loading'; txt = 'Mise à jour des valeurs…'; }
    else if (vs.source === 'live') txt = `Valeurs à jour · ${ago(vs.fetchedAt)}`;
    else if (vs.source === 'cache') txt = (vs.error ? 'Site injoignable · ' : '') + `valeurs du ${when(vs.fetchedAt)}`;
    else txt = vs.error ? 'Impossible de charger les valeurs' : 'Chargement des valeurs…';
    if (vs.error && vs.source !== 'live' && !vs.loading) cls += ' error';
    st.className = 'status ' + cls;
    $('#statusText').textContent = txt;
    st.title = statusLong() + (vs.error ? '\nErreur : ' + vs.error : '');
  }
  $('#btnRefresh').addEventListener('click', async () => {
    const before = vs.fetchedAt;
    await window.nt.refresh();
    setTimeout(() => { if (vs.fetchedAt === before && !vs.loading && !vs.error) toast('Valeurs déjà à jour'); }, 400);
  });
  setInterval(renderStatus, 30000);

  function applyData(s) {
    vs = { fetchedAt: s.fetchedAt, source: s.source, error: s.error, loading: s.loading };
    if (s.data) {
      try { cat = NT.buildCatalog(s.data); } catch (e) { window.__errors.push('catalogue ' + e.message); }
    }
    renderStatus();
    renderTrade();
    if (!picker.hidden && cat) renderPicker(true);
    if (!settings.hidden) renderSettings();
  }
  window.nt.onData(applyData);
  window.nt.onState((s) => { vs = { ...vs, ...s }; renderStatus(); if (!cat) renderVerdict(); if (!settings.hidden) renderSettings(); });

  // ---------- Mises à jour automatiques ----------
  let up = { state: 'idle' };
  let newsShown = false;
  const DL = '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>';
  const RESTART = '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5"/></svg>';
  function renderUpdate() {
    const b = $('#upd');
    if (up.state === 'downloading') {
      b.hidden = false; b.className = 'upd dl'; b.disabled = true;
      b.innerHTML = DL + 'Mise à jour ' + esc(up.version || '') + ' · ' + (up.percent || 0) + ' %';
      b.title = 'La nouvelle version se télécharge en arrière-plan.';
    } else if (up.state === 'ready' || up.state === 'installing') {
      b.hidden = false; b.className = 'upd ready'; b.disabled = up.state === 'installing';
      b.innerHTML = RESTART + (up.state === 'installing' ? 'Installation…' : 'Mise à jour ' + esc(up.version || '') + ' prête · Redémarrer');
      b.title = 'Clique pour installer maintenant. Sinon, elle s’installe toute seule quand tu fermes BSSTrade.';
    } else b.hidden = true;

    const cur = up.current || '';
    const t = {
      dev: 'Version de développement : pas de mises à jour automatiques.',
      checking: 'Recherche d’une nouvelle version…',
      none: 'Tu as la dernière version (' + cur + ')' + (up.checkedAt ? ', vérifié ' + ago(up.checkedAt) : '') + '. BSSTrade vérifie tout seul au lancement puis toutes les 3 heures.',
      downloading: 'Téléchargement de la version ' + (up.version || '') + '… ' + (up.percent || 0) + ' %',
      ready: 'La version ' + (up.version || '') + ' est prête : redémarre pour l’installer (ou elle s’installera quand tu fermes BSSTrade).',
      installing: 'Installation de la mise à jour…',
      error: up.error || 'La vérification a échoué.',
    }[up.state] || ('Version ' + cur + '. BSSTrade vérifie tout seul au lancement puis toutes les 3 heures.');
    $('#stUpdate').textContent = t;
    const sb = $('#stUpdBtn');
    sb.textContent = up.state === 'ready' ? 'Redémarrer' : 'Rechercher';
    sb.disabled = ['dev', 'checking', 'downloading', 'installing'].includes(up.state);
    if (cur) $('#stAbout').textContent = 'BSSTrade ' + cur + ' · github.com/ayusecour-stack/bsstrade';

    if (up.news && !newsShown) {
      newsShown = true;
      $('#newsTitle').textContent = 'BSSTrade est passé en version ' + up.news.to;
      $('#newsNotes').textContent = up.news.notes || 'Petites corrections et améliorations.';
      $('#news').hidden = false;
    }
  }
  $('#upd').addEventListener('click', () => { if (up.state === 'ready') window.nt.updateInstall(); });
  $('#stUpdBtn').addEventListener('click', async () => {
    if (up.state === 'ready') { window.nt.updateInstall(); return; }
    up = { ...up, state: 'checking' }; renderUpdate();
    const s = await window.nt.updateCheck();
    if (s) { up = s; renderUpdate(); }
  });
  $('#newsOk').addEventListener('click', () => { $('#news').hidden = true; window.nt.updateDismissNews(); });
  window.nt.onUpdate((s) => { up = s; renderUpdate(); });
  window.nt.updateStatus().then((s) => { if (s) { up = s; renderUpdate(); } });

  // ---------- Clavier ----------
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!picker.hidden) { if (pk.view.startsWith('bq:') && !pk.q) { pk.view = pk.prev || 'all'; renderPicker(); } else closePicker(); }
      else if (!settings.hidden) settings.hidden = true;
      else if (!$('#news').hidden) $('#newsOk').click();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      if (picker.hidden) openPicker(pk.side); else $('#pkSearch').focus();
    }
  });

  // Pour les tests (captures d'écran)
  window.__nt = {
    addItem, openPicker, closePicker, renderPicker,
    setTrade: (t) => { trade = t; saveTrade(); renderTrade(); },
    search: (q) => { $('#pkSearch').value = q; pk.q = q; renderPickerMain(); },
    find: (name) => { const s = cat.byName.get(NT.norm(name)); return s ? s.id : null; },
    variant: (bq, text) => { const b = cat.beequips.find((x) => x.name === bq); if (!b) return null; for (const g of b.groups) for (const v of g.variants) if (NT.norm(v.variant).includes(NT.norm(text)) && !v.note) return v.id; return null; },
    showBeequip: (n) => { pk.view = 'bq:' + n; pk.prev = 'beequips'; pk.q = ''; $('#pkSearch').value = ''; renderPicker(); },
    settings: () => { renderSettings(); settings.hidden = false; },
    update: () => up,
    fakeUpdate: (s) => { up = { ...up, ...s }; renderUpdate(); },
    state: () => ({ cat: !!cat, vs, trade }),
    summary: () => summaryText(),
  };

  renderTrade();
  renderStatus();
  window.nt.getValues().then(applyData);
})();
