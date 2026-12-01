// Tests du calcul (node scripts/test-values.js [fichier.json])
const fs = require('fs');
const path = require('path');
const NT = require('../src/ui/values.js');

let fails = 0, ok = 0;
const check = (name, cond, extra) => { if (cond) ok++; else { fails++; console.log('ÉCHEC', name, extra !== undefined ? JSON.stringify(extra) : ''); } };
const near = (a, b) => Math.abs(a - b) < 1e-9;

// calcul simple
check('arith 1', NT.arith('2*(3+4)-1') === 13);
check('arith 2', NT.arith('10/4') === 2.5);
check('arith refuse', NT.arith('alert(1)') === null);
check('arith vide', NT.arith('') === null);
check('arith div0', NT.arith('1/0') === null);

const lk = (n) => ({ 'bee cub': 260, 'snow cub': 100, 'noob cub': 20 })[NT.norm(n)] ?? null;
const v1 = NT.evalEntry('3.5', '4', null, lk); check('plage', v1.min === 3.5 && v1.max === 4 && v1.mid === 3.75 && !v1.plus, v1);
const v2 = NT.evalEntry('>=100', null, null, lk); check('>= nombre', v2.mid === 100 && v2.plus, v2);
const v3 = NT.evalEntry('>={Bee Cub}+{Snow Cub}', null, null, lk); check('>= formule', v3.mid === 360 && v3.plus, v3);
const v4 = NT.evalEntry('>=2*{Noob Cub}', null, null, lk); check('2*{}', v4.mid === 40, v4);
const v5 = NT.evalEntry('6*{Bee Cub}+{Snow Cub}', '7*{Bee Cub}', null, lk); check('formule plage', v5.min === 1660 && v5.max === 1820 && !v5.plus, v5);
const v6 = NT.evalEntry('TBD', 'TBD', null, lk); check('TBD', v6.unknown, v6);
const v7 = NT.evalEntry('1', null, 'No Real Value Yet', lk); check('note texte garde la valeur', v7.mid === 1 && v7.note === 'No Real Value Yet', v7);
const v8 = NT.evalEntry('>={Inconnu}', null, null, lk); check('ref inconnue', v8.unknown, v8);
const v9 = NT.evalEntry('<=5', null, null, lk); check('<=', v9.mid === 5 && v9.capped && !v9.plus, v9);
const v10 = NT.evalEntry('>= 80', null, null, lk); check('>= espace', v10.mid === 80, v10);
const v11 = NT.evalEntry('3 x {Noob Cub}', null, null, lk); check('3 x {}', v11.mid === 60, v11);
const v12 = NT.evalEntry(null, null, null, lk); check('rien', v12.unknown, v12);

// données réelles
const file = process.argv[2] || path.join(__dirname, 'fixtures', 'values-sample.json');
let raw;
if (fs.existsSync(file)) raw = fs.readFileSync(file, 'utf8');
else {
  // pas de copie locale : on prend les valeurs du moment sur le site
  console.log('pas de fichier de valeurs : téléchargement depuis bssmvalues.com');
  const code = "fetch('https://bssmvalues.com/api/values').then((r) => r.text()).then((t) => process.stdout.write(t))";
  raw = require('child_process').execFileSync(process.execPath, ['-e', code], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}
const data = JSON.parse(raw);
const cat = NT.buildCatalog(data);
check('stickers', cat.stickers.length >= 250, cat.stickers.length);
check('beequips', cat.beequips.length >= 30, cat.beequips.length);
const cub = cat.items.get('s:Bee Cub');
check('Bee Cub', cub && !cub.val.unknown && cub.val.mid > 0, cub && cub.val);
const bbv = cat.byName.get('bbv'); check('acronyme BBV', bbv && bbv.name === 'Bear Bee Voucher');

let unknown = 0, formulas = 0, formulasOk = 0, total = 0;
const unknownList = [];
for (const it of cat.items.values()) {
  if (it.kind === 'beequip-group') continue;
  total++;
  if (it.val.unknown) { unknown++; unknownList.push((it.variant ? it.name + ' / ' + it.variant : it.name) + ' = ' + it.val.text); }
  const raw = String(it.rawMin) + String(it.rawMax) + String(it.expression || '');
  if (raw.includes('{')) { formulas++; if (!it.val.unknown) formulasOk++; }
}
console.log(`objets ${total}, sans valeur ${unknown}, formules ${formulasOk}/${formulas} calculées`);
console.log('sans valeur :', unknownList.slice(0, 40).join(' | '));
check('formules', formulasOk === formulas, { formulas, formulasOk });

// exemple d'échange
const star = cat.stickers.find((s) => s.group === 'Star Signs' && !s.val.unknown);
const give = [{ id: 's:Bear Bee Voucher', qty: 2 }];
const get = [{ id: cub.id, qty: 1 }];
const vd = NT.verdict(give, get, cat, { fair: 5 });
console.log('BBV x2 =', vd.give.value, ' Bee Cub =', vd.get.value, '→', vd.level, NT.fmt(vd.diff, { sign: true }), NT.fmt(vd.pct, { sign: true }) + ' %');
check('verdict gagne', vd.level === 'bigwin' && near(vd.diff, cub.val.mid - 2 * bbv.val.mid), vd);
const vf = NT.verdict([{ id: star.id, qty: 10 }], [{ id: star.id, qty: 10 }], cat, {});
check('équitable', vf.level === 'fair' && vf.diff === 0, vf.level);
const vl = NT.verdict(get, give, cat, {});
check('verdict perd', vl.level === 'bigloss' && vl.diff < 0, vl.level);
const ve = NT.verdict([], [], cat, {}); check('vide', ve.level === 'empty');
const bqItem = [...cat.items.values()].find((i) => i.kind === 'beequip' && !i.val.unknown);
const vb = NT.verdict([{ id: bqItem.id, qty: 1 }], [], cat, {}); check('beequip compté', vb.give.value === bqItem.val.mid && vb.level === 'bigloss', vb.give);
const vu = NT.verdict([{ id: 's:inexistant', qty: 1 }], [], cat, {}); check('objet disparu', vu.give.missing.length === 1);
const lo = NT.verdict(give, get, cat, { mode: 'low' }); check('prix bas', lo.give.value === 2 * bbv.val.min && lo.get.value === cub.val.min);
check('pire cas', near(vd.worst, cub.val.min - 2 * bbv.val.max));
check('fmt', NT.fmt(1234.5) === '1\u202f235' || NT.fmt(1234.5) === '1 235' || NT.fmt(1234.5) === '1 235', NT.fmt(1234.5));
check('fmt petit', NT.fmt(0.025) === '0,025', NT.fmt(0.025));
check('fmt signe', NT.fmt(12.5, { sign: true }) === '+12,5', NT.fmt(12.5, { sign: true }));
const tr = cat.stickers.filter((s) => s.trend).length; console.log('tendances', tr);

console.log(fails ? `${fails} ÉCHEC(S), ${ok} OK` : `tout est OK (${ok} tests)`);
process.exit(fails ? 1 : 0);
