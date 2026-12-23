// Envoi des notifications sur le téléphone (Web Push) — module interne, pas une route.
// Variables : VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (ex. mailto:contact@muabook.com),
//             SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
let webpush = null;
function lib() {
  if (webpush) return webpush;
  const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return null;
  webpush = require('web-push');
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:contact@muabook.com', pub, priv);
  return webpush;
}
const pushEnabled = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

// Envoie { title, body, url, tag } à tous les appareils de la personne. Ne lève jamais d'erreur.
async function pushToUser(userId, payload) {
  const wp = lib();
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!wp || !url || !key || !userId) return 0;
  const H = { apikey: key, Authorization: `Bearer ${key}` };
  try {
    const r = await fetch(`${url}/rest/v1/push_subscriptions?user_id=eq.${encodeURIComponent(userId)}&select=id,endpoint,p256dh,auth`, { headers: H });
    const subs = r.ok ? await r.json() : [];
    let sent = 0;
    await Promise.all(subs.map(async (s) => {
      try {
        // web-push chiffre et signe ; l'envoi passe par fetch, qui marche aussi bien sur Cloudflare que sur Vercel
        const d = wp.generateRequestDetails({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 86400, urgency: 'high' });
        const h = { ...d.headers }; delete h['Content-Length'];
        const pr = await fetch(d.endpoint, { method: 'POST', headers: h, body: d.body });
        if (!pr.ok) throw { statusCode: pr.status, body: await pr.text().catch(() => '') };
        sent++;
      } catch (err) {
        // Abonnement expiré ou retiré par le téléphone : on le supprime
        if (err && (err.statusCode === 404 || err.statusCode === 410)) {
          await fetch(`${url}/rest/v1/push_subscriptions?id=eq.${s.id}`, { method: 'DELETE', headers: H }).catch(() => {});
        } else console.error('push', err && err.statusCode, err && err.body);
      }
    }));
    return sent;
  } catch (e) { console.error('pushToUser', e); return 0; }
}

module.exports = { pushToUser, pushEnabled };
