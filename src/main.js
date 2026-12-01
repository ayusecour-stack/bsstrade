// BSSTrade — fenêtre principale : récupère les valeurs de bssmvalues.com et les donne à l'interface.
const { app, BrowserWindow, ipcMain, shell, nativeTheme, Menu, clipboard, protocol, net } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const updater = require('./updater');

app.setName('BSSTrade');
// Tests : dossier de données à part et captures sans fenêtre visible (BSSTRADE_USER_DATA, BSSTRADE_SNAPSHOT)
const TEST_DIR = process.env.BSSTRADE_USER_DATA;
const SNAP_DIR = process.env.BSSTRADE_SNAPSHOT;
const OFFLINE = process.env.BSSTRADE_OFFLINE === '1'; // tests : pas d'appel au site
if (TEST_DIR) app.setPath('userData', TEST_DIR);
if (!TEST_DIR && !app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const SITE = 'https://bssmvalues.com';
const API = SITE + '/api/values';
const UA = 'BSSTrade/' + app.getVersion() + ' (application de bureau)';
const REFRESH_MS = 15 * 60 * 1000;

const userData = app.getPath('userData');
const imgDir = path.join(userData, 'images');
const cacheFile = path.join(userData, 'values.json');
fs.mkdirSync(imgDir, { recursive: true });

// ---------- Journal ----------
const logFile = path.join(userData, 'bsstrade.log');
function log(msg) {
  try {
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 512 * 1024) fs.renameSync(logFile, logFile + '.old');
    fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${msg}\n`);
  } catch { /* rien */ }
}
process.on('uncaughtException', (e) => log('uncaught ' + (e && e.stack)));
process.on('unhandledRejection', (e) => log('unhandled ' + (e && e.stack)));

// ---------- Valeurs ----------
// state.source : 'live' (site), 'cache' (dernière copie enregistrée sur le PC), 'none'
// L'appli ne contient aucune copie des valeurs du site : elle les télécharge (puis garde la dernière copie).
let state = { data: null, fetchedAt: 0, source: 'none', error: null, loading: false };

function looksValid(d) {
  return d && typeof d === 'object' && d.Sticker && d.Sticker.groups && typeof d.Sticker.groups === 'object' && Object.keys(d.Sticker.groups).length > 0;
}

function loadLocal() {
  try {
    const c = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    if (looksValid(c.data)) { state = { ...state, data: c.data, fetchedAt: c.fetchedAt || 0, source: 'cache' }; return; }
  } catch { /* pas encore de copie */ }
  // tests seulement : fichier de valeurs donné à la main
  if (process.env.BSSTRADE_VALUES_FILE) {
    try { const b = JSON.parse(fs.readFileSync(process.env.BSSTRADE_VALUES_FILE, 'utf8')); if (looksValid(b)) state = { ...state, data: b, fetchedAt: Date.now(), source: 'cache' }; } catch (e) { log('test values ' + e.message); }
  }
}

function publicState(withData) {
  return { data: withData ? state.data : undefined, fetchedAt: state.fetchedAt, source: state.source, error: state.error, loading: state.loading };
}
function send(ch, payload) { if (win && !win.isDestroyed()) win.webContents.send(ch, payload); }

let lastFetch = 0;
let retryT = null;
async function refresh(reason) {
  if (OFFLINE) { state.error = 'hors ligne (test)'; send('values:state', publicState(false)); return publicState(false); }
  if (state.loading) return publicState(false);
  if (reason === 'manual' && Date.now() - lastFetch < 15000) return publicState(false); // le site garde ses valeurs 1 min en cache
  lastFetch = Date.now();
  state.loading = true; send('values:state', publicState(false));
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 20000);
    const res = await net.fetch(API, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctl.signal });
    clearTimeout(to);
    if (!res.ok) throw new Error('le site répond ' + res.status);
    const data = await res.json();
    if (!looksValid(data)) throw new Error('format des valeurs inattendu');
    state = { data, fetchedAt: Date.now(), source: 'live', error: null, loading: false };
    try { fs.writeFileSync(cacheFile + '.tmp', JSON.stringify({ fetchedAt: state.fetchedAt, data })); fs.renameSync(cacheFile + '.tmp', cacheFile); } catch (e) { log('cache ' + e.message); }
    log('valeurs ' + reason + ' ok');
    send('values:data', publicState(true));
  } catch (e) {
    state.loading = false;
    state.error = e.name === 'AbortError' ? 'le site ne répond pas' : String(e.message || e);
    log('valeurs ' + reason + ' : ' + state.error);
    send('values:state', publicState(false));
    // pas encore de valeurs du tout : on réessaie dans 1 minute
    if (!state.data && !retryT) retryT = setTimeout(() => { retryT = null; refresh('retry'); }, 60000);
  }
  return publicState(false);
}

// ---------- Images (gardées sur le PC après le premier affichage) ----------
protocol.registerSchemesAsPrivileged([{ scheme: 'nt-img', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
const MIME = { '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml' };
const inflight = new Map();
async function getImage(u) {
  let url;
  if (/^https:\/\//i.test(u)) url = u;
  else if (u.startsWith('/')) url = SITE + u;
  else return null;
  const ext = (path.extname(new URL(url).pathname).toLowerCase() || '.webp');
  const file = path.join(imgDir, crypto.createHash('sha1').update(url).digest('hex').slice(0, 20) + (MIME[ext] ? ext : '.img'));
  if (fs.existsSync(file)) return { file, type: MIME[ext] || 'image/webp' };
  if (OFFLINE) return null;
  if (!inflight.has(file)) {
    inflight.set(file, (async () => {
      try {
        const res = await net.fetch(url, { headers: { 'User-Agent': UA } });
        if (!res.ok) return null;
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 40 || buf.length > 8 * 1024 * 1024) return null;
        fs.writeFileSync(file, buf);
        return { file, type: res.headers.get('content-type') || MIME[ext] || 'image/webp' };
      } catch { return null; } finally { setTimeout(() => inflight.delete(file), 1000); }
    })());
  }
  return inflight.get(file);
}

// ---------- Fenêtre ----------
let win = null;
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 1040, minHeight: 680,
    backgroundColor: '#0c0f16',
    title: 'BSSTrade',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0c0f16', symbolColor: '#e9edf5', height: 46 },
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, offscreen: !!SNAP_DIR },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  if (SNAP_DIR) win.webContents.once('did-finish-load', () => setTimeout(snapshots, 2000));
  else win.once('ready-to-show', () => win.show());
  win.webContents.on('render-process-gone', (_e, d) => { log('renderer gone ' + d.reason); try { win.reload(); } catch { /* rien */ } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); } });
  win.on('closed', () => { win = null; });
}

// Captures (tests) : BSSTRADE_SNAPSHOT_STEPS = liste JSON [{js?, wait?, name?, w?, h?}]
async function snapshots() {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (code) => win.webContents.executeJavaScript(code, true).catch((e) => ({ jsError: e.message }));
  let steps = [{ name: 'accueil' }];
  try { if (process.env.BSSTRADE_SNAPSHOT_STEPS) steps = JSON.parse(process.env.BSSTRADE_SNAPSHOT_STEPS); } catch { /* étapes par défaut */ }
  fs.mkdirSync(SNAP_DIR, { recursive: true });
  const results = [];
  for (const [i, st] of steps.entries()) {
    if (st.w && st.h) { win.setContentSize(st.w, st.h); await wait(300); }
    if (st.js) results.push({ step: i, r: await js(st.js) });
    await wait(st.wait || 700);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(SNAP_DIR, `${String(i).padStart(2, '0')}-${st.name || 'etape'}.png`), img.toPNG());
  }
  const errs = await js('window.__errors || []');
  fs.writeFileSync(path.join(SNAP_DIR, 'errors.json'), JSON.stringify({ errors: errs, results }, null, 2));
  app.quit();
}

ipcMain.handle('values:get', () => publicState(true));
ipcMain.handle('values:refresh', () => refresh('manual'));
ipcMain.handle('clip:write', (_e, text) => { clipboard.writeText(String(text || '').slice(0, 20000)); return true; });
ipcMain.handle('open:site', (_e, p) => { const u = SITE + (typeof p === 'string' && p.startsWith('/') ? p : '/values'); shell.openExternal(u); return true; });
ipcMain.handle('app:info', () => ({ version: app.getVersion(), site: SITE }));
ipcMain.handle('update:status', () => updater.getStatus());
ipcMain.handle('update:check', () => updater.check());
ipcMain.handle('update:install', () => updater.install());
ipcMain.handle('update:dismissNews', () => updater.dismissNews());

// petit fichier de l'appli (mises à jour : version précédente, notes de la prochaine version)
function readJson(name, def) { try { return JSON.parse(fs.readFileSync(path.join(userData, name), 'utf8')); } catch { return def; } }
function writeJson(name, v) { try { fs.writeFileSync(path.join(userData, name), JSON.stringify(v, null, 2)); } catch (e) { log('écriture ' + name + ' ' + e.message); } }

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });

app.whenReady().then(() => {
  nativeTheme.themeSource = 'dark';
  protocol.handle('nt-img', async (req) => {
    try {
      const u = new URL(req.url).searchParams.get('u') || '';
      const r = await getImage(u);
      if (!r) return new Response('', { status: 404 });
      return new Response(fs.readFileSync(r.file), { headers: { 'Content-Type': r.type, 'Cache-Control': 'max-age=86400' } });
    } catch { return new Response('', { status: 404 }); }
  });
  loadLocal();
  createWindow();
  // Mises à jour automatiques depuis GitHub (pas pendant les captures de test, sauf BSSTRADE_UPDATE_TEST=1)
  if (!SNAP_DIR || process.env.BSSTRADE_UPDATE_TEST === '1') {
    updater.init({
      store: { get: () => readJson('updater.json', {}), set: (v) => writeJson('updater.json', v) },
      onStatus: (s) => send('update', s),
      onReady: (s) => log('mise à jour ' + s.version + ' prête'),
      isAuto: () => true,
    });
  }
  // nouvelles valeurs au démarrage puis toutes les 15 minutes
  setTimeout(() => refresh('start'), SNAP_DIR ? 0 : 800);
  setInterval(() => refresh('auto'), REFRESH_MS);
});
app.on('window-all-closed', () => app.quit());
