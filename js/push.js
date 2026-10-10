// Notifications sur le téléphone (Web Push).
// iPhone : seulement quand MuaBook est installé sur l'écran d'accueil (iOS 16.4 et plus).
import { supabase } from '/js/supabase.js';

let keyPromise = null;
function publicKey() {
  keyPromise = keyPromise || fetch('/api/config').then(r => r.json()).then(j => j.pushPublicKey || null).catch(() => null);
  return keyPromise;
}
const b64ToBytes = (b64) => {
  const s = atob((b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, c => c.charCodeAt(0));
};
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

// 'unsupported' | 'install-first' | 'off' | 'denied' | 'on' | 'unavailable' (serveur pas configuré)
export async function pushState() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return isIOS() && !isStandalone() ? 'install-first' : 'unsupported';
  }
  if (!(await publicKey())) return 'unavailable';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = reg && await reg.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

export async function enablePush() {
  const key = await publicKey();
  if (!key) return { ok: false, error: 'unavailable' };
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return { ok: false, error: perm === 'denied' ? 'denied' : 'dismissed' };
  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  const j = sub.toJSON();
  const { error } = await supabase.rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_ua: navigator.userAgent.slice(0, 280) });
  if (error) { console.error(error); return { ok: false, error: 'save' }; }
  return { ok: true };
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = reg && await reg.pushManager.getSubscription();
  if (!sub) return;
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe().catch(() => {});
}

// Petit bloc prêt à poser dans une page : état + bouton
export async function mountPushCard(box, { who = 'artist' } = {}) {
  if (!box) return;
  const txt = who === 'artist'
    ? 'Une alerte sur votre téléphone à chaque nouvelle demande, réservation, annulation ou message.'
    : 'Une alerte sur votre téléphone quand votre maquilleuse confirme, répond ou vous écrit.';
  const paint = async () => {
    const st = await pushState();
    if (st === 'unsupported' || st === 'unavailable') { box.hidden = true; return; }
    box.hidden = false;
    const msg = {
      'install-first': 'Sur iPhone : touchez <b>Partager</b> puis <b>Sur l’écran d’accueil</b>, ouvrez MuaBook depuis l’icône, puis revenez ici.',
      denied: 'Les notifications sont bloquées pour ce site : autorisez-les dans les réglages du navigateur, puis rechargez la page.',
      on: 'Activées sur cet appareil.',
      off: txt,
    }[st];
    box.innerHTML = `<div class="push-card ${st === 'on' ? 'is-on' : ''}">
      <svg class="gb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>
      <div class="tx"><b>Notifications sur le téléphone</b><span>${msg}</span></div>
      ${st === 'off' ? '<button type="button" class="btn btn-primary btn-sm" data-push="on">Activer</button>' : ''}
      ${st === 'on' ? '<button type="button" class="btn btn-quiet btn-sm" data-push="off">Désactiver</button>' : ''}
    </div>`;
  };
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-push]'); if (!b) return;
    b.disabled = true;
    if (b.dataset.push === 'on') {
      const r = await enablePush().catch((err) => { console.error(err); return { ok: false }; });
      if (!r.ok && r.error !== 'denied' && r.error !== 'dismissed') box.insertAdjacentHTML('beforeend', '<p class="push-err">L’activation n’a pas abouti. Réessayez.</p>');
    } else await disablePush().catch(() => {});
    paint();
  });
  paint();
}
