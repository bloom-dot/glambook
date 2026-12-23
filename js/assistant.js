// MuaBook — Assistante de l'espace maquilleuse.
// Étage 1 (toujours disponible, sans IA) : guide de complétion de la fiche + questions fréquentes.
// Étage 2 (IA) : fonction Supabase « assistant-mua » (Cloudflare Workers AI). Si l'IA ne répond pas
// (quota du jour, limite personnelle, panne), on retombe sur l'étage 1 sans rien casser.
import { supabase } from '/js/supabase.js';
import { esc } from '/js/utils.js';

const I = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const IC = {
  spark: I('<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/><circle cx="12" cy="12" r="2.5"/>'),
  close: I('<path d="M18 6 6 18M6 6l12 12"/>'),
  check: I('<path d="m5 12 5 5 9-10"/>'),
  send: I('<path d="M4 12h15M13 6l6 6-6 6"/>'),
};

// ── Étage 1 : questions fréquentes (réponses écrites à la main, toujours justes) ──
const FAQ = [
  { k: 'en ligne publier visible hors ligne pause', q: 'Mettre ma fiche en ligne', a: 'Sur l’Accueil, cliquez sur « Mettre en ligne » en haut à droite. Il faut au minimum un nom, une ville et une photo. Le même bouton remet la fiche hors ligne quand vous faites une pause.', tab: 'accueil' },
  { k: 'photo photos portfolio image couverture réalisations', q: 'Ajouter de belles photos', a: 'Dans Photos, ajoutez au moins 3 réalisations, directement depuis votre téléphone : elles sont réduites automatiquement. Préférez la lumière du jour, un visage net et un fond sobre. La première photo sert de couverture dans la recherche.', tab: 'photos' },
  { k: 'présentation bio texte description parcours style', q: 'Écrire ma présentation', a: 'Dans Présentation, écrivez au moins 60 caractères : votre parcours, votre style (naturel, glam, éditorial…), ce que vous aimez faire et la zone où vous vous déplacez. Parlez à la cliente comme en vrai.', tab: 'profil' },
  { k: 'tarif tarifs prix prestation prestations service', q: 'Ajouter mes prestations et tarifs', a: 'Dans Tarifs, ajoutez chaque prestation avec son prix et sa durée (ex. « Maquillage invitée, 60 min »). Sans aucun tarif, votre fiche fonctionne « Sur devis ».', tab: 'services' },
  { k: 'créneau créneaux agenda disponibilité dispo semaine horaire réserver réservation en ligne', q: 'Proposer des créneaux', a: 'Dans Agenda, remplissez votre « semaine type » (jours et heures), puis appliquez-la sur plusieurs semaines. Avec des tarifs ET des créneaux libres, les clientes peuvent réserver en ligne ; vous confirmez chaque rendez-vous.', tab: 'disponibilites' },
  { k: 'devis demande demandes répondre chiffrer mariage', q: 'Répondre à une demande de devis', a: 'Dans Demandes, ouvrez la demande : tout ce que la cliente a écrit est repris. Cliquez sur « Répondre », ajustez les lignes (prestations, déplacement, acompte) et envoyez. Elle reçoit un lien pour lire et signer le devis sur son téléphone.', tab: 'demandes' },
  { k: 'confirmer refuser rendez-vous réservation', q: 'Confirmer ou refuser un rendez-vous', a: 'Dans Agenda, partie « Réservations », chaque rendez-vous en attente a deux boutons : Confirmer ou Refuser. La cliente est prévenue, et un refus libère le créneau.', tab: 'reservations' },
  { k: 'annule annulation annuler cliente', q: 'Une cliente a annulé', a: 'Quand une cliente annule, vous êtes prévenue et le créneau redevient libre automatiquement. Vous n’avez rien à faire.', tab: 'reservations' },
  { k: 'suisse chf franc francs devise euro euros monnaie', q: 'Afficher mes prix en francs suisses', a: 'Dans Présentation, choisissez « Devise de vos prix : Franc suisse (CHF) » puis enregistrez. Vos tarifs et vos nouveaux devis s’affichent alors en CHF.', tab: 'profil' },
  { k: 'notification notifications alerte téléphone portable iphone android', q: 'Recevoir les notifications', a: 'Sur l’Accueil, touchez « Activer » dans « Notifications sur le téléphone ». Sur iPhone, ajoutez d’abord MuaBook à l’écran d’accueil (Partager → Sur l’écran d’accueil) et ouvrez-le depuis l’icône.', tab: 'accueil' },
  { k: 'coût coûte prix abonnement commission gratuit payer paiement', q: 'Combien ça coûte ?', a: 'L’inscription est gratuite et MuaBook ne prend aucune commission : la cliente vous règle directement, sur place.', tab: null },
  { k: 'couleur apparence couverture style fiche thème bouton', q: 'Personnaliser l’apparence de ma fiche', a: 'Dans Apparence : couleur d’accent, photo de couverture et sections affichées (portfolio, tarifs, avis, réseaux).', tab: 'espace' },
  { k: 'instagram tiktok réseaux site lien', q: 'Ajouter Instagram ou TikTok', a: 'Dans Présentation, collez le lien de votre profil Instagram, TikTok ou de votre site, puis enregistrez. Les liens apparaissent sur votre fiche.', tab: 'profil' },
];
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
function searchFaq(text, n = 3) {
  const words = norm(text).split(/[^a-z0-9]+/).filter(w => w.length > 2);
  return FAQ.map(f => ({ f, s: words.reduce((t, w) => t + (norm(f.k + ' ' + f.q).includes(w) ? 1 : 0), 0) }))
    .filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, n).map(x => x.f);
}

