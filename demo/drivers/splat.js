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
  var css = document.createElement('style');
  css.textContent =
    '.wg-demo-ui{position:fixed;left:0;right:0;bottom:26px;z-index:50;' +
      'display:flex;gap:10px;justify-content:center;flex-wrap:wrap;padding:0 16px;' +
      'transition:opacity .28s ease,transform .28s ease}' +
    '.wg-demo-ui.is-busy{opacity:0;transform:translateY(8px);pointer-events:none}' +
    '.wg-demo-ui button{font:600 14px Inter,system-ui,sans-serif;color:#f4f4f8;cursor:pointer;' +
      'display:inline-flex;align-items:center;gap:8px;padding:11px 18px;border-radius:11px;' +
      'background:#191926e6;border:1px solid #2a2a3a;' +
      '-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);' +
      'transition:transform .12s ease,border-color .15s ease,background .15s ease}' +
    '.wg-demo-ui button:hover{transform:translateY(-1px);border-color:#3f3f58;background:#20202fe6}' +
    '.wg-demo-ui button:active{transform:translateY(0)}' +
    '.wg-demo-ui button:focus-visible{outline:2px solid #a855f7;outline-offset:2px}' +
    '.wg-demo-ui .d{width:9px;height:9px;border-radius:50%;flex:none}' +
    '@media (prefers-reduced-motion:reduce){.wg-demo-ui{transition:none}}';
  document.head.appendChild(css);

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
