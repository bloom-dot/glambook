// Point d'entrée Cloudflare. Les fichiers de dist/ sont servis directement ; ce code ne reçoit
// que le reste : accueil, fiches, pages par ville, plan du site, fonctions api/ et tâche planifiée.
import vercel from '../vercel.json';
import artiste from '../api/artiste.js';
import config from '../api/config.js';
import faceDiagnostic from '../api/face-diagnostic.js';
import keepalive from '../api/keepalive.js';
import notifyBooking from '../api/notify-booking.js';
import sendLink from '../api/send-link.js';
import sendQuote from '../api/send-quote.js';
import sitemap from '../api/sitemap.js';

const API = { artiste, config, 'face-diagnostic': faceDiagnostic, 'notify-booking': notifyBooking, 'send-link': sendLink, 'send-quote': sendQuote, sitemap, keepalive };
const SECURITY = vercel.headers.find(h => h.source === '/(.*)').headers;
const MAX_BODY = 8 * 1024 * 1024;

function secure(res) {
  const r = new Response(res.body, res);
  for (const h of SECURITY) r.headers.set(h.key, h.value);
  return r;
}

// Fait tourner une fonction écrite pour Vercel (req, res) sans la modifier
async function run(handler, request, query = {}) {
  const url = new URL(request.url);
  const headers = Object.fromEntries(request.headers);
  // Adresse réelle de la visiteuse, fournie par Cloudflare (celle envoyée par le navigateur peut être inventée)
  headers['x-forwarded-for'] = request.headers.get('cf-connecting-ip') || '';
  let body;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    if (Number(headers['content-length'] || 0) > MAX_BODY) return Response.json({ error: 'Envoi trop volumineux' }, { status: 413 });
    const raw = await request.text();
    if (raw.length > MAX_BODY) return Response.json({ error: 'Envoi trop volumineux' }, { status: 413 });
    try { body = raw ? JSON.parse(raw) : {}; } catch (_) { return Response.json({ error: 'Requête invalide' }, { status: 400 }); }
  }
  const out = { status: 200, headers: new Headers(), body: null };
  const res = {
    setHeader(k, v) { out.headers.set(k, v); return res; },
    status(s) { out.status = s; return res; },
    json(o) { if (!out.headers.has('content-type')) out.headers.set('content-type', 'application/json; charset=utf-8'); out.body = JSON.stringify(o); return res; },
    send(b) { out.body = b; return res; },
    end(b) { if (b !== undefined) out.body = b; return res; },
  };
  await handler({ method: request.method, url: url.pathname + url.search, headers, query: { ...Object.fromEntries(url.searchParams), ...query }, body }, res);
  return new Response(request.method === 'HEAD' ? null : out.body, { status: out.status, headers: out.headers });
}

const NOT_FOUND = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Page introuvable — MuaBook</title><link rel="stylesheet" href="/css/main.css"></head><body><main class="state-msg" style="padding:18vh 24px;text-align:center"><h1>Page introuvable</h1><p>Cette adresse n’existe pas ou n’existe plus.</p><p style="margin-top:20px"><a class="btn btn-primary" href="/">Retour à l’accueil</a></p></main></body></html>`;

async function route(request, env) {
  const url = new URL(request.url);
  const file = (p) => env.ASSETS.fetch(new Request(new URL(p, url.origin), { method: request.method, headers: request.headers }));
  const p = url.pathname;
  let m;

  if (p === '/') return file('/index.html');
  if (p === '/booking.html') return new Response(null, { status: 302, headers: { Location: '/reserver.html' + url.search } });
  if (p === '/sitemap.xml') return run(sitemap, request);
  if ((m = /^\/artiste\/([^/]+)\/?$/.exec(p))) {
    if (!globalThis.__ARTIST_HTML) globalThis.__ARTIST_HTML = await (await env.ASSETS.fetch(new URL('/artist.html', url.origin))).text();
    let slug; try { slug = decodeURIComponent(m[1]); } catch (_) { slug = ''; }
    return run(artiste, request, { slug });
  }
  if ((m = /^\/maquilleuse\/([a-z-]+)\/?$/.exec(p))) {
    const r = await file(`/maquilleuse/${m[1]}.html`);
    if (r.status !== 404) return r;
  }
  if ((m = /^\/api\/([a-z-]+)$/.exec(p))) {
    // Paiement en ligne : pas encore ouvert, la réponse est la même que sur Vercel sans clé Stripe
    if (m[1] === 'create-checkout' || m[1] === 'stripe-webhook') return Response.json({ error: 'Paiement en ligne non configuré' }, { status: 503 });
    if (Object.hasOwn(API, m[1]) && m[1] !== 'artiste') return run(API[m[1]], request);
    return Response.json({ error: 'Introuvable' }, { status: 404 });
  }
  return new Response(request.method === 'HEAD' ? null : NOT_FOUND, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });
}

export default {
  async fetch(request, env) {
    try { return secure(await route(request, env)); }
    catch (e) { console.error('worker', e); return secure(Response.json({ error: 'Erreur serveur' }, { status: 500 })); }
  },
  // Toutes les six heures : garde la base Supabase active (voir api/keepalive.js)
  async scheduled(_event, env) {
    const headers = env.CRON_SECRET ? { authorization: `Bearer ${env.CRON_SECRET}` } : {};
    const r = await run(keepalive, new Request('https://interne/api/keepalive', { headers }));
    if (!r.ok) throw new Error('keepalive ' + r.status); // visible dans les journaux Cloudflare
  },
};