// ── Étage 1 : état de la fiche ──
async function profileChecks(user) {
  const { data: a } = await supabase.from('artists').select('*').eq('user_id', user.id).maybeSingle();
  if (!a) return [];
  const today = new Date(); const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const [{ data: p }, { count: nPh }, { count: nSvc }, { count: nSlot }] = await Promise.all([
    supabase.from('profiles').select('city,lat').eq('user_id', user.id).maybeSingle(),
    supabase.from('artist_photos').select('id', { count: 'exact', head: true }).eq('artist_id', a.id),
    supabase.from('services').select('id', { count: 'exact', head: true }).eq('artist_id', a.id),
    supabase.from('availabilities').select('id', { count: 'exact', head: true }).eq('artist_id', a.id).eq('is_booked', false).gte('date', iso),
  ]);
  const bio = (a.bio || '').trim().length;
  return [
    { ok: (nPh || 0) >= 3, t: 'Au moins 3 photos', d: nPh ? `${nPh} pour l’instant — c’est ce que les clientes regardent en premier` : 'Aucune photo pour l’instant', tab: 'photos', go: 'Ajouter' },
    { ok: bio >= 60, t: 'Une présentation', d: bio ? `${bio} caractères — visez 60 ou plus` : 'Votre parcours, votre style, votre zone', tab: 'profil', go: 'Écrire' },
    { ok: (nSvc || 0) > 0, t: 'Vos tarifs', d: nSvc ? `${nSvc} prestation${nSvc > 1 ? 's' : ''}` : 'Sinon votre fiche affiche « Sur devis » (ça marche aussi)', tab: 'services', go: 'Ajouter', soft: true },
    { ok: !!(p?.city && p?.lat != null), t: 'Votre zone', d: p?.city ? (p.lat != null ? p.city : `${p.city} — ville non reconnue, vérifiez l’orthographe`) : 'Votre ville, pour la recherche par distance', tab: 'profil', go: 'Indiquer' },
    { ok: !!(a.instagram || a.tiktok || a.website), t: 'Vos réseaux', d: 'Instagram, TikTok ou site : rassurant pour les clientes', tab: 'profil', go: 'Ajouter', soft: true },
    ...(nSvc > 0 ? [{ ok: (nSlot || 0) > 0, t: 'Des créneaux libres', d: nSlot ? `${nSlot} à venir` : 'Pour être réservable en ligne avec vos tarifs', tab: 'disponibilites', go: 'Ouvrir' }] : []),
    { ok: !!a.is_active, t: 'Fiche en ligne', d: a.is_active ? 'Visible dans la recherche' : 'Personne ne la voit tant qu’elle est hors ligne', tab: 'accueil', go: 'Voir' },
  ];
}

