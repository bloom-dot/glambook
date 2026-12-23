// Fiche publique /artiste/<slug> : la page est servie avec son titre, sa description et son image
// déjà remplis, pour Google et pour les aperçus de lien (Instagram, WhatsApp, Facebook, iMessage).
// Le reste de la page se charge ensuite comme avant (artist.html). En cas de souci : artist.html tel quel.
const fs = require('fs');
const path = require('path');

const SITE = (process.env.PUBLIC_SITE_URL || 'https://muabook.vercel.app').replace(/\/+$/, '');
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const SPEC = { mariage: 'mariage', soiree: 'soirée', editorial: 'shooting', quotidien: 'quotidien', scene: 'scène', coiffure: 'coiffure', ongles: 'ongles', airbrush: 'airbrush' };
let TEMPLATE = null;

module.exports = async function handler(req, res) {
  if (!TEMPLATE) TEMPLATE = globalThis.__ARTIST_HTML || fs.readFileSync(path.join(process.cwd(), 'artist.html'), 'utf8');
  const send = (html, cache) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', cache || 'no-cache, no-store, must-revalidate');
    return res.status(200).send(html);
  };
  const slug = String(req.query.slug || '').toLowerCase();
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return send(TEMPLATE);
  try {
    const key = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
    const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/artists_public?slug=eq.${encodeURIComponent(slug)}&select=*&limit=1`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    if (!r.ok) return send(TEMPLATE); // base indisponible : la page s'explique elle-même, sans être retirée de Google
    const [a] = await r.json();
    if (!a) return send(TEMPLATE.replace('<meta name="viewport"', '<meta name="robots" content="noindex"/>\n  <meta name="viewport"'));
    const name = a.display_name || 'Maquilleuse';
    const specs = (a.specialties || []).map(s => SPEC[s] || s).slice(0, 3).join(', ');
    const title = `${name} — Maquilleuse${a.city ? ' à ' + a.city : ''} | MuaBook`;
    const bio = String(a.bio || '').replace(/\s+/g, ' ').trim();
    const desc = (bio ? bio.slice(0, 150) + (bio.length > 150 ? '…' : '') : `Maquilleuse professionnelle${a.city ? ' à ' + a.city : ''}${specs ? ' : ' + specs : ''}. Portfolio, avis et réservation en ligne sur MuaBook.`);
    const url = `${SITE}/artiste/${encodeURIComponent(a.slug)}`;
    const photo = (a.photos || [])[0]?.url;
    const img = /^https:\/\//.test(photo || '') ? photo : `${SITE}/img/hero.jpg`;
    const ld = {
      '@context': 'https://schema.org', '@type': 'BeautySalon', name, url, description: bio || desc, image: img,
      address: a.city ? { '@type': 'PostalAddress', addressLocality: a.city, addressCountry: a.currency === 'CHF' ? 'CH' : 'FR' } : undefined,
      priceRange: a.price_from ? `À partir de ${a.price_from} ${a.currency === 'CHF' ? 'CHF' : 'EUR'}` : undefined,
      aggregateRating: a.review_count > 0 ? { '@type': 'AggregateRating', ratingValue: Number(a.rating_avg), reviewCount: a.review_count, bestRating: 5 } : undefined,
    };
    // Remplacements par fonction : un « $& » ou « $' » dans une présentation serait interprété comme une consigne
    const demo = /\(démo\)/i.test(name) ? '<meta name="robots" content="noindex"/>\n  ' : '';
    const html = TEMPLATE
      .replace('<meta name="viewport"', () => demo + '<meta name="viewport"')
      .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${esc(title)}</title>`)
      .replace(/<meta name="description" content="[^"]*"\/>/, () => `<meta name="description" content="${esc(desc)}"/>\n  <link rel="canonical" href="${esc(url)}"/>\n  <meta property="og:url" content="${esc(url)}"/>`)
      .replace(/<meta property="og:title" content="[^"]*"\/>/, () => `<meta property="og:title" content="${esc(title)}"/>`)
      .replace(/<meta property="og:description" content="[^"]*"\/>/, () => `<meta property="og:description" content="${esc(desc)}"/>`)
      .replace(/<meta property="og:image" content="[^"]*"\/>/, () => `<meta property="og:image" content="${esc(img)}"/>`)
      .replace(/<meta name="twitter:card" content="summary"\/>/, () => `<meta name="twitter:card" content="summary_large_image"/>\n  <script type="application/ld+json" id="ld-artist">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`);
    // Court cache partagé : une fiche modifiée se met à jour en quelques minutes
    return send(html, 'public, max-age=0, s-maxage=300, stale-while-revalidate=600');
  } catch (e) {
    console.error('artiste', e);
    return send(TEMPLATE);
  }
};
