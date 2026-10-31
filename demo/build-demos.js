#!/usr/bin/env node
/**
 * build-demos.js — turn the real overlays into playable landing-page demos.
 *
 * The demos on the landing page are not copies of the game. They are the
 * actual overlay files with their socket swapped for a fake one, so what a
 * visitor sees is pixel-for-pixel what a streamer gets in OBS.
 *
 * Why a generator instead of hand-edited copies: an embedded demo rots. The
 * overlay changes, the demo does not, and six months later the landing page is
 * advertising a version of the game that no longer exists. Here the edits are
 * mechanical and re-runnable, so re-syncing after any overlay change is:
 *
 *     node landing/demo/build-demos.js
 *
 * What it changes, and nothing else:
 *   1. drops the socket.io <script> (there is no server to talk to)
 *   2. replaces  const socket = io();  with an in-page fake
 *   3. repoints /asset paths at demo/assets (GitHub Pages serves this repo
 *      under /wordguess/, so absolute paths would 404)
 *   4. inlines the driver that turns postMessage into socket events
 *
 * The landing page holds the buttons and drives each demo through
 * postMessage, which keeps the iframe a pure overlay — the same split the
 * real app has between controller and overlay.
 *
 * Every replacement is anchored and asserted. If an anchor stops matching
 * because the overlay was refactored, this fails loudly rather than emitting
 * a demo that silently renders nothing.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const HERE = __dirname;                     // landing/demo
const APP = path.join(HERE, '..', '..');    // project root
const DRIVERS = path.join(HERE, 'drivers');

// The fake socket. The overlay only ever listens, so it cannot tell the
// difference between this and a real connection.
const FAKE_SOCKET = `const socket = (function () {
  // Stands in for socket.io. The overlay calls .on() to listen and .emit() to
  // talk; nothing is listening to it, and .fire() is how the demo driver plays
  // events back in. Same shape, no network.
  const handlers = {};
  return {
    connected: true,
    on(ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); return this; },
    emit() { return this; },
    fire(ev, data) {
      (handlers[ev] || []).forEach(function (fn) {
        try { fn(data); } catch (e) { console.error('[wg-demo]', ev, e); }
      });
      return this;
    }
  };
})();
window.WGDemoSocket = socket;`;

// Off-screen pause.
//
// Four demos on one page is four live overlays, and loading="lazy" only
// delays the first load: once a frame is up it runs forever whether or not
// anyone can see it. That is not just the drivers' timers. overlay.html runs
// two permanent requestAnimationFrame loops (coinFrame and tugFrame) and
// splat.html clears and repaints a 1920x1080 canvas every frame, so an
// unwatched demo costs about as much as a watched one.
//
// This holds every timer and animation frame in the document while the parent
// page says the section is out of view. It patches the window rather than
// asking each driver to cooperate, so it covers the overlay's own loops too
// and needs no change to any driver. Nothing here runs unless the parent
// sends {ev:'vis'}, so a demo opened on its own behaves exactly as before.
const PAUSE_SHIM = `(function () {
  var _st = window.setTimeout, _si = window.setInterval,
      _ct = window.clearTimeout, _ci = window.clearInterval,
      _raf = window.requestAnimationFrame, _caf = window.cancelAnimationFrame;
  var paused = false, live = {}, frames = [];
  // Our handles start well above any the browser will hand out, so clear()
  // can tell one of ours from a native one and pass the rest through.
  var seq = 1e9;

  function stop(rec) { if (rec.h) (rec.repeat ? _ci : _ct)(rec.h); rec.h = 0; }
  function arm(rec, ms) {
    rec.due = Date.now() + ms;
    rec.h = rec.repeat
      ? _si(function () { rec.due = Date.now() + rec.ms; rec.fn(); }, ms)
      : _st(function () { delete live[rec.id]; rec.fn(); }, ms);
  }
  function make(repeat) {
    var native = repeat ? _si : _st;
    return function (fn, ms) {
      // setTimeout('code') and the like: hand it straight to the browser.
      if (typeof fn !== 'function') return native.apply(window, arguments);
      var extra = [].slice.call(arguments, 2);
      var rec = {
        id: ++seq, repeat: repeat, ms: ms > 0 ? ms : 0, h: 0, due: 0, rest: 0,
        fn: extra.length ? function () { fn.apply(window, extra); } : fn
      };
      live[rec.id] = rec;
      if (paused) rec.rest = rec.ms;   // armed on resume, with its full wait
      else arm(rec, rec.ms);
      return rec.id;
    };
  }
  function drop(id) {
    var rec = live[id];
    if (!rec) return false;
    delete live[id];
    stop(rec);
    return true;
  }

  window.setTimeout = make(false);
  window.setInterval = make(true);
  window.clearTimeout = function (id) { if (!drop(id)) _ct(id); };
  window.clearInterval = function (id) { if (!drop(id)) _ci(id); };

  window.requestAnimationFrame = function (fn) {
    if (!paused) return _raf.call(window, fn);
    // A loop that re-requests itself parks here, so it unwinds after one more
    // body and picks up where it left off on resume.
    var id = ++seq;
    frames.push({ id: id, fn: fn });
    return id;
  };
  window.cancelAnimationFrame = function (id) {
    for (var i = 0; i < frames.length; i++) {
      if (frames[i].id === id) { frames.splice(i, 1); return; }
    }
    if (_caf) _caf.call(window, id);
  };

  function setPaused(on) {
    if (on === paused) return;
    paused = on;
    var now = Date.now();
    Object.keys(live).forEach(function (k) {
      var rec = live[k];
      if (on) { rec.rest = Math.max(0, rec.due - now); stop(rec); }
      // An interval resumes on a fresh full period rather than the sliver that
      // was left. Nobody can tell, and it keeps this honest about phase.
      else { arm(rec, rec.repeat ? rec.ms : rec.rest); }
    });
    if (!on) {
      var q = frames; frames = [];
      q.forEach(function (f) { _raf.call(window, f.fn); });
    }
  }

  window.addEventListener('message', function (e) {
    var d = e.data;
    if (d && d.wg === 1 && d.ev === 'vis') setPaused(!d.on);
  });

  // A frame that lazy-loads while it is already out of view would otherwise
  // run from boot until the parent's first message arrives. Start held if the
  // parent has marked us as one it manages and we are nowhere near the
  // viewport. The marker matters: a demo embedded by a page that never sends
  // these messages, like the standalone previews in demo/, must not start
  // paused and then wait forever for a resume that is not coming.
  try {
    var fe = window.frameElement;
    if (fe && fe.hasAttribute('data-wg-vis')) {
      var r = fe.getBoundingClientRect(), vh = parent.innerHeight || 0;
      if (r.bottom < 0 || r.top > vh) paused = true;
    }
  } catch (e) { /* cross-origin: keep running */ }
})();`;

// Absolute app paths -> files that exist next to the generated demo.
// The PNGs are re-encoded as WebP by the asset step (89% smaller, same pixels
// on screen because the renderer scales by the source image's own width).
const ASSET_MAP = [
  ["'/slime.png'", "'assets/slime.webp'"],
  ["'/poop.png'", "'assets/poop.webp'"],
  ["'/nut.png'", "'assets/nut.webp'"],
  ["'/woosh.mp3'", "'assets/woosh.mp3'"],
  ["'/splat.mp3'", "'assets/splat.mp3'"],
];

const TARGETS = [
  { src: 'splat.html', out: 'splat.html', driver: 'splat.js' },
  { src: 'overlay.html', out: 'drop4.html', driver: 'drop4.js' },
  { src: 'chat.html', out: 'chatoverlay.html', driver: 'chatoverlay.js' },
  { src: 'overlay.html', out: 'wordguess.html', driver: 'wordguess.js' },
];

let failed = 0;

/** Replace `find` exactly once, or record why we could not. */
function swapOnce(html, find, replace, what, file) {
  const n = html.split(find).length - 1;
  if (n !== 1) {
    console.error(`  FAIL  ${file}: expected 1 "${what}", found ${n}`);
    failed++;
    return html;
  }
  console.log(`  ok    ${what}`);
  return html.replace(find, replace);
}

for (const t of TARGETS) {
  const srcPath = path.join(APP, t.src);
  console.log(`\n${t.src} -> demo/${t.out}`);

  if (!fs.existsSync(srcPath)) {
    console.error(`  FAIL  source missing: ${srcPath}`);
    failed++;
    continue;
  }
  let html = fs.readFileSync(srcPath, 'utf8');

  html = swapOnce(html, '<script src="/socket.io.min.js"></script>\n', '',
    'remove socket.io script', t.src);
  html = swapOnce(html, 'const socket = io();', FAKE_SOCKET + '\n\n' + PAUSE_SHIM,
    'swap socket for the fake, add the off-screen pause', t.src);

  for (const [from, to] of ASSET_MAP) {
    if (html.includes(from)) html = swapOnce(html, from, to, `asset ${from}`, t.src);
  }

  // Anything still pointing at the app root would 404 under /wordguess/.
  // A literal preceded by + is the tail of a built-up url, not an app path:
  // 'https://cdn.7tv.app/emote/' + id + '/1x.webp' is fine and must not trip
  // this, or the guard cries wolf and stops being worth having.
  const leftover = [];
  const re = /['"]\/[a-z0-9_.-]+\.(png|mp3|js|css|webp)['"]/gi;
  for (const m of html.matchAll(re)) {
    const before = html.slice(0, m.index).replace(/\s+$/, '').slice(-1);
    if (before !== '+') leftover.push(m[0]);
  }
  if (leftover.length) {
    console.error(`  FAIL  ${t.src}: unmapped absolute paths: ${[...new Set(leftover)].join(', ')}`);
    failed++;
  }

  const driverPath = path.join(DRIVERS, t.driver);
  if (!fs.existsSync(driverPath)) {
    console.error(`  FAIL  driver missing: ${driverPath}`);
    failed++;
    continue;
  }
  const driver = fs.readFileSync(driverPath, 'utf8');
  html = swapOnce(html, '</body>',
    `<script>\n/* generated from demo/drivers/${t.driver} — edit that, not this */\n${driver}\n</script>\n</body>`,
    'inline the driver', t.src);

  const banner = `<!-- GENERATED by landing/demo/build-demos.js from ${t.src}. Do not edit:\n`
    + `     re-run the generator instead, or your change is lost on the next sync. -->\n`;
  html = html.replace(/^<!DOCTYPE html>\n/i, `<!DOCTYPE html>\n${banner}`);

  fs.writeFileSync(path.join(HERE, t.out), html);
  console.log(`  wrote demo/${t.out}  (${(html.length / 1024).toFixed(1)} KB)`);
}

if (failed) {
  console.error(`\n${failed} problem(s). No demo should be published from this run.`);
  process.exit(1);
}
console.log('\nAll demos generated cleanly.');