// ── Interface ──
const CSS = `
.mua-fab { position: fixed; right: 20px; bottom: 20px; z-index: 300; display: inline-flex; align-items: center; gap: 8px; height: 48px; padding: 0 18px 0 14px; border-radius: 999px; border: 1px solid var(--gb-gold); background: var(--gb-surface); color: var(--gb-champagne); font: 700 .74rem var(--gb-font-body); letter-spacing: .14em; text-transform: uppercase; cursor: pointer; box-shadow: 0 10px 30px rgba(0,0,0,.45); }
.mua-fab svg { width: 20px; height: 20px; }
.mua-fab:hover { background: var(--gb-gold-tint); }
.mua-fab .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--gb-gold); margin-left: 2px; }
.mua-panel { position: fixed; right: 20px; bottom: 80px; z-index: 301; width: min(400px, calc(100vw - 32px)); height: min(620px, calc(100vh - 110px)); display: flex; flex-direction: column; background: var(--gb-ground); border: 1px solid var(--gb-line-strong); border-radius: var(--radius, 14px); box-shadow: 0 24px 60px rgba(0,0,0,.6); overflow: hidden; }
.mua-panel[hidden], .mua-panel [data-pane][hidden] { display: none !important; }
.mua-hd { display: flex; align-items: center; justify-content: space-between; padding: 16px 18px 12px; border-bottom: 1px solid var(--gb-line); }
.mua-hd b { font: 800 1.35rem var(--gb-font-body); font-stretch: 62%; letter-spacing: .02em; text-transform: uppercase; }
.mua-hd b em { font-family: var(--gb-font-serif); font-style: italic; font-weight: 500; text-transform: none; color: var(--gb-gold); font-stretch: normal; }
.mua-x { background: none; border: 0; color: var(--gb-ink-2); cursor: pointer; padding: 6px; }
.mua-x svg { width: 20px; height: 20px; }
.mua-tabs { display: flex; gap: 22px; padding: 0 18px; border-bottom: 1px solid var(--gb-line); }
.mua-tabs button { background: none; border: 0; border-bottom: 2px solid transparent; padding: 12px 0 10px; color: var(--gb-ink-2); font: 700 .72rem var(--gb-font-body); letter-spacing: .14em; text-transform: uppercase; cursor: pointer; }
.mua-tabs button[aria-selected="true"] { color: var(--gb-ink); border-bottom-color: var(--gb-gold); }
.mua-body { flex: 1; overflow-y: auto; padding: 16px 18px; }
.mua-prog { height: 4px; background: var(--gb-line); border-radius: 2px; overflow: hidden; margin: 6px 0 4px; }
.mua-prog i { display: block; height: 100%; background: var(--gb-gold); }
.mua-sub { font-size: .82rem; color: var(--gb-ink-3); margin: 0 0 12px; }
.mua-ck { list-style: none; margin: 0; padding: 0; }
.mua-ck li { display: grid; grid-template-columns: 22px minmax(0, 1fr) auto; gap: 10px; align-items: center; padding: 11px 0; border-bottom: 1px solid var(--gb-line); }
.mua-ck .c { width: 20px; height: 20px; border-radius: 50%; border: 1.5px solid var(--gb-line-strong); display: grid; place-items: center; color: var(--gb-cta-ink, #17120A); }
.mua-ck .ok .c { background: var(--gb-gold); border-color: var(--gb-gold); }
.mua-ck .c svg { width: 13px; height: 13px; }
.mua-ck b { display: block; font-size: .9rem; }
.mua-ck .ok b { color: var(--gb-ink-3); text-decoration: line-through; }
.mua-ck small { display: block; font-size: .78rem; color: var(--gb-ink-3); line-height: 1.4; }
.mua-go { background: none; border: 1px solid var(--gb-line-strong); color: var(--gb-ink); border-radius: 6px; padding: 6px 10px; font: 700 .66rem var(--gb-font-body); letter-spacing: .12em; text-transform: uppercase; cursor: pointer; }
.mua-go:hover { border-color: var(--gb-champagne); color: var(--gb-champagne); }
.mua-h { font-size: .68rem; font-weight: 700; letter-spacing: .18em; text-transform: uppercase; color: var(--gb-ink-3); margin: 22px 0 6px; }
.mua-faq details { border-bottom: 1px solid var(--gb-line); }
.mua-faq summary { cursor: pointer; padding: 11px 0; font-size: .9rem; }
.mua-faq p { margin: 0 0 12px; font-size: .86rem; color: var(--gb-ink-2); line-height: 1.55; }
.mua-msgs { display: flex; flex-direction: column; gap: 10px; }
.mua-m { max-width: 88%; padding: 10px 13px; border-radius: 12px; font-size: .88rem; line-height: 1.55; white-space: pre-wrap; }
.mua-m.me { align-self: flex-end; background: var(--gb-gold-tint); border: 1px solid rgba(212,175,55,.35); }
.mua-m.ai { align-self: flex-start; background: var(--gb-surface); border: 1px solid var(--gb-line); }
.mua-m.info { align-self: stretch; max-width: none; background: none; border: 1px dashed var(--gb-line-strong); color: var(--gb-ink-2); font-size: .82rem; }
.mua-m .mua-go { margin-top: 8px; }
.mua-typing { align-self: flex-start; color: var(--gb-ink-3); font-size: .82rem; font-style: italic; }
.mua-chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 12px; }
.mua-chips button { background: none; border: 1px solid var(--gb-line-strong); color: var(--gb-ink-2); border-radius: 999px; padding: 6px 11px; font-size: .78rem; cursor: pointer; }
.mua-chips button:hover { border-color: var(--gb-champagne); color: var(--gb-champagne); }
.mua-in { display: grid; grid-template-columns: minmax(0, 1fr) 44px; gap: 8px; padding: 12px 18px 14px; border-top: 1px solid var(--gb-line); }
.mua-in textarea { resize: none; height: 44px; max-height: 120px; padding: 11px 12px; background: var(--gb-surface); border: 1px solid var(--gb-line-strong); border-radius: 10px; color: var(--gb-ink); font: 16px var(--gb-font-body); }
.mua-in textarea:focus { outline: none; border-color: var(--gb-champagne); }
.mua-in button { border: 0; border-radius: 10px; background: var(--gb-gold); color: var(--gb-cta-ink, #17120A); cursor: pointer; display: grid; place-items: center; }
.mua-in button:disabled { opacity: .5; }
.mua-in button svg { width: 20px; height: 20px; }
.mua-note { font-size: .7rem; color: var(--gb-ink-3); padding: 0 18px 10px; margin-top: -6px; }
@media (max-width: 768px) {
  .mua-fab { bottom: calc(76px + env(safe-area-inset-bottom, 0px)); right: 14px; height: 46px; padding: 0 14px; }
  .mua-fab span { display: none; }
  .mua-panel { right: 0; left: 0; bottom: 0; width: 100%; height: calc(100vh - 60px); height: calc(100dvh - 60px); border-radius: 18px 18px 0 0; }
}`;

