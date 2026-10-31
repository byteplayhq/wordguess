/* Drop 4 demo driver.
 *
 * Inlined into demo/drop4.html by build-demos.js. Everything above this point
 * is the real overlay, untouched.
 *
 * The whole mode is driven by one event, `c4-state`. The overlay diffs each
 * state against the last one to work out what changed, and animates the drop,
 * the column flash, the win line and the confetti by itself. So this driver
 * never animates anything: it emits successive board states and gets all of
 * that for free, exactly as the real server does.
 *
 * The visitor plays the streamer (red). Chat votes against them, which is the
 * thing worth showing: one person against a whole room. Chat lines are posted
 * to the parent page, because the overlay has no chat renderer of its own and
 * adding one here would stop this being the real overlay.
 */
(function () {
  'use strict';
  var sock = window.WGDemoSocket;
  if (!sock) { console.error('[wg-demo] no fake socket'); return; }

  var COLS = 7, ROWS = 6, RED = 1, YEL = 2;
  var VOTE_SECONDS = 6;

  var NAMES = ['pixelgoblin','mossy_','TTV_hank','bricknoodle','quietstorm','vee',
               'notthebees','lagspike','crumb','pondscum','MrsWiggles','bigyud',
               'twoleftfeet','halfwatt','nocturne_','toastmalone'];
  // Flavour only. In the real game these do not count: server.js takes a bare
  // 1-7 and nothing else, so putting a number inside a sentence here would
  // teach people a rule the app does not have.
  var TAUNTS = ['get him','no chance','block it','he sees it','nahhh','trust',
                'counter it','wake up chat','easy','we had him'];
  var IDLE = ['hi chat','first time here','this is my game','how long has he been on',
              'he is cooking','nah he is not cooking','go on then','W stream',
              'my guy is thinking','someone wake him up','chat we lost last time',
              'rematch','whats the record','he always picks middle'];

  var st, timer = null, voteTicker = null, idleTicker = null, lockInput = false;
  // The app ships two looks: transparent (an OBS source over gameplay) and
  // solid (the overlay paints its own background). Both are this same file;
  // only `overlayOpaque` in the `state` event differs.
  var opaque = false;
  // name -> column, mirroring c4.votes on the server: one vote each, changeable.
  var voters = {};

  function blank() {
    return { active:true, phase:'host', cells:new Array(COLS*ROWS).fill(0),
             tally:new Array(COLS).fill(0), giftCols:new Array(COLS).fill(false),
             timeLeft:0, voteCount:0, hostScore:0, chatScore:0, winner:0, winnerVoters:[] };
  }
  function push() { sock.fire('c4-state', JSON.parse(JSON.stringify(st))); }
  function rand(a) { return a[Math.floor(Math.random() * a.length)]; }

  function landingRow(cells, c) {
    for (var r = ROWS - 1; r >= 0; r--) if (cells[r*COLS + c] === 0) return r;
    return -1;
  }
  function playable(cells) {
    var out = [];
    for (var c = 0; c < COLS; c++) if (landingRow(cells, c) >= 0) out.push(c);
    return out;
  }
  // Same four directions the overlay's own win check uses.
  function wins(cells, p) {
    var dirs = [[0,1],[1,0],[1,1],[1,-1]];
    for (var r = 0; r < ROWS; r++) for (var c = 0; c < COLS; c++) {
      if (cells[r*COLS+c] !== p) continue;
      for (var d = 0; d < dirs.length; d++) {
        var dr = dirs[d][0], dc = dirs[d][1], n = 1;
        while (n < 4) {
          var rr = r + dr*n, cc = c + dc*n;
          if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS || cells[rr*COLS+cc] !== p) break;
          n++;
        }
        if (n === 4) return true;
      }
    }
    return false;
  }

  function chat(text, who, isVote) {
    post({ ev:'chat', user: who || rand(NAMES), text: text, vote: !!isVote });
  }
  function retally() {
    st.tally = new Array(COLS).fill(0);
    var names = Object.keys(voters);
    for (var i = 0; i < names.length; i++) st.tally[voters[names[i]]]++;
    st.voteCount = names.length;   // distinct voters, as the server counts them
  }
  // Chat never actually stops talking, so neither does this. Idle chatter
  // carries no numbers, because a number outside the vote window is ignored.
  function startIdle() {
    stopIdle();
    idleTicker = setInterval(function () {
      if (st.phase === 'vote') return;
      chat(rand(IDLE));
    }, 1700 + Math.random() * 1400);
  }
  function stopIdle() { if (idleTicker) { clearInterval(idleTicker); idleTicker = null; } }
  function post(msg) {
    msg.wg = 1;
    try { parent.postMessage(msg, '*'); } catch (e) { /* standalone */ }
  }

  // ---- the round -----------------------------------------------------------
  function drop(col, who) {
    var r = landingRow(st.cells, col);
    if (r < 0) return false;
    st.cells[r*COLS + col] = who;
    return true;
  }

  function playerMove(col) {
    if (lockInput || st.phase !== 'host') return;
    if (!drop(col, RED)) return;
    lockInput = true;
    if (wins(st.cells, RED)) { finish(RED); return; }
    if (!playable(st.cells).length) { finish(0); return; }
    push();
    setTimeout(startVote, 650);   // let the disc land before chat piles in
  }

  function startVote() {
    st.phase = 'vote';
    voters = {};
    st.giftCols = new Array(COLS).fill(false);
    retally();
    st.timeLeft = VOTE_SECONDS;
    push();

    var open = playable(st.cells);
    // A crowd is not uniform: a couple of columns get most of the noise.
    var hot = [rand(open), rand(open)];

    voteTicker = setInterval(function () {
      var n = 1 + Math.floor(Math.random() * 2);
      for (var i = 0; i < n; i++) {
        var who = rand(NAMES);
        if (Math.random() < 0.3) { chat(rand(TAUNTS), who); continue; }  // pure noise
        var col = Math.random() < 0.62 ? rand(hot) : rand(open);
        voters[who] = col;              // overwrites, so a name cannot stack votes
        chat(String(col + 1), who, true);
      }
      retally();
      push();
    }, 420);

    timer = setInterval(function () {
      st.timeLeft--;
      push();
      if (st.timeLeft <= 0) { clearInterval(timer); clearInterval(voteTicker); chatMove(); }
    }, 1000);
  }

  function chatMove() {
    var best = -1, bestN = -1;
    for (var c = 0; c < COLS; c++) {
      if (landingRow(st.cells, c) < 0) continue;
      if (st.tally[c] > bestN) { bestN = st.tally[c]; best = c; }
    }
    if (best < 0) { finish(0); return; }

    st.phase = 'host';
    drop(best, YEL);
    if (wins(st.cells, YEL)) { finish(YEL); return; }
    if (!playable(st.cells).length) { finish(0); return; }
    voters = {}; retally();
    st.timeLeft = 0;
    push();
    lockInput = false;
    post({ ev:'turn' });
  }

  function finish(winner) {
    clearInterval(timer); clearInterval(voteTicker);
    st.phase = 'over';
    st.winner = winner;
    st.timeLeft = 0;
    if (winner === RED) { st.hostScore++; chat('nooo', 'chat'); }
    else if (winner === YEL) {
      st.chatScore++;
      // The overlay credits top voters on a chat win, so give it some.
      st.winnerVoters = [0,1,2].map(function () {
        return { username: rand(NAMES), platform: 'twitch', points: 10 + Math.floor(Math.random()*40) };
      });
    }
    push();
    post({ ev:'over', winner: winner });
    setTimeout(reset, 5200);
  }

  function reset() {
    var hs = st.hostScore, cs = st.chatScore;
    st = blank();
    st.hostScore = hs; st.chatScore = cs;
    voters = {};
    push();
    lockInput = false;
    post({ ev:'turn' });
  }

  // ---- column click targets over the board ---------------------------------
  function mountColumns() {
    var wrap = document.getElementById('c4BoardWrap');
    if (!wrap) return false;
    var css = document.createElement('style');
    css.textContent =
      // pointer-events:auto matters. The overlay turns clicks off across the
      // board so it never steals input from OBS, and that inherits straight
      // into anything injected here. Without this the strips are invisible to
      // the mouse and nothing happens.
      '#wgCols{position:absolute;inset:0;z-index:30;display:flex;pointer-events:auto}' +
      '#wgCols .k{flex:1;cursor:pointer;border-radius:10px;pointer-events:auto;' +
        'transition:background .14s ease}' +
      '#wgCols.off .k{cursor:default}' +
      '#wgCols:not(.off) .k:hover{background:rgba(255,255,255,.10)}' +
      '#wgCols .k[data-full="1"]{cursor:not-allowed}' +
      '#wgCols:not(.off) .k[data-full="1"]:hover{background:rgba(255,0,0,.07)}';
    document.head.appendChild(css);

    var host = document.createElement('div');
    host.id = 'wgCols';
    for (var c = 0; c < COLS; c++) {
      var k = document.createElement('div');
      k.className = 'k';
      k.setAttribute('role', 'button');
      k.setAttribute('aria-label', 'Drop in column ' + (c + 1));
      (function (col, el) {
        el.addEventListener('click', function () { playerMove(col); });
      })(c, k);
      host.appendChild(k);
    }
    wrap.appendChild(host);

    // Keep the strips in step with whose turn it is.
    setInterval(function () {
      host.classList.toggle('off', lockInput || st.phase !== 'host');
      for (var c = 0; c < COLS; c++) {
        host.children[c].setAttribute('data-full', landingRow(st.cells, c) < 0 ? '1' : '0');
      }
    }, 200);
    return true;
  }

  // ---- framing -------------------------------------------------------------
  // The overlay is 1920x1080 because that is what OBS gives it, and Drop 4
  // uses the middle third. On a landing-page card that means most of the frame
  // is empty, which reads as "small and far apart". Rather than guess a zoom,
  // measure what is actually drawn and let the parent crop to it.
  // Measuring #c4Layer is useless: its header stretches edge to edge and the
  // confetti layer is a permanent full-screen child, so the box is the whole
  // 1920x1080. Measure the parts that actually carry the game instead.
  // Selectors, not ids: the scorebar and header carry classes, not ids, and
  // getElementById silently matched nothing, which is how the scorebar ended
  // up outside the crop.
  var FRAMED = ['.c4-scorebar', '#c4Votes', '#c4BoardWrap', '#c4Prompt'];
  // The header is edge-to-edge, so it sets the top of the frame but must not
  // set its width, or the crop blows out to the full 1920 again.
  var V_ONLY = ['.c4-head'];

  function reportBounds() {
    var x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9, got = 0;
    FRAMED.forEach(function (sel) {
      var e = document.querySelector(sel);
      if (!e) return;
      var r = e.getBoundingClientRect();
      if (!r.width || !r.height) return;         // c4Votes collapses off-vote
      x1 = Math.min(x1, r.left); y1 = Math.min(y1, r.top);
      x2 = Math.max(x2, r.right); y2 = Math.max(y2, r.bottom);
      got++;
    });
    if (!got) return;
    V_ONLY.forEach(function (sel) {
      var e = document.querySelector(sel);
      if (!e) return;
      var r = e.getBoundingClientRect();
      if (!r.height) return;
      y1 = Math.min(y1, r.top); y2 = Math.max(y2, r.bottom);
    });
    post({ ev:'bounds', x:x1, y:y1, w:x2 - x1, h:y2 - y1 });
  }

  // Mode and look both arrive on `state`, exactly as they do from the server.
  // Sending the real event is also what hides the word-guess countdown bar
  // (it belongs to word guess only), rather than this driver reaching into
  // the overlay's DOM to hide it by hand.
  function pushState() {
    sock.fire('state', {
      gameMode: 'connect4', overlayOpaque: opaque, theme: 'purple',
      soundsEnabled: false, soundVolume: 0, leaderboard: []
    });
  }

  window.addEventListener('message', function (e) {
    var d = e.data;
    if (!d || d.wg !== 1 || d.ev !== 'mode') return;
    opaque = !!d.opaque;
    pushState();
  });

  // ---- boot ----------------------------------------------------------------
  pushState();

  st = blank();
  push();   // builds the board and shows the layer

  // c4Build() runs on the first state, so the wrap only exists after that.
  var tries = 0;
  (function waitForBoard() {
    if (mountColumns()) {
      post({ ev:'ready' });
      post({ ev:'turn' });
      // Prime a few lines before the ticker starts. The demo is held while it
      // is off screen, so without this the chat panel is blank at the moment a
      // visitor first scrolls to it, then fills one line every two seconds.
      for (var i = 0; i < 5; i++) chat(rand(IDLE));
      startIdle();
      reportBounds();
      // The layer resizes as phases change (vote bars appear and go), so keep
      // the parent's crop honest rather than measuring once at boot.
      setInterval(reportBounds, 1000);
      window.addEventListener('resize', reportBounds);
      return;
    }
    if (tries++ > 40) { console.error('[wg-demo] c4BoardWrap never appeared'); return; }
    setTimeout(waitForBoard, 50);
  })();
})();
