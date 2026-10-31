/* Splat FX demo driver.
 *
 * Inlined into demo/splat.html by build-demos.js. Everything above this point
 * in that file is the real overlay, untouched.
 *
 * The buttons live INSIDE this document rather than on the landing page, and
 * that is not a layout preference. Browsers only allow audio after a gesture
 * in the document that plays it, and a click on a button in the parent page
 * does not count for an iframe. Buttons in here mean the whoosh and the splat
 * land on the very first click, with no "click to enable sound" nonsense.
 *
 * They hide while a splat is in flight and come back when the overlay is clear,
 * so the artwork is never fighting the UI for attention.
 */
(function () {
  'use strict';
  var sock = window.WGDemoSocket;
  if (!sock) { console.error('[wg-demo] no fake socket'); return; }

  var TYPES = [
    { id: 'slime', label: 'Slime', dot: '#6cb33a' },
    { id: 'poop',  label: 'Poop',  dot: '#8a5a30' },
    { id: 'nut',   label: 'Splat', dot: '#dfe3ea' }
  ];
  var NAMES = ['pixelgoblin', 'mossy_', 'TTV_hank', 'bricknoodle', 'quietstorm',
               'vee', 'notthebees', 'lagspike', 'crumb', 'DELETED_USER'];

  function rand(a) { return a[Math.floor(Math.random() * a.length)]; }

  // Sound settings arrive on `state`, exactly as the server sends them.
  // 56 is the app's default 80 taken down 30%: a landing page that shouts is
  // a landing page people close.
  sock.fire('state', { soundsEnabled: true, splatVolume: 56 });

  // ---- buttons -----------------------------------------------------------
  // Every size below is in canvas pixels, multiplied by --wgk. This document
  // is 1920x1080 and whoever embeds it scales the whole frame down to fit,
  // so a 14px label styled here arrives on screen at 14px times that scale.
  // --wgk is the inverse of the scale, which keeps the buttons the same size
  // on screen whether the frame is a third of 1920 on a desktop card or a
  // sixth of it on a phone. Hardcoding the multiplier is what made them five
  // pixels tall at phone widths.
  var css = document.createElement('style');
  css.textContent =
    ':root{--wgk:2.8}' +
    '.wg-demo-ui{position:fixed;left:0;right:0;bottom:calc(26px * var(--wgk));z-index:50;' +
      'display:flex;gap:calc(10px * var(--wgk));justify-content:center;flex-wrap:wrap;' +
      'padding:0 calc(16px * var(--wgk));' +
      'transition:opacity .28s ease,transform .28s ease}' +
    '.wg-demo-ui.is-busy{opacity:0;transform:translateY(calc(8px * var(--wgk)));pointer-events:none}' +
    '.wg-demo-ui button{font:600 calc(14px * var(--wgk))/1.2 Inter,system-ui,sans-serif;' +
      'color:#f4f4f8;cursor:pointer;' +
      'display:inline-flex;align-items:center;gap:calc(8px * var(--wgk));' +
      'padding:calc(11px * var(--wgk)) calc(18px * var(--wgk));' +
      'border-radius:calc(11px * var(--wgk));' +
      'background:#191926e6;border:max(1px,calc(1px * var(--wgk))) solid #3a3a52;' +
      'box-shadow:0 calc(6px * var(--wgk)) calc(16px * var(--wgk)) calc(-6px * var(--wgk)) rgba(0,0,0,.9),' +
        'inset 0 1px 0 rgba(255,255,255,.1);' +
      '-webkit-backdrop-filter:blur(22px);backdrop-filter:blur(22px);' +
      'transition:transform .12s ease,border-color .15s ease,background .15s ease}' +
    '.wg-demo-ui button:hover{transform:translateY(calc(-1px * var(--wgk)));' +
      'border-color:#58587a;background:#20202fe6}' +
    '.wg-demo-ui button:active{transform:translateY(0)}' +
    '.wg-demo-ui button:focus-visible{outline:calc(2px * var(--wgk)) solid #a855f7;' +
      'outline-offset:calc(2px * var(--wgk))}' +
    '.wg-demo-ui .d{width:calc(9px * var(--wgk));height:calc(9px * var(--wgk));' +
      'border-radius:50%;flex:none}' +
    '@media (prefers-reduced-motion:reduce){.wg-demo-ui{transition:none}}';
  document.head.appendChild(css);

  // How much the embedder shrank us. getBoundingClientRect on the iframe
  // element reflects the transform, so this is the real on-screen size, and
  // the frame is same-origin so reading it is allowed. Standalone (no parent)
  // keeps the 2.8 default above.
  function syncScale() {
    var fe;
    try { fe = window.frameElement; } catch (e) { return; }   // cross-origin
    if (!fe) return;
    var w = fe.getBoundingClientRect().width;
    if (!w) return;
    document.documentElement.style.setProperty('--wgk', (1920 / w).toFixed(3));
  }
  syncScale();
  // Twice more, early: on a lazy-loaded frame the parent may not have applied
  // its transform yet when this first runs, and a wrong --wgk would stick.
  requestAnimationFrame(syncScale);
  setTimeout(syncScale, 400);
  // The page resizing does not resize us: our own viewport stays 1920 wide
  // whatever the transform is, so window.onresize never fires, and watching
  // the iframe is no good either because its layout box is a fixed 1920 and
  // only its painted size changes. The box that actually moves is the one the
  // iframe sits in, so watch that.
  try {
    var host = window.frameElement && window.frameElement.parentElement;
    if (window.ResizeObserver && host) new ResizeObserver(syncScale).observe(host);
  } catch (e) { /* cross-origin */ }

  var ui = document.createElement('div');
  ui.className = 'wg-demo-ui';
  TYPES.forEach(function (t) {
    var b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = '<span class="d" style="background:' + t.dot + '"></span>';
    b.appendChild(document.createTextNode(t.label));
    b.setAttribute('aria-label', 'Throw ' + t.label.toLowerCase());
    b.addEventListener('click', function () { throwSplat(t.id); });
    ui.appendChild(b);
  });
  document.body.appendChild(ui);

  // ---- throw, hide, wait, show -------------------------------------------
  var watching = null;

  function throwSplat(type) {
    sock.fire('splat', { type: type, username: rand(NAMES) });
    ui.classList.add('is-busy');
    waitUntilClear();
  }

  function waitUntilClear() {
    if (watching) return;
    // `items` is the overlay's own array of in-flight splats, and TOTAL is its
    // own animation length. Reading them instead of hardcoding a duration means
    // retiming the animation never desyncs these buttons.
    var hasItems = (typeof items !== 'undefined' && Array.isArray(items));
    var fallbackMs = ((typeof TOTAL === 'number' ? TOTAL : 5) * 1000) + 250;
    var deadline = Date.now() + fallbackMs;

    watching = setInterval(function () {
      var clear = hasItems ? items.length === 0 : false;
      if (clear || Date.now() >= deadline) {
        clearInterval(watching); watching = null;
        ui.classList.remove('is-busy');
      }
    }, 120);
  }

  // Let the landing page know the overlay is up, so it can fade the card in
  // rather than showing an empty frame while the iframe loads.
  try { parent.postMessage({ wg: 1, ev: 'ready' }, '*'); } catch (err) { /* standalone */ }
})();
