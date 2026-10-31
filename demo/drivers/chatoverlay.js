/* Chat overlay demo driver.
 *
 * Inlined into demo/chatoverlay.html by build-demos.js. Everything above this
 * point is the real chat overlay, untouched.
 *
 * The whole page is driven by one event, `chat`. Rows, platform logos, name
 * colours, emote parsing and the rise-and-fade are all the overlay's own code,
 * so this driver does nothing but post messages the way the server does.
 *
 * Payload shape, straight from the app:
 *   { username, message, platform:'twitch'|'tiktok', hue, emotes }
 * `hue` is the server-assigned name colour. `emotes` for Twitch is tmi's tag
 * format: { emoteId: ["start-end", ...] } over codepoint indices.
 */
(function () {
  'use strict';
  var sock = window.WGDemoSocket;
  if (!sock) { console.error('[wg-demo] no fake socket'); return; }

  // Twitch global emote ids. These resolve on Twitch's own emote CDN, which is
  // the same place the real overlay loads them from, so what shows here is the
  // actual image a viewer would see. TikTok emotes are left out: their urls are
  // per-creator and short-lived, so a demo could only fake them.
  //
  // Every id below was checked against
  //   https://static-cdn.jtvnw.net/emoticons/v2/<id>/default/dark/1.0
  // and returns a png. A dead id does not fail loudly: the overlay emits an
  // <img> with the emote word as its alt text, so the row quietly renders as
  // plain text and looks like the feature is broken. Two to keep out:
  // BibleThump's legacy id 86 and the original PogChamp's id 88 both 404 now
  // (PogChamp was retired in 2021 and reissued under 305954156).
  var EM = {
    Kappa:'25', LUL:'425618', '4Head':'354', PogChamp:'305954156',
    NotLikeThis:'58765', Kreygasm:'41', WutFace:'28087', HeyGuys:'30259'
  };

  // Build tmi-style emote ranges by finding the emote words in the message.
  function tag(msg) {
    var out = null, i = 0;
    var words = msg.split(' ');
    for (var w = 0; w < words.length; w++) {
      var id = EM[words[w]];
      if (id) {
        var start = i, end = i + Array.from(words[w]).length - 1;
        out = out || {};
        (out[id] = out[id] || []).push(start + '-' + end);
      }
      i += Array.from(words[w]).length + 1;   // +1 for the space
    }
    return out;
  }

  // A real WordGuess chat: mostly guesses, some reaction, both platforms mixed.
  var LINES = [
    ['tiktok', 'mossy_',        'guitar'],
    ['twitch', 'bricknoodle',   'HeyGuys is it banjo'],
    ['tiktok', 'quietstorm',    'VIOLIN'],
    ['twitch', 'TTV_hank',      'no chance lol LUL'],
    ['tiktok', 'pondscum',      'ukulele??'],
    ['twitch', 'lagspike',      'Kappa we are so bad at this'],
    ['tiktok', 'MrsWiggles',    'harp'],
    ['twitch', 'notthebees',    'GUITAR'],
    ['tiktok', 'bigyud',        'first time watching, this is fun'],
    ['twitch', 'crumb',         'cello'],
    ['tiktok', 'halfwatt',      'I had it'],
    ['twitch', 'pixelgoblin',   'banjo banjo banjo'],
    ['tiktok', 'vee',           'how do you not know this'],
    ['twitch', 'nocturne_',     'PogChamp'],
    ['tiktok', 'twoleftfeet',   'mandolin'],
    ['twitch', 'toastmalone',   'sitar 4Head'],
    ['tiktok', 'notthebees',    'W stream'],
    ['twitch', 'MrsWiggles',    'NotLikeThis chat we lost again'],
    ['tiktok', 'lagspike',      'rematch'],
    ['twitch', 'bigyud',        'ok one more round']
  ];

  // Same idea as the server: a name always gets the same hue, so regulars stay
  // recognisable between messages.
  function hue(name) {
    var h = 0;
    for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
    return h;
  }

  var n = 0;
  function emit() {
    var L = LINES[n % LINES.length];
    n++;
    sock.fire('chat', {
      platform: L[0], username: L[1], message: L[2],
      hue: hue(L[1]), emotes: L[0] === 'twitch' ? tag(L[2]) : null
    });
  }
  // Chat does not arrive on a metronome, so neither does this. One chain only:
  // priming by calling this would start four of them.
  function run() { emit(); setTimeout(run, 900 + Math.random() * 1500); }

  function post(msg) {
    msg.wg = 1;
    try { parent.postMessage(msg, '*'); } catch (e) { /* standalone */ }
  }

  // The overlay is 1920x1080 because that is what OBS gives it, and the feed is
  // anchored to the bottom left. The parent crops to this on narrow screens.
  //
  // A fixed rectangle rather than a measurement, unlike the other drivers. The
  // feed's own box is no use: it is width:100% of the canvas and it grows row by
  // row past the top of it, so measuring would crop to the whole 1920 and then
  // keep changing. Measuring the rows' text instead would settle only after the
  // table below had played through once, which is the first half-minute someone
  // is looking at it, and the window would resize under them as it went.
  //
  // So: measured once, by hand, with emotes loaded. The widest line in LINES
  // reaches 456 px and the bottom 560 px holds about eleven rows. 620 leaves
  // room for a longer line than any here. If you add a much longer one, check
  // it still fits, or its tail is quietly clipped on phones.
  post({ ev: 'bounds', x: 0, y: 520, w: 620, h: 560 });
  post({ ev: 'ready' });

  // Prime a few rows so the card is never empty on arrival, then run.
  for (var k = 0; k < 4; k++) emit();
  setTimeout(run, 1200);
})();
