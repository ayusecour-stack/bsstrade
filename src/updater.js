// Mises à jour automatiques : BSSTrade regarde sur GitHub (page « Releases ») s'il existe une nouvelle
// version, la télécharge en arrière-plan, puis propose de redémarrer. Sinon elle s'installe à la fermeture.
const path = require('path');
const fs = require('fs');
const { app } = require('electron');

const FIRST_CHECK_MS = Number(process.env.BSSTRADE_UPDATE_FIRST_MS) || 15 * 1000;
const EVERY_MS = 3 * 60 * 60 * 1000;

let autoUpdater = null;
let status = { state: 'idle', current: app.getVersion() };
let hooks = { onStatus: () => {}, onReady: () => {}, beforeInstall: async () => {}, isAuto: () => true, store: null };
let firstTimer = null, loopTimer = null, lastSent = 0;

function log(...args) {
  try {
    const file = path.join(app.getPath('userData'), 'updater.log');
    if (fs.existsSync(file) && fs.statSync(file).size > 512 * 1024) fs.renameSync(file, `${file}.old`);
    const text = args.map((a) => (a instanceof Error ? a.message : typeof a === 'string' ? a : JSON.stringify(a))).join(' ').split('Headers:')[0].replace(/\s+/g, ' ').slice(0, 400);
    fs.appendFileSync(file, `${new Date().toISOString()} ${text}\n`);
  } catch { /* journal impossible : pas grave */ }
}

function set(patch, force = true) {
  status = { ...status, ...patch };
  if (!force && Date.now() - lastSent < 400) return;
  lastSent = Date.now();
  hooks.onStatus(status);
}

function notesToText(notes) {
  if (Array.isArray(notes)) notes = notes.map((n) => (n && n.note) || '').join('\n');
  if (!notes) return '';
  return String(notes).replace(/<li[^>]*>/gi, '• ').replace(/<\/(p|li|h\d|div|ul|ol)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n').replace(/\n\s*\n(?=•)/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function explain(e) {
  const msg = String((e && e.message) || e || '');
  if ((e && e.statusCode === 404) || /^\s*404\b|No published versions|Unable to find latest version|HttpError: 404|status 404/i.test(msg)) return null;
  if (/net::ERR_|ENOTFOUND|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN/i.test(msg)) return 'Pas de connexion à internet : nouvel essai plus tard.';
  if (/sha512 checksum mismatch/i.test(msg)) return 'Le fichier téléchargé était abîmé : il sera retéléchargé.';
  if (/ENOSPC/i.test(msg)) return 'Plus assez de place sur le disque.';
  return `La vérification a échoué (${msg.split('\n')[0].slice(0, 140)}).`;
}

function init(options) {
  hooks = { ...hooks, ...options };
  rememberVersion();
  if (!app.isPackaged) { set({ state: 'dev' }); return; }
  ({ autoUpdater } = require('electron-updater'));
  autoUpdater.logger = { info: (...a) => log('info', ...a), warn: (...a) => log('warn', ...a), error: (...a) => log('error', ...a), debug: () => {} };
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = process.env.BSSTRADE_UPDATE_TEST !== '1'; // tests : télécharger sans jamais installer
  autoUpdater.disableWebInstaller = true;
  autoUpdater.on('checking-for-update', () => { if (status.state !== 'ready') set({ state: 'checking', error: null }); });
  autoUpdater.on('update-not-available', () => set({ state: 'none', error: null, checkedAt: Date.now() }));
  autoUpdater.on('update-available', (info) => set({ state: 'downloading', version: info.version, notes: notesToText(info.releaseNotes), percent: 0, error: null, checkedAt: Date.now() }));
  autoUpdater.on('download-progress', (p) => set({ state: 'downloading', percent: Math.floor(p.percent || 0) }, false));
  autoUpdater.on('update-downloaded', (info) => {
    const notes = notesToText(info.releaseNotes) || status.notes || '';
    set({ state: 'ready', version: info.version, notes, percent: 100, error: null });
    hooks.store.set({ ...hooks.store.get(), pending: { version: info.version, notes } });
    hooks.onReady(status);
  });
  autoUpdater.on('error', (e) => {
    log('error', e);
    if (status.state === 'ready' || status.state === 'installing') return;
    const error = explain(e);
    set(error ? { state: 'error', error, checkedAt: Date.now() } : { state: 'none', error: null, checkedAt: Date.now() });
  });
  schedule();
}

function schedule() {
  clearTimeout(firstTimer);
  clearInterval(loopTimer);
  if (!autoUpdater || !hooks.isAuto()) return;
  firstTimer = setTimeout(() => check(), FIRST_CHECK_MS);
  loopTimer = setInterval(() => check(), EVERY_MS);
}

async function check() {
  if (!autoUpdater) return status;
  if (['checking', 'downloading', 'ready', 'installing'].includes(status.state)) return status;
  try { await autoUpdater.checkForUpdates(); } catch (e) { log('warn', 'check', e); }
  return status;
}

async function install() {
  if (!autoUpdater || status.state !== 'ready') return false;
  set({ state: 'installing' });
  try { await hooks.beforeInstall(); } catch (e) { log('warn', 'beforeInstall', e); }
  setImmediate(() => autoUpdater.quitAndInstall(true, true));
  return true;
}

// Après une mise à jour : prépare le message « Quoi de neuf »
function rememberVersion() {
  const saved = hooks.store.get();
  const current = app.getVersion();
  const next = { ...saved, lastVersion: current };
  if (saved.lastVersion && saved.lastVersion !== current) {
    next.news = { from: saved.lastVersion, to: current, notes: saved.pending && saved.pending.version === current ? saved.pending.notes : '' };
    delete next.pending;
  }
  hooks.store.set(next);
  if (next.news) status = { ...status, news: next.news };
}

function dismissNews() {
  const saved = { ...hooks.store.get() };
  delete saved.news;
  hooks.store.set(saved);
  set({ news: null });
}

module.exports = { init, check, install, schedule, dismissNews, getStatus: () => status };
