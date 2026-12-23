// Installation de MuaBook sur Cloudflare, lancée par installer-cloudflare.bat. Peut être relancée sans risque.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const CONF = 'wrangler.jsonc', win = process.platform === 'win32';
const WR = process.env.WRANGLER_CMD || 'npx --yes wrangler@4';
const titre = (t) => console.log(`\n=== ${t} ===`);
const sh = (cmd, opt = {}) => spawnSync(cmd, { shell: true, stdio: 'inherit', ...opt });
const stop = (m) => { console.log('\n[ARRET] ' + m + '\nVous pouvez relancer ce fichier : il reprendra.'); process.exit(1); };
const conf = () => fs.readFileSync(CONF, 'utf8');
const setVar = (k, v) => fs.writeFileSync(CONF, conf().replace(new RegExp(`("${k}":\\s*")[^"]*`), (_, a) => a + v));
const getVar = (k) => (conf().match(new RegExp(`"${k}":\\s*"([^"]*)`)) || [])[1];
const ouvrir = (u) => { if (!process.env.MUA_TEST) sh(win ? `start "" "${u}"` : `xdg-open "${u}"`, { stdio: 'ignore' }); };
// Saisie masquée : la clé collée ne s'affiche pas à l'écran
const saisir = (q) => new Promise((ok) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
  rl.question(q, (v) => { rl.close(); console.log(''); ok(v.trim()); });
  if (process.stdin.isTTY) rl._writeToOutput = (s) => { if (s.includes(q)) rl.output.write(q); };
});
const secret = (nom, val) => { if (sh(`${WR} secret put ${nom}`, { input: val + '\n', stdio: ['pipe', 'inherit', 'inherit'] }).status) stop(`La clé ${nom} n'a pas pu être enregistrée.`); };

function deployer() {
  const out = path.join(os.tmpdir(), `mua-${Date.now()}.ndjson`);
  if (sh(`${WR} deploy`, { env: { ...process.env, WRANGLER_OUTPUT_FILE_PATH: out } }).status) stop('La mise en ligne a échoué (voir le message ci-dessus).');
  const l = fs.readFileSync(out, 'utf8').trim().split('\n').map(x => JSON.parse(x)).filter(x => x.type === 'deploy').pop();
  const url = (l?.targets || []).map(String).find(t => /workers\.dev/.test(t));
  return url ? 'https://' + url.replace(/^https?:\/\//, '').replace(/\/.*$/, '') : null;
}

titre('1/5 Preparation');
if (sh('npm install --omit=dev --no-audit --no-fund').status) stop('Les bibliothèques n’ont pas pu être installées.');

titre('2/5 Connexion a Cloudflare');
if (!process.env.MUA_TEST && spawnSync(`${WR} whoami --json`, { shell: true }).status !== 0) {
  console.log('Une page Cloudflare va s’ouvrir : connectez-vous, puis cliquez sur « Allow » / « Autoriser ».');
  if (sh(`${WR} login`).status) stop('Connexion à Cloudflare refusée.');
}

titre('3/5 Premiere mise en ligne');
let url = deployer();
const actuelle = getVar('PUBLIC_SITE_URL');
if (url && /workers\.dev/.test(actuelle) && actuelle !== url) setVar('PUBLIC_SITE_URL', url);
url = getVar('PUBLIC_SITE_URL');

titre('4/5 Cles');
// spawnSync renvoie la liste des secrets déjà enregistrés : on ne redemande que ceux qui manquent
let deja = [];
try { deja = JSON.parse(spawnSync(`${WR} secret list --format json`, { shell: true, encoding: 'utf8' }).stdout).map(x => x.name); } catch (_) {}
if (!deja.includes('VAPID_PRIVATE_KEY') || getVar('VAPID_PUBLIC_KEY') === 'A_REMPLACER') {
  const k = require('web-push').generateVAPIDKeys();
  secret('VAPID_PRIVATE_KEY', k.privateKey); setVar('VAPID_PUBLIC_KEY', k.publicKey);
  console.log('Notifications : nouvelles clés créées.');
}
if (!deja.includes('SUPABASE_SERVICE_ROLE_KEY')) {
  console.log('\nLa page des clés Supabase s’ouvre. Copiez la clé « service_role » (ou « secret »), PAS la clé « anon ».');
  ouvrir('https://supabase.com/dashboard/project/lcrrdwlnxmneqfzqediu/settings/api-keys');
  let v = '';
  while (true) {
    v = await saisir('Collez-la ici puis Entree (rien ne s’affiche, c’est normal) : ');
    let role = v.startsWith('sb_secret_') ? 'service_role' : '';
    try { role = role || JSON.parse(Buffer.from(v.split('.')[1], 'base64url')).role; } catch (_) {}
    if (role === 'service_role') break;
    if (!v && !process.stdin.isTTY) stop('Clé Supabase manquante.');
    console.log('Ce n’est pas la bonne clé (il faut « service_role »). Réessayez.');
  }
  secret('SUPABASE_SERVICE_ROLE_KEY', v);
}
if (!deja.includes('RESEND_API_KEY')) {
  console.log('\nE-mails : la page des clés Resend s’ouvre. Créez une clé (« Create API key ») et copiez-la.');
  ouvrir('https://resend.com/api-keys');
  const v = await saisir('Collez-la ici, ou Entree tout de suite pour le faire plus tard : ');
  if (v.startsWith('re_')) secret('RESEND_API_KEY', v); else console.log('Étape e-mails remise à plus tard.');
}

titre('5/5 Mise en ligne finale et verification');
deployer();
fs.writeFileSync('cloudflare/actif.txt', 'Présent : publier.bat met aussi le site en ligne sur Cloudflare.\n');
let bon = false;
if (process.env.MUA_TEST) bon = true;
else for (let i = 0; i < 6 && !bon; i++) { await new Promise(r => setTimeout(r, 5000)); try { bon = (await (await fetch(url + '/api/keepalive')).json()).ok === true && (await fetch(url + '/')).ok; } catch (_) {} }
console.log(bon ? `\n[OK] MuaBook est en ligne sur Cloudflare : ${url}` : `\n[A VERIFIER] Le site est envoyé sur ${url}, mais la base ne répond pas encore. Dites-le à Claude.`);
console.log(`\nDernier geste, dans Supabase (la page s'ouvre) : « Redirect URLs » > « Add URL », collez :\n   ${url}/**\nSans cela, les liens de confirmation d'inscription et de mot de passe ne reviendront pas sur le bon site.`);
ouvrir('https://supabase.com/dashboard/project/lcrrdwlnxmneqfzqediu/auth/url-configuration');
