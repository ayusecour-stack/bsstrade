// Publie la version actuelle sur GitHub (page « Releases »), là où les apps installées
// vont chercher leurs mises à jour (BSSTrade). À lancer après le build (electron-builder).
//
// 1. recopie le code de l'appli dans le dépôt public (dossier public/) et l'envoie sur GitHub ;
//    le lien VirusTotal de la page du dépôt est mis à jour avec l'empreinte du nouvel installateur
// 2. envoie l'installateur, son .blockmap (mises à jour plus légères) et latest.yml (le numéro de version)
// 3. si virustotal-key.txt existe (clé d'API gratuite, jamais publiée), envoie l'installateur à VirusTotal
// Le texte de la version vient de la section « ## x.y.z » de CHANGELOG.md.
//   node scripts/release.js                 publie la version
//   node scripts/release.js --source-only   recopie seulement le code (sans nouvelle version)
//   node scripts/release.js --replace       remplace les fichiers d'une version déjà publiée
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const pkg = require(path.join(root, 'package.json'));
const version = pkg.version;
const pub = [].concat(pkg.build.publish || [])[0];
if (!pub || pub.provider !== 'github' || !pub.owner) throw new Error('package.json → build.publish (GitHub) n’est pas réglé.');
const repo = `${pub.owner}/${pub.repo}`;

const ghPath = path.join(process.env.ProgramFiles || 'C:/Program Files', 'GitHub CLI', 'gh.exe');
const gh = fs.existsSync(ghPath) ? ghPath : 'gh';
const run = (args, opts = {}) => execFileSync(gh, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

const rel = path.join(root, pkg.build.directories.output || 'dist');
const exe = path.join(rel, pkg.build.artifactName.replace('${ext}', 'exe'));
const files = [exe, `${exe}.blockmap`, path.join(rel, 'latest.yml')];
for (const f of files) if (!fs.existsSync(f)) throw new Error(`Fichier manquant : ${f} (lance d'abord le build)`);

// L'installateur doit bien être celui de cette version
const yml = fs.readFileSync(path.join(rel, 'latest.yml'), 'utf8');
const built = /^version:\s*(\S+)/m.exec(yml)?.[1];
if (built !== version) throw new Error(`latest.yml est en version ${built}, package.json en ${version} : relance le build.`);
const sha256 = crypto.createHash('sha256').update(fs.readFileSync(exe)).digest('hex');
const vtLink = `https://www.virustotal.com/gui/file/${sha256}`;

// ---------- 1. Code de l'appli dans le dépôt public ----------
const SOURCE = ['src', 'scripts/make-icon.js', 'scripts/release.js', 'scripts/snap.js', 'scripts/test-values.js', 'assets/icon.png', 'package.json', 'CHANGELOG.md'];
function syncSource() {
  const dir = path.join(root, 'public');
  if (!fs.existsSync(path.join(dir, '.git'))) { console.log('Pas de dossier public/ (dépôt git) : code non recopié.'); return; }
  fs.rmSync(path.join(dir, 'src'), { recursive: true, force: true }); // fichiers supprimés de l'appli = supprimés du dépôt
  for (const r of SOURCE) fs.cpSync(path.join(root, r), path.join(dir, r), { recursive: true });
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\ndist/\ndist-test/\nscripts/fixtures/\nvirustotal-key.txt\n');
  const readme = path.join(dir, 'README.md');
  const s = fs.readFileSync(readme, 'utf8');
  const next = s.replace(/<!-- vt -->[\s\S]*?<!-- \/vt -->/, `<!-- vt -->[Voir l’analyse VirusTotal de la version ${version}](${vtLink})<!-- /vt -->`);
  fs.writeFileSync(readme, next);
  git(['add', '-A'], dir);
  if (!git(['status', '--porcelain'], dir).trim()) { console.log('Dépôt public déjà à jour.'); return; }
  git(['commit', '-q', '-m', `BSSTrade ${version}\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`], dir);
  git(['push', '-q'], dir);
  console.log('Code envoyé sur GitHub.');
}
syncSource();
if (process.argv.includes('--source-only')) process.exit(0);

// ---------- 2. Version sur GitHub ----------
const lines = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').split(String.fromCharCode(10)).map((l) => l.trimEnd());
const start = lines.findIndex((l) => l.trim() === `## ${version}`);
const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
const notes = start < 0 ? '' : lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim();
if (!notes) throw new Error(`Ajoute une section « ## ${version} » dans CHANGELOG.md.`);
const notesFile = path.join(os.tmpdir(), `bsstrade-notes-${version}.md`);
fs.writeFileSync(notesFile, `${notes}\n`);

const tag = `v${version}`;
let exists = false;
try {
  run(['release', 'view', tag, '--repo', repo]);
  exists = true;
} catch {
  // pas encore publiée
}
if (exists) {
  if (!process.argv.includes('--replace')) throw new Error(`La version ${tag} existe déjà sur GitHub. Change le numéro dans package.json (ou --replace pour remplacer ses fichiers).`);
  console.log(`Remplacement des fichiers de ${tag}…`);
  run(['release', 'upload', tag, ...files, '--clobber', '--repo', repo], { stdio: 'inherit' });
  run(['release', 'edit', tag, '--notes-file', notesFile, '--repo', repo]);
} else {
  console.log(`Publication de ${tag} sur ${repo} (environ 1 à 2 minutes pour envoyer 120 Mo)…`);
  run(['release', 'create', tag, ...files, '--repo', repo, '--title', `BSSTrade ${version}`, '--notes-file', notesFile, '--latest'], { stdio: 'inherit' });
}
console.log(`OK : https://github.com/${repo}/releases/tag/${tag}`);
console.log('Les apps installées la verront dans les 3 heures (ou tout de suite avec « Rechercher » dans les Réglages).');

// ---------- 3. VirusTotal ----------
(async () => {
  const keyFile = path.join(root, 'virustotal-key.txt');
  if (!fs.existsSync(keyFile)) {
    console.log(`VirusTotal : envoie l’installateur sur https://www.virustotal.com pour activer le lien ${vtLink}`);
    return;
  }
  const key = fs.readFileSync(keyFile, 'utf8').trim();
  try {
    const u = await fetch('https://www.virustotal.com/api/v3/files/upload_url', { headers: { 'x-apikey': key } });
    if (!u.ok) throw new Error('upload_url : ' + u.status);
    const { data: uploadUrl } = await u.json();
    const form = new FormData();
    form.append('file', await fs.openAsBlob(exe), path.basename(exe));
    const r = await fetch(uploadUrl, { method: 'POST', headers: { 'x-apikey': key }, body: form });
    if (!r.ok) throw new Error('envoi : ' + r.status);
    console.log(`VirusTotal : fichier envoyé, l’analyse sera prête dans quelques minutes sur ${vtLink}`);
  } catch (e) {
    console.log(`VirusTotal : l’envoi automatique a échoué (${e.message}). Envoie le fichier à la main sur https://www.virustotal.com`);
  }
})();