export function mountAssistant({ goTab } = {}) {
  if (document.getElementById('mua-fab')) return;
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const fab = document.createElement('button');
  fab.id = 'mua-fab'; fab.type = 'button'; fab.className = 'mua-fab'; fab.setAttribute('aria-haspopup', 'dialog'); fab.setAttribute('aria-controls', 'mua-panel');
  fab.innerHTML = `${IC.spark}<span>Besoin d’aide ?</span>`;
  const panel = document.createElement('section');
  panel.id = 'mua-panel'; panel.className = 'mua-panel'; panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Assistante MuaBook');
  panel.innerHTML = `
    <div class="mua-hd"><b>Votre <em>assistante</em></b><button type="button" class="mua-x" aria-label="Fermer">${IC.close}</button></div>
    <div class="mua-tabs" role="tablist">
      <button type="button" role="tab" aria-selected="true" data-t="guide">Ma fiche</button>
      <button type="button" role="tab" aria-selected="false" data-t="ask">Une question</button>
    </div>
    <div class="mua-body" data-pane="guide"><p class="mua-sub">Chargement…</p></div>
    <div class="mua-body" data-pane="ask" hidden>
      <div class="mua-msgs" aria-live="polite"><div class="mua-m ai">Bonjour ! Posez-moi une question sur votre fiche, vos devis ou vos réservations. Je réponds en quelques secondes.</div></div>
      <div class="mua-chips">${['Comment avoir plus de demandes ?', 'Comment rédiger ma présentation ?', 'Quels prix afficher ?', 'Comment fonctionne le devis ?'].map(q => `<button type="button">${q}</button>`).join('')}</div>
    </div>
    <form class="mua-in" data-pane="ask" hidden><textarea rows="1" maxlength="600" placeholder="Votre question…" aria-label="Votre question"></textarea><button type="submit" aria-label="Envoyer">${IC.send}</button></form>
    <p class="mua-note" data-pane="ask" hidden>Réponses générées par une IA : vérifiez avant d’appliquer un conseil important.</p>`;
  document.body.append(fab, panel);

  const $ = (s) => panel.querySelector(s);
  let user = null, loaded = false, history = [], busy = false;
  const open = async (v = panel.hidden) => {
    panel.hidden = !v; fab.setAttribute('aria-expanded', String(v));
    if (v) { renderGuide(); $('.mua-x').focus(); }   // toujours à jour : elle vient peut-être d'ajouter une photo
  };
  fab.addEventListener('click', () => open());
  $('.mua-x').addEventListener('click', () => { open(false); fab.focus(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) { open(false); fab.focus(); } });
  panel.querySelectorAll('[role=tab]').forEach(b => b.addEventListener('click', () => {
    panel.querySelectorAll('[role=tab]').forEach(x => x.setAttribute('aria-selected', String(x === b)));
    panel.querySelectorAll('[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== b.dataset.t; });
    if (b.dataset.t === 'ask') $('textarea').focus();
  }));
  // « Faire » : aller à l'onglet concerné de l'espace pro
  panel.addEventListener('click', (e) => {
    const g = e.target.closest('[data-go]'); if (!g) return;
    if (typeof goTab === 'function') { goTab(g.dataset.go); if (window.matchMedia('(max-width: 768px)').matches) open(false); }
  });

  async function renderGuide() {
    const box = $('[data-pane="guide"]');
    try {
      user = user || (await supabase.auth.getUser()).data.user;
      const items = await profileChecks(user);
      const done = items.filter(i => i.ok).length, pct = items.length ? Math.round(done / items.length * 100) : 0;
      box.innerHTML = `
        <p class="mua-h" style="margin-top:0;">Votre fiche est complète à ${pct} %</p>
        <div class="mua-prog"><i style="width:${pct}%"></i></div>
        <p class="mua-sub">${pct === 100 ? 'Tout est en place. Partagez le lien de votre fiche sur Instagram !' : 'Une fiche complète apparaît mieux et reçoit plus de demandes.'}</p>
        <ul class="mua-ck">${items.sort((a, b) => a.ok - b.ok).map(i => `<li class="${i.ok ? 'ok' : ''}"><span class="c">${i.ok ? IC.check : ''}</span><span><b>${esc(i.t)}${i.soft && !i.ok ? ' <small style="display:inline;letter-spacing:.1em;text-transform:uppercase;">· facultatif</small>' : ''}</b><small>${esc(i.d)}</small></span>${i.ok ? '' : `<button type="button" class="mua-go" data-go="${i.tab}">${esc(i.go)}</button>`}</li>`).join('')}</ul>
        <p class="mua-h">Questions fréquentes</p>
        <div class="mua-faq">${FAQ.map(f => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p>${f.tab ? `<p><button type="button" class="mua-go" data-go="${f.tab}">Y aller</button></p>` : ''}</details>`).join('')}</div>`;
      loaded = true;
    } catch (e) {
      console.error(e);
      box.innerHTML = `<p class="mua-sub">Le guide n’a pas pu se charger. Les questions fréquentes restent disponibles :</p><div class="mua-faq">${FAQ.map(f => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}</div>`;
    }
  }

  // ── Étage 2 : question libre ──
  const msgs = $('.mua-msgs'), ta = $('textarea'), btn = $('.mua-in button');
  const add = (cls, html) => { const d = document.createElement('div'); d.className = 'mua-m ' + cls; d.innerHTML = html; msgs.appendChild(d); d.scrollIntoView({ block: 'end' }); return d; };
  const fallback = (question, reason) => {
    const why = { quota: 'L’assistante IA a atteint sa limite pour aujourd’hui.', limit: 'Vous avez posé beaucoup de questions aujourd’hui : l’IA reprend demain.', unavailable: 'L’assistante IA n’est pas disponible pour le moment.' }[reason] || 'L’assistante IA ne répond pas pour le moment.';
    const hits = searchFaq(question);
    add('info', `${esc(why)} ${hits.length ? 'Voici ce qui devrait vous aider :' : 'Le guide « Ma fiche » reste disponible, avec les questions fréquentes.'}`);
    hits.forEach(f => add('ai', `<b>${esc(f.q)}</b>\n${esc(f.a)}${f.tab ? `\n<button type="button" class="mua-go" data-go="${f.tab}">Y aller</button>` : ''}`));
  };
  async function ask(q) {
    q = q.trim(); if (!q || busy) return;
    busy = true; btn.disabled = true; ta.value = '';
    add('me', esc(q));
    history.push({ role: 'user', content: q });
    const typing = document.createElement('div'); typing.className = 'mua-typing'; typing.textContent = 'L’assistante écrit…'; msgs.appendChild(typing);
    try {
      const { data, error } = await supabase.functions.invoke('assistant-mua', { body: { messages: history.slice(-8) } });
      typing.remove();
      if (error || !data || data.fallback || !data.reply) { history.pop(); fallback(q, data?.reason); }
      else { history.push({ role: 'assistant', content: data.reply }); add('ai', esc(data.reply)); }
    } catch (e) { typing.remove(); history.pop(); fallback(q, 'error'); }
    busy = false; btn.disabled = false; ta.focus();
  }
  $('.mua-in').addEventListener('submit', (e) => { e.preventDefault(); ask(ta.value); });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(ta.value); } });
  ta.addEventListener('input', () => { ta.style.height = '44px'; ta.style.height = Math.min(120, ta.scrollHeight) + 'px'; });
  $('.mua-chips').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) ask(b.textContent); });

  return { open, refresh: () => { loaded = false; if (!panel.hidden) renderGuide(); } };
}
