// Prépare dist/ pour Cloudflare : seuls les fichiers listés ici sont mis en ligne
// (pas de notes, de SQL ni de clés), avec l'adresse du site lue dans wrangler.jsonc.
import fs from 'node:fs';
import path from 'node:path';

const OLD = 'https://muabook.vercel.app';
const conf = fs.readFileSync('wrangler.jsonc', 'utf8');
const SITE = (process.env.PUBLIC_SITE_URL || conf.match(/"PUBLIC_SITE_URL":\s*"([^"]+)"/)[1]).replace(/\/+$/, '');
const DIRS = ['auth', 'css', 'dashboard', 'fonts', 'icons', 'img', 'js', 'legal', 'maquilleuse'];
const FILES = ['index.html', 'artist.html', 'artists.html', 'mes-devis.html', 'messages.html', 'pro.html', 'rdv.html', 'reservation.html', 'reserver.html', 'signature.html', 'manifest.json', 'robots.txt', 'sw.js'];
const OK = /\.(html|css|js|json|txt|woff2|png|jpe?g|webp|svg|ico)$/i;
const SKIP = /\.jpe?g\.png$|bandeau pro|tuile mariage|generate-icons/i;   // originaux lourds, outils
const TEXT = /\.(html|css|js|json|txt)$/i;

// Hébergeur cité dans les pages légales : Cloudflare et non plus Vercel
function legal(s) {
  return s
    .replace(/Vercel Inc\., 440 N Barranca Ave #4133, Covina, CA 91723, États-Unis/g, 'Cloudflare, Inc., 101 Townsend Street, San Francisco, CA 94107, États-Unis')
    .replace(/https:\/\/vercel\.com[^"]*/g, 'https://www.cloudflare.com').replace(/vercel\.com/g, 'cloudflare.com')
    .replace(/Vercel Inc\./g, 'Cloudflare, Inc.').replace(/Vercel/g, 'Cloudflare');
}

fs.rmSync('dist', { recursive: true, force: true });
let n = 0;
function put(src) {
  if (!OK.test(src) || SKIP.test(src)) return;
  const out = path.join('dist', src);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  if (TEXT.test(src)) {
    let s = fs.readFileSync(src, 'utf8').replaceAll(OLD, SITE);
    if (src.startsWith('legal')) s = legal(s);
    fs.writeFileSync(out, s);
  } else fs.copyFileSync(src, out);
  n++;
}
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach(e => e.isDirectory() ? walk(path.join(d, e.name)) : put(path.join(d, e.name)));
DIRS.forEach(walk); FILES.forEach(put);

// En-têtes de sécurité : la même liste que vercel.json, pour n'en tenir qu'une à jour
const { headers } = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));
const common = headers.find(h => h.source === '/(.*)').headers;
const lines = (l) => l.map(h => `  ${h.key}: ${h.value}`).join('\n');
fs.writeFileSync('dist/_headers', `/*\n${lines(common)}\n\n/fonts/*\n  ! Cache-Control\n  Cache-Control: public, max-age=31536000, immutable\n\n/sw.js\n  Service-Worker-Allowed: /\n`);
console.log(`dist/ : ${n} fichiers, adresse ${SITE}`);
