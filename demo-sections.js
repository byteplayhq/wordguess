/* Drives the four playable demo sections on the landing page.
 *
 * Each section is an iframe running the real overlay with its socket swapped
 * for a fake one (see demo/build-demos.js). This file is the page side: it
 * scales each frame, renders the chat panels, and relays the visitor's input
 * into the right iframe.
 *
 * Everything is keyed off data-wg on the section, so adding Scramble or Tug of
 * War later is markup plus a driver, with nothing to change here.
 */
(function () {
  'use strict';

  var LOGO = {
    twitch: '<svg class="plogo tw" viewBox="0 0 24 24"><path fill="currentColor" d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714z"/></svg>',
    tiktok: '<svg class="plogo tt" viewBox="0 0 24 24"><path fill="currentColor" d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.43 3.98-2.11 6.15-1.7.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/></svg>'
  };

  // Same idea as the app: a name always gets the same colour and the same
  // platform, so a regular is recognisable from one line to the next.
  function hash(name, mod) {
    var h = 0;
    for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % mod;
    return h;
  }
  function hue(name) { return hash(name, 360); }
  function platformOf(name) { return (hash(name, 1000) % 2) ? 'twitch' : 'tiktok'; }

  var MAX_ROWS = 18;

  // Below this viewport width the window is too narrow to show all 1920 px and
  // still leave the overlay readable, so it crops to the drawn area instead.
  var CROP_UP_TO = 700;
  // Breathing room around the crop, as a fraction of its longest side.
  var CROP_PAD = 0.04;
  // How tall a cropped window may get, relative to its width. Drop 4's drawn
  // area is portrait, and without a cap a phone would get a window taller than
  // the screen. 1.25 lets the board use the height it needs while leaving room
  // for the chat panel under it on a 375x812 phone.
  var CROP_MAX_RATIO = 1.25;
  // And never more than this much of the screen's height, whatever the width
  // says. Without it a 660 px tablet gets a window 740 px tall, which is the
  // whole screen for one demo with its chat panel pushed off the bottom.
  var CROP_MAX_VH = 0.62;

  function section(sec) {
    var frame = sec.querySelector('.wg-ratio');
    var iframe = frame && frame.querySelector('iframe');
    if (!iframe) return;

    var log = sec.querySelector('.wg-log');
    var note = sec.querySelector('.wg-note');
    var form = sec.querySelector('.wg-form');
    var input = form && form.querySelector('input');
    var seg = sec.querySelector('.wg-seg');

    // ---- scale the frame -------------------------------------------------
    // Desktop shows the whole 1920x1080, because that is the browser source
    // OBS gives the overlay and the point is its real proportion to the
    // canvas. A phone cannot afford that: at 325 px wide the whole canvas
    // renders at 17% and the word lands around 22 px. So on a phone the
    // window crops to the part the overlay actually draws in.
    //
    // The drivers already report that area as a `bounds` message. Splat never
    // sends one, because its splats land anywhere on the canvas and there is
    // nothing to crop to, so it keeps the full frame at every width. That
    // falls out of the absence of the message rather than being special-cased.
    var bx = 0, by = 0, bw = 0, bh = 0, haveBounds = false;

    // Union, never shrink. The drawn area changes as cards and vote bars come
    // and go, and a window that resized with it would shift the page under the
    // visitor's thumb on every round.
    function grow(d) {
      if (!(d.w > 0 && d.h > 0)) return false;
      if (!haveBounds) {
        bx = d.x; by = d.y; bw = d.w; bh = d.h; haveBounds = true;
        return true;
      }
      var x1 = Math.min(bx, d.x), y1 = Math.min(by, d.y);
      var x2 = Math.max(bx + bw, d.x + d.w), y2 = Math.max(by + bh, d.y + d.h);
      if (x1 === bx && y1 === by && x2 === bx + bw && y2 === by + bh) return false;
      bx = x1; by = y1; bw = x2 - x1; bh = y2 - y1;
      return true;
    }

    function fit() {
      var cw = frame.clientWidth;
      if (!cw) return;
      if (haveBounds && window.innerWidth <= CROP_UP_TO) {
        var pad = Math.max(bw, bh) * CROP_PAD;
        var x = bx - pad, y = by - pad, w = bw + pad * 2, h = bh + pad * 2;
        var maxH = Math.min(cw * CROP_MAX_RATIO, window.innerHeight * CROP_MAX_VH);
        var s = Math.min(cw / w, maxH / h);
        // transform-origin is top left and the list applies right to left, so
        // the inner translate puts the crop's corner at 0,0 before the scale,
        // and the outer one centres whatever width is left over.
        iframe.style.transform = 'translate(' + ((cw - w * s) / 2).toFixed(2) + 'px,0) ' +
          'scale(' + s.toFixed(5) + ') ' +
          'translate(' + (-x).toFixed(1) + 'px,' + (-y).toFixed(1) + 'px)';
        frame.classList.add('wg-crop');
        frame.style.height = Math.round(h * s) + 'px';
      } else {
        iframe.style.transform = 'scale(' + (cw / 1920) + ')';
        frame.classList.remove('wg-crop');
        frame.style.height = '';
      }
      // The chrome bar says "Browser source · 1920 x 1080", which stops being
      // true of what is on screen once the window is showing part of the
      // canvas. The class drops the dimensions and keeps the label.
      sec.classList.toggle('wg-cropped', frame.classList.contains('wg-crop'));
    }
    fit();
    if (window.ResizeObserver) new ResizeObserver(fit).observe(frame);
    // Also on resize, not only when ResizeObserver is missing: a cropped
    // window is capped against the viewport height, and a phone turning
    // sideways changes that without changing the window's width.
    window.addEventListener('resize', fit);

    // ---- stop the demo while nobody can see it ---------------------------
    // loading="lazy" only delays the first load. After that an overlay runs
    // its timers and animation frames forever, on screen or not, and four of
    // them at once is real work for a page someone is only scrolling past.
    // The iframe answers this with the pause shim that build-demos.js injects.
    var onScreen = false, booted = false;
    // Set before the frame loads, which tells the shim inside it that this
    // page will manage its visibility, so it can start held if it loads while
    // already scrolled past.
    iframe.setAttribute('data-wg-vis', '1');
    function tellVis() {
      if (!booted) return;   // nothing is listening in there yet
      try {
        iframe.contentWindow.postMessage({ wg: 1, ev: 'vis', on: onScreen }, '*');
      } catch (e) { /* not loaded */ }
    }
    iframe.addEventListener('load', function () { booted = true; tellVis(); });
    if (window.IntersectionObserver) {
      new IntersectionObserver(function (entries) {
        onScreen = entries[entries.length - 1].isIntersecting;
        tellVis();
      // A little early, so a demo is already running by the time it is in view
      // rather than visibly starting up as the visitor arrives at it.
      }, { rootMargin: '150px 0px' }).observe(frame);
    } else {
      onScreen = true;
    }

    // ---- chat panel ------------------------------------------------------
    function line(user, text, kind, isVote) {
      if (!log) return;
      var sys = kind === 'sys';
      var d = document.createElement('div');
      d.className = 'wg-msg' + (kind ? ' ' + kind : '') + (isVote ? ' vote' : '');
      if (!sys) d.innerHTML = LOGO[platformOf(user)] || '';
      if (!sys) {
        var u = document.createElement('span');
        u.className = 'u';
        if (kind !== 'me') u.style.color = 'hsl(' + hue(user) + ' 72% 68%)';
        u.textContent = user;
        d.appendChild(u);
      }
      var t = document.createElement('span');
      t.className = 't';
      t.textContent = text;
      d.appendChild(t);
      log.appendChild(d);
      while (log.children.length > MAX_ROWS) log.removeChild(log.firstChild);
    }

    // ---- the visitor types ----------------------------------------------
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var v = input.value.trim();
        if (!v) return;
        input.value = '';
        iframe.contentWindow.postMessage({ wg: 1, ev: 'guess', text: v }, '*');
      });
    }

    // ---- transparent / solid --------------------------------------------
    // Same overlay, same markup: the app flips a class on body from the
    // `overlayOpaque` field in state, so the page flips the field.
    if (seg) {
      seg.addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (!b) return;
        [].forEach.call(this.children, function (x) {
          x.setAttribute('aria-pressed', String(x === b));
        });
        iframe.contentWindow.postMessage(
          { wg: 1, ev: 'mode', opaque: b.getAttribute('data-op') === '1' }, '*');
      });
    }

    // ---- messages back from the overlay ----------------------------------
    // Several sections are listening at once, so each one checks the message
    // came from its own iframe before acting on it.
    window.addEventListener('message', function (e) {
      if (e.source !== iframe.contentWindow) return;
      var d = e.data;
      if (!d || d.wg !== 1) return;

      if (d.ev === 'chat') {
        line(d.user, d.text, d.kind || (d.user === 'system' ? 'sys' : ''), d.vote);
      } else if (d.ev === 'bounds') {
        // Only refit when the area actually got bigger, or a 1 Hz report would
        // mean a 1 Hz reflow of the window for the whole visit. The union
        // settles within a round or two.
        if (grow(d)) fit();
      } else if (d.ev === 'turn') {
        if (note) note.textContent = sec.getAttribute('data-wg') === 'drop4'
          ? 'Your move. Pick a column.' : '';
      } else if (d.ev === 'won') {
        if (note) note.textContent = d.mine
          ? 'You got it. +' + d.points + ' points, and you are on the board.'
          : d.who + ' got it first. The word was ' + d.word + '.';
      } else if (d.ev === 'over') {
        if (note) note.textContent = d.winner === 1 ? 'You won that one.'
                                   : d.winner === 2 ? 'Chat won that one.' : 'Draw.';
        line('system', d.winner === 2 ? 'chat takes it' : 'round over', 'sys');
      } else if (d.ev === 'ready') {
        sec.classList.add('wg-ready');
        // Also the backstop for the pause message: if the frame's load event
        // beat this script, nothing would have told it whether it is in view.
        booted = true;
        tellVis();
      }
    });
  }

  function init() {
    var secs = document.querySelectorAll('[data-wg]');
    for (var i = 0; i < secs.length; i++) section(secs[i]);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
