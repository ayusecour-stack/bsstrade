// Lance BSSTrade sans fenêtre visible (rien ne prend le focus) et photographie l'interface.
// node scripts/snap.js <dossierSortie> [étapes.json] ; BSSTRADE_OFFLINE=1 pour ne pas appeler le site
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const out = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'bsstrade-snap'));
let steps = process.argv[3];
if (steps && fs.existsSync(steps)) steps = fs.readFileSync(steps, 'utf8');
const userData = path.join(out, 'userdata');
fs.mkdirSync(userData, { recursive: true });
for (const f of fs.readdirSync(out)) if (f.endsWith('.png')) fs.unlinkSync(path.join(out, f));

const electron = path.join(__dirname, '..', 'node_modules', 'electron', 'dist', 'electron.exe');
const env = { ...process.env, BSSTRADE_USER_DATA: userData, BSSTRADE_SNAPSHOT: out };
delete env.ELECTRON_RUN_AS_NODE;
if (steps) env.BSSTRADE_SNAPSHOT_STEPS = steps;
const exe = process.env.BSSTRADE_EXE;
const p = exe ? spawn(exe, [], { env, stdio: 'inherit', windowsHide: true }) : spawn(electron, [path.join(__dirname, '..')], { env, stdio: 'inherit', windowsHide: true });
const t = setTimeout(() => { console.log('TIMEOUT'); p.kill(); }, Number(process.env.BSSTRADE_SNAP_TIMEOUT) || 120000);
p.on('exit', (code) => {
  clearTimeout(t);
  console.log('exit', code);
  try { console.log(fs.readFileSync(path.join(out, 'errors.json'), 'utf8')); } catch { console.log('pas de errors.json'); }
  console.log(fs.readdirSync(out).filter((f) => f.endsWith('.png')).join('\n'));
});
