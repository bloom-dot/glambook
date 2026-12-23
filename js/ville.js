// Pages « Maquilleuse à <ville> » : les fiches en ligne autour de la ville, de la plus proche à la plus éloignée.
import { supabase, esc, safeUrl, specialtyLabel } from '/js/supabase.js';
import { ICON, bookingModes, modeTag, fromPrice } from '/js/utils.js';
import { initNav } from '/js/nav.js';

initNav();
const box = document.getElementById('v-grid');
const { lat, lng, city, radius } = document.querySelector('[data-city]').dataset;
const R = Number(radius) || 40;
const km = (a) => {
  const t = (x) => x * Math.PI / 180, dLat = t(a.lat - lat), dLng = t(a.lng - lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(t(lat)) * Math.cos(t(a.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};
const PH = `<div class="artist-card-cover cover-ph" role="img" aria-label="Pas encore de photo">${ICON.image}</div>`;

try {
  const { data, error } = await supabase.from('artists_public').select('*').not('lat', 'is', null).limit(500);
  if (error) throw error;
  const near = (data || []).map(a => ({ ...a, _d: km(a) })).filter(a => a._d <= R).sort((x, y) => x._d - y._d);
  const modes = await bookingModes(supabase, near);
  document.getElementById('v-count').textContent = near.length
    ? `${near.length} maquilleuse${near.length > 1 ? 's' : ''} à moins de ${R} km`
    : `Bientôt des maquilleuses ${/^Pays /.test(city) ? 'dans le' : 'à'} ${city}`;
  box.innerHTML = near.length ? near.map(a => {
    const name = esc(a.display_name || 'Maquilleuse');
    const cover = safeUrl((a.photos || [])[0]?.url);
    const price = parseFloat(a.price_from) || 0;
    const specs = (a.specialties || []).slice(0, 2).map(s => esc(specialtyLabel(s)).toLowerCase()).join(', ');
    const d = a._d < 1 ? 'sur place' : `à ${a._d < 10 ? a._d.toFixed(1).replace('.', ',') : Math.round(a._d)} km`;
    return `<a class="artist-card" href="${a.slug ? '/artiste/' + encodeURIComponent(a.slug) : '/artist.html?id=' + encodeURIComponent(a.id)}" aria-label="Voir le profil de ${name}">
      ${cover ? `<img class="artist-card-cover" src="${esc(cover)}" alt="Réalisations de ${name}" loading="lazy"/>` : PH}
      <div class="artist-card-body">
        <div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px;"><span class="artist-name">${name}</span><span class="artist-price">${price ? fromPrice(price, a.currency) : 'Sur devis'}</span></div>
        <div class="artist-city">${esc(a.city || '')} · ${d}${specs ? ' — ' + specs : ''}</div>
        <div class="card-tags">${modeTag(modes.get(a.id))}</div>
      </div></a>`;
  }).join('') : `<div class="v-empty"><p>Aucune maquilleuse n’a encore de fiche en ligne autour ${/^Pays /.test(city) ? 'du' : 'de'} ${esc(city)}.</p>
      <a class="btn btn-primary" href="/artists.html">Voir toutes les maquilleuses</a>
      <a class="btn btn-ghost" href="/pro.html">Vous êtes maquilleuse ici ? Rejoignez MuaBook</a></div>`;
} catch (e) {
  console.error(e);
  box.innerHTML = `<div class="v-empty"><p>La liste ne peut pas s’afficher pour le moment.</p><a class="btn btn-primary" href="/artists.html?city=${encodeURIComponent(city)}&lat=${lat}&lng=${lng}&radius=50">Voir la recherche</a></div>`;
}
