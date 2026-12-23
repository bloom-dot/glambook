// Maintien en activité de la base Supabase.
// Le plan gratuit met le projet en pause après ~7 jours sans requête : tout le site dynamique
// (connexion, profils, devis, messagerie) cesse alors de répondre. Vercel appelle cette fonction
// plusieurs fois par jour (voir « crons » dans vercel.json). Une seule lecture quotidienne n'a pas suffi :
// la base s'est mise en pause fin 2026. Supabase attend « quelques requêtes par jour ».
// Seul le plan Pro de Supabase garantit l'absence de pause.
module.exports = async function handler(req, res) {
  // Vercel envoie « Bearer <CRON_SECRET> » aux tâches planifiées quand la variable existe
  if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ ok: false });
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return res.status(503).json({ ok: false, error: 'non configuré' });
  try {
    const H = { apikey: key, Authorization: `Bearer ${key}` };
    const r = await fetch(`${url}/rest/v1/artists?select=id&limit=1`, { headers: H });
    for (const q of ['artists_public?select=id,display_name&limit=20', 'services?select=id&limit=20', 'reviews?select=id&limit=20', `availabilities?select=id&date=gte.${new Date().toISOString().slice(0, 10)}&limit=20`]) {
      await fetch(`${url}/rest/v1/${q}`, { headers: H }).catch(() => {});
    }
    // Une écriture par passage, au plus une par heure ; les traces de plus d'un jour sont effacées
    const since = (ms) => encodeURIComponent(new Date(Date.now() - ms).toISOString());
    const seen = await fetch(`${url}/rest/v1/api_usage?endpoint=eq.keepalive&created_at=gte.${since(36e5)}&select=id&limit=1`, { headers: H }).then(x => x.json()).catch(() => [0]);
    if (Array.isArray(seen) && !seen.length) {
      await fetch(`${url}/rest/v1/api_usage`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify({ endpoint: 'keepalive' }) }).catch(() => {});
      await fetch(`${url}/rest/v1/api_usage?endpoint=eq.keepalive&created_at=lt.${since(864e5)}`, { method: 'DELETE', headers: { ...H, Prefer: 'return=minimal' } }).catch(() => {});
    }
    // Ménage RGPD : les compteurs techniques (limites d'envoi, assistante…) ne sont gardés que 90 jours
    const old = new Date(Date.now() - 90 * 864e5).toISOString();
    await fetch(`${url}/rest/v1/api_usage?created_at=lt.${encodeURIComponent(old)}`, { method: 'DELETE', headers: { apikey: key, Authorization: `Bearer ${key}`, Prefer: 'return=minimal' } }).catch(() => {});
    res.setHeader('Cache-Control', 'no-store');
    return res.status(r.ok ? 200 : 502).json({ ok: r.ok, at: new Date().toISOString() });
  } catch (e) {
    console.error('keepalive', e);
    return res.status(502).json({ ok: false });
  }
};
