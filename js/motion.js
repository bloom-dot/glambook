// MuaBook — motion design (styles : css/motion.css). À charger dans <head>, sans defer, pour éviter un clignotement :
//   <link rel="stylesheet" href="/css/motion.css"/>  <script src="/js/motion.js"></script>
// Sans JavaScript, ou si la personne a demandé moins d'animations, la page reste telle quelle.
(function () {
  var root = document.documentElement;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return;
  root.classList.add('mo');
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var all = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };

  function hero() {
    var h1 = $('.hero h1'); if (!h1) return;
    if (!$('.mo-l', h1)) {
      h1.innerHTML = h1.innerHTML.split(/<br\s*\/?>/i).map(function (l, i) { return '<span class="mo-l" style="--i:' + i + '"><span>' + l.trim() + '</span></span>'; }).join(' ');
      var em = $('em', h1);
      if (em) em.insertAdjacentHTML('beforeend', '<svg class="mo-trait" viewBox="0 0 300 24" preserveAspectRatio="none" aria-hidden="true"><path pathLength="1" d="M4 15C60 5 120 4 170 9s90 7 126-3"/></svg>');
    }
    var img = $('.hero > img');
    if (img && !$('.mo-lum')) {
      img.insertAdjacentHTML('afterend', '<div class="mo-lum" aria-hidden="true"><i></i></div>');
      var sec = $('.hero'), lum = $('.mo-lum'), x = innerWidth * .62, y = 200, tx = x, ty = y, raf = 0;
      var pas = function () { x += (tx - x) * .08; y += (ty - y) * .08; lum.style.setProperty('--x', x + 'px'); lum.style.setProperty('--y', y + 'px'); raf = Math.abs(tx - x) + Math.abs(ty - y) > .5 ? requestAnimationFrame(pas) : 0; };
      sec.addEventListener('pointermove', function (e) { var b = sec.getBoundingClientRect(); tx = e.clientX - b.left; ty = e.clientY - b.top; if (!raf) raf = requestAnimationFrame(pas); }, { passive: true });
    }
  }

  // Rideau : s'applique aussi aux cartes ajoutées plus tard (résultats de recherche)
  var voir = new IntersectionObserver(function (es) {
    // On surveille le cadre, pas la photo : masquée par clip-path, elle compte comme invisible pour le navigateur
    es.forEach(function (e) { if (e.isIntersecting) { voir.unobserve(e.target); requestAnimationFrame(function () { all('.mo-rideau', e.target).forEach(function (m) { m.classList.add('vu'); }); }); } });
  }, { threshold: .15 });
  function rideaux() {
    all('.pick-card img, .pro > img, img.artist-card-cover').forEach(function (im) {
      if (im.classList.contains('mo-rideau')) return;
      im.classList.add('mo-rideau');
      var c = im.closest('.artist-card, .pick-card');
      if (c) im.style.setProperty('--d', [].indexOf.call(c.parentNode.children, c) % 3);
      voir.observe(im.parentNode);
      setTimeout(function () { im.classList.add('vu'); }, 6000); // filet de sécurité : jamais de photo cachée
    });
  }

  function index() {
    var nav = $('.index'); if (!nav || nav.dataset.mo) return; nav.dataset.mo = 1;
    var liens = all('a', nav);
    if (matchMedia('(hover: hover) and (min-width: 901px)').matches) {
      var v = document.createElement('div'); v.className = 'mo-vue'; v.setAttribute('aria-hidden', 'true');
      v.innerHTML = liens.map(function (a) { return '<img alt="" src="' + $('img', a).getAttribute('src') + '">'; }).join('');
      document.body.appendChild(v);
      var x = 0, y = 0, tx = 0, ty = 0, on = false, raf = 0;
      var pas = function () { var dx = tx - x; x += dx * .14; y += (ty - y) * .14; v.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) rotate(' + Math.max(-7, Math.min(7, dx * .05)) + 'deg)'; raf = on ? requestAnimationFrame(pas) : 0; };
      nav.addEventListener('pointermove', function (e) { tx = Math.min(e.clientX + 28, innerWidth - 270); ty = Math.max(12, Math.min(e.clientY - 160, innerHeight - 332)); if (!on) { x = tx; y = ty; } on = true; if (!raf) raf = requestAnimationFrame(pas); });
      nav.addEventListener('pointerleave', function () { on = false; v.classList.remove('on'); });
      liens.forEach(function (a, i) { a.addEventListener('pointerenter', function () { v.classList.add('on'); all('img', v).forEach(function (m, k) { m.classList.toggle('on', k === i); }); }); });
    } else {
      // Au doigt : la ligne au milieu de l'écran s'allume pendant le défilement
      var io = new IntersectionObserver(function (es) { es.forEach(function (e) { e.target.classList.toggle('ici', e.isIntersecting); }); }, { rootMargin: '-49.9% 0px -49.9% 0px' });
      liens.forEach(function (a) { io.observe(a); });
    }
  }

  function fil() {
    var s = $('.steps'); if (!s || $('.mo-fil', s)) return;
    var et = all(':scope > div', s);
    s.insertAdjacentHTML('afterbegin', '<div class="mo-fil" aria-hidden="true"><i></i></div>');
    var f = $('.mo-fil', s), att = 0;
    var maj = function () {
      att = 0; var b = s.getBoundingClientRect(), h = innerHeight;
      var p = b.height > h * .5 ? (h * .7 - b.top) / b.height : (h * .92 - b.top) / (h * .5);
      p = Math.max(0, Math.min(1, p)); f.style.setProperty('--p', p);
      et.forEach(function (d, i) { d.classList.toggle('passe', p > i / et.length + .04); });
    };
    addEventListener('scroll', function () { if (!att) att = requestAnimationFrame(maj); }, { passive: true }); addEventListener('resize', maj); maj();
  }

  function envoye() {
    var ok = $('.gb-done .done-ok'); if (!ok || $('.mo-poudre', ok)) return;
    var h = ''; for (var i = 0; i < 16; i++) { var a = i / 16 * 6.283 + Math.random() * .3, r = 60 + Math.random() * 60; h += '<i class="mo-poudre" style="--tx:' + (Math.cos(a) * r).toFixed() + 'px;--ty:' + (Math.sin(a) * r).toFixed() + 'px"></i>'; }
    ok.insertAdjacentHTML('beforeend', h);
  }

  // La photo touchée devient la couverture : la fiche l'affiche tout de suite, sans attendre la base
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a.artist-card'); if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    var im = $('img.artist-card-cover', a); if (!im) return;
    all('img.artist-card-cover').forEach(function (m) { m.style.viewTransitionName = ''; });
    im.style.viewTransitionName = 'mo-photo';
    try { sessionStorage.setItem('mo-photo', JSON.stringify({ p: new URL(a.href).pathname, s: im.currentSrc || im.src })); } catch (_) {}
  });
  function couverture() {
    var z = $('.p-hero'); if (!z) return;
    try {
      var m = JSON.parse(sessionStorage.getItem('mo-photo') || 'null'); sessionStorage.removeItem('mo-photo');
      if (!m || m.p !== location.pathname || !/^https?:/.test(m.s)) return;
      var im = new Image(); im.src = m.s; im.alt = ''; im.className = 'cover mo-avant'; im.style.viewTransitionName = 'mo-photo'; z.prepend(im);
    } catch (_) {}
  }

  function tout() { hero(); rideaux(); index(); fil(); envoye(); couverture(); }
  window.muaMotion = { rejouer: tout };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tout); else tout();
  addEventListener('DOMContentLoaded', function () {
    new MutationObserver(function () { rideaux(); envoye(); }).observe(document.body, { childList: true, subtree: true });
    var go = $('.search .go'); if (go) setTimeout(function () { go.classList.add('reflet'); }, 1900);
  });
})();
