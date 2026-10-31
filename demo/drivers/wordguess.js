/* Word Guess demo driver.
 *
 * Inlined into demo/wordguess.html by build-demos.js. Everything above this
 * point is the real overlay, untouched.
 *
 * Word Guess is driven by `state` plus two one-shot events, `round-start` and
 * `round-won`. The overlay owns the letter-reveal animation, the point colour,
 * the countdown bar, the winner card and the hand-off to the podium, so this
 * driver only has to be a server: hold a word, reveal letters on a clock, and
 * announce a winner.
 *
 * The visitor plays a chat member rather than the streamer. They type into the
 * chat panel on the landing page, the guess arrives here as a postMessage, and
 * a correct one wins the round for real: the overlay runs its own win sequence
 * and puts them on the podium. That is the whole pitch for this mode, so the
 * demo lets them do it rather than describing it.
 */
(function () {
  'use strict';
  var sock = window.WGDemoSocket;
  if (!sock) { console.error('[wg-demo] no fake socket'); return; }

  var HINT = 9;                               // seconds between letter reveals
  var PTS = [100, 80, 60, 40, 25, 15, 10];    // POINT_SEQUENCE, from server.js
  var ME = { platform: 'twitch', username: 'you' };

  // Deliberately gettable words. A visitor who cannot win in one go learns
  // nothing about the mode, and a landing page gets about one attempt.
  var WORDS = [
    { w: 'GUITAR',  cat: 'music',   wrong: ['banjo', 'violin', 'ukulele', 'harp', 'cello', 'mandolin'] },
    { w: 'PENGUIN', cat: 'animals', wrong: ['puffin', 'walrus', 'seal', 'otter', 'pelican', 'toucan'] },
    { w: 'PIZZA',   cat: 'food',    wrong: ['pasta', 'tacos', 'burger', 'nachos', 'waffle', 'donut'] },
    { w: 'VOLCANO', cat: 'nature',  wrong: ['glacier', 'canyon', 'geyser', 'island', 'tornado', 'desert'] }
  ];
  var BOTS = ['mossy_', 'bricknoodle', 'quietstorm', 'TTV_hank', 'pondscum', 'lagspike',
              'MrsWiggles', 'notthebees', 'bigyud', 'crumb', 'halfwatt', 'pixelgoblin'];
  var FILLER = ['no idea', 'someone get it', 'im out', 'come on chat', 'what even is that',
                'this is hard', 'nope', 'wait i know this', 'chat??', 'one letter left'];
  // Seeded so the podium is never a single lonely row on the first win.
  var SCORES = { 'twitch|bricknoodle': 240, 'tiktok|mossy_': 185, 'twitch|lagspike': 120 };

  var wi = -1, word = '', cat = '', wrong = [], shown = [], ptsIdx = 0;
  var active = false, hintAt = 0, hintTimer = null, botTimer = null, primed = false;
  // The app ships two looks: transparent (an OBS source over gameplay) and
  // solid (the overlay paints its own background, for a full-screen scene).
  // Same markup, different stylesheet branch, so the demo can just flip it.
  var opaque = false;

  function rand(a) { return a[Math.floor(Math.random() * a.length)]; }
  function post(msg) { msg.wg = 1; try { parent.postMessage(msg, '*'); } catch (e) { /* standalone */ } }
  // A name keeps the same platform for the whole demo. Rolling it per message
  // would put the same person on TikTok and Twitch a line apart, which is the
  // sort of detail that quietly tells a visitor the thing is fake.
  function platformOf(name) {
    if (name === ME.username) return ME.platform;
    var h = 0;
    for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 1000;
    return (h % 2) ? 'twitch' : 'tiktok';
  }
  function chat(user, text, kind) {
    post({ ev: 'chat', user: user, text: text, kind: kind || '', platform: platformOf(user) });
  }

  function masked() {
    return word.split('').map(function (ch, i) { return shown[i] ? ch : '_'; });
  }

  function board() {
    return Object.keys(SCORES).sort(function (a, b) { return SCORES[b] - SCORES[a]; })
      .slice(0, 10).map(function (k) {
        var i = k.indexOf('|');
        return { platform: k.slice(0, i), username: k.slice(i + 1), points: SCORES[k] };
      });
  }

  // Mirrors buildState() in server.js. Sounds are off on purpose: the overlay
  // synthesises them with WebAudio, and a browser only unlocks that after a
  // gesture inside the document that plays it. The visitor types in the parent
  // page, so the context would stay suspended and every win would log a warning
  // for a sound nobody hears. Better to say so in state than to pretend.
  function push() {
    sock.fire('state', {
      active: active,
      masked: masked(),
      wordLength: word.length,
      category: cat,
      categoryHintEnabled: true,
      hintInterval: HINT,
      hintCount: ptsIdx,
      hintRemaining: active ? Math.max(0, (hintAt - Date.now()) / 1000) : 0,
      points: PTS[Math.min(ptsIdx, PTS.length - 1)],
      pointsIndex: ptsIdx,
      pointSequence: PTS,
      leaderboard: board(),
      gameMode: 'wordguess',
      theme: 'purple',
      overlayOpaque: opaque,
      soundsEnabled: false,
      soundVolume: 0,
      countdownSting: false
    });
  }

  // ---- the round -----------------------------------------------------------
  function startRound() {
    wi = (wi + 1) % WORDS.length;
    var W = WORDS[wi];
    word = W.w; cat = W.cat; wrong = W.wrong.slice();
    shown = word.split('').map(function () { return false; });
    ptsIdx = 0;
    active = true;
    hintAt = Date.now() + HINT * 1000;

    push();                       // draw the new word before the layer returns
    sock.fire('round-start');
    post({ ev: 'turn' });
    chat('system', 'New round. Category: ' + cat, 'sys');
    // Prime the first round only. The demo is held while it is off screen, so
    // without this the chat panel is one lonely system line at the moment a
    // visitor first scrolls to it.
    if (!primed) {
      primed = true;
      for (var i = 0; i < 3 && wrong.length; i++) {
        chat(rand(BOTS), wrong.splice(Math.floor(Math.random() * wrong.length), 1)[0]);
      }
    }

    clearInterval(hintTimer);
    hintTimer = setInterval(tick, 250);
    clearTimeout(botTimer);
    botTimer = setTimeout(botGuess, 2200 + Math.random() * 1800);
  }

  function hidden() {
    var out = [];
    for (var i = 0; i < word.length; i++) if (!shown[i]) out.push(i);
    return out;
  }

  function tick() {
    if (!active || Date.now() < hintAt) return;
    var left = hidden();
    // Never strip it down to a single blank: at that point it is not a guess
    // any more, and chat should have taken it long before.
    if (left.length <= 1 || ptsIdx >= PTS.length - 1) { botWins(); return; }
    shown[rand(left)] = true;
    ptsIdx++;
    hintAt = Date.now() + HINT * 1000;
    push();
  }

  function botGuess() {
    if (!active) return;
    var gap;
    if (wrong.length) {
      chat(rand(BOTS), wrong.splice(Math.floor(Math.random() * wrong.length), 1)[0]);
      gap = 2200 + Math.random() * 2200;
    } else {
      // Out of plausible wrong answers. A chat that keeps talking at the same
      // rate with nothing left to guess reads as a bot loop, which is exactly
      // what it is. Real chat goes quiet when it is stuck, so this does too.
      chat(rand(BOTS), rand(FILLER));
      gap = 5000 + Math.random() * 4000;
    }
    botTimer = setTimeout(botGuess, gap);
  }

  function botWins() {
    var who = rand(BOTS);
    chat(who, word.toLowerCase());
    win({ platform: platformOf(who), username: who });
  }

  function win(by) {
    if (!active) return;
    active = false;
    clearInterval(hintTimer); clearTimeout(botTimer);

    var pts = PTS[Math.min(ptsIdx, PTS.length - 1)];
    var key = by.platform + '|' + by.username;
    SCORES[key] = (SCORES[key] || 0) + pts;

    sock.fire('round-won', {
      platform: by.platform, username: by.username,
      points: pts, word: word, leaderboard: board()
    });
    post({ ev: 'won', mine: by.username === ME.username, who: by.username, points: pts, word: word });

    // The overlay holds the winner card for 3.2s, then swaps to the podium.
    // Give the podium a few seconds of its own before the next word.
    setTimeout(startRound, 8200);
  }

  // ---- the visitor's guess -------------------------------------------------
  function norm(s) { return String(s || '').toUpperCase().replace(/[^A-Z]/g, ''); }

  window.addEventListener('message', function (e) {
    var d = e.data;
    if (!d || d.wg !== 1) return;
    if (d.ev === 'mode') { opaque = !!d.opaque; push(); return; }
    if (d.ev !== 'guess') return;
    var txt = String(d.text || '').trim();
    if (!txt) return;
    chat(ME.username, txt, 'me');
    if (!active) return;
    if (norm(txt) === norm(word)) win(ME);
  });

  // ---- framing -------------------------------------------------------------
  // The overlay is 1920x1080 because that is what OBS gives it. Measure what is
  // actually drawn and let the parent crop to it on narrow screens, rather
  // than guessing a zoom.
  //
  // Deliberately counts the cards whether or not they are on screen. Every
  // layer and card stays in the document at opacity 0, so all of their boxes
  // are measurable, and taking the lot gives one rectangle that holds anything
  // the round can put on screen. Measuring only what is currently visible gave
  // a tighter crop that then grew the first time a winner card appeared, and a
  // window that resizes under the visitor mid-round is worse than one that is
  // 1% smaller throughout. It costs almost nothing here: the leaderboard card
  // is 828 wide against the word's 643, so the envelope is the card either way.
  var FRAMED = ['#pointsBadge', '#word', '#winnerCard', '#revealCard', '#leaderCard'];
  // Height only. .center is width:94% of 1920 and the tagline and pills are
  // blocks inside it, so letting any of them set the width would crop to
  // almost the whole canvas and leave the word tiny in the middle of it.
  var V_ONLY = ['.timerwrap', '#wordTagline', '#pills'];

  function reportBounds() {
    var x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9, got = 0;
    FRAMED.forEach(function (sel) {
      var el = document.querySelector(sel);
      if (!el) return;
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      x1 = Math.min(x1, r.left); y1 = Math.min(y1, r.top);
      x2 = Math.max(x2, r.right); y2 = Math.max(y2, r.bottom);
      got++;
    });
    if (!got) return;
    V_ONLY.forEach(function (sel) {
      var el = document.querySelector(sel);
      if (!el) return;
      if (getComputedStyle(el).display === 'none') return;
      var r = el.getBoundingClientRect();
      if (!r.height) return;
      y1 = Math.min(y1, r.top); y2 = Math.max(y2, r.bottom);
    });
    post({ ev: 'bounds', x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
  }

  // ---- boot ----------------------------------------------------------------
  post({ ev: 'ready' });
  startRound();
  setInterval(reportBounds, 600);
  window.addEventListener('resize', reportBounds);
})();
