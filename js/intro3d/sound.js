// The 3D intro's sound: thunder, rain, splash, whale and the rest, all made by code with the
// Web Audio API, so there are no audio files. js/intro.js loads this only when sound is on.
//
// The whole film is mixed into two soundtracks, above the water and below it, using the same
// times the pictures use. The player keeps them in step with the film's clock, so sound can be
// turned on at any moment and lands on the right spot.

import { TIMES } from "./shared.js";
import { FLASHES } from "./storm.js";
import { HIT } from "./splash.js";
import { DIVE, UNDER } from "./stage.js";

const RATE = 32000; // samples a second: plenty for these sounds, and quicker to make than 48,000
const BOLT = FLASHES[0][0];
const SINK = (DIVE + UNDER) / 2; // the water is halfway up the lens
const WHALE = 6.55;              // its head comes into the picture

// ---------- Building blocks ----------
// Everything takes the film's times. `from` is where this soundtrack begins.
function studio(from, until) {
  const ctx = new OfflineAudioContext(2, Math.ceil((until - from) * RATE), RATE);
  let seed = 3;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; // the same soundtrack every time
  const between = (a, b) => a + (b - a) * rnd();

  // Moves a setting through [time, value] points. A plain number just sets it.
  const move = (param, points, how = "linearRampToValueAtTime") => {
    if (typeof points === "number") { param.value = points; return; }
    param.value = points[0][1];
    points.forEach(([t, v], i) => (i ? param[how](v, t - from) : param.setValueAtTime(v, t - from)));
  };
  const glide = (param, points) => move(param, points, "exponentialRampToValueAtTime"); // for pitch
  const gain = (to, points) => {
    const node = ctx.createGain();
    move(node.gain, points);
    node.connect(to);
    return node;
  };
  // A quick rise to `peak`, then a natural fade (`tail`: seconds to lose about two thirds).
  const hit = (to, at, peak, rise, tail) => {
    const node = gain(to, [[at, 0], [at + rise, peak]]);
    node.gain.setTargetAtTime(0, at + rise - from, tail);
    return node;
  };
  const filter = (to, type, pitch, q = 0.7) => {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.Q.value = q;
    glide(node.frequency, pitch);
    node.connect(to);
    return node;
  };
  const pan = (to, side) => {
    const node = ctx.createStereoPanner();
    node.pan.value = side;
    node.connect(to);
    return node;
  };
  const tone = (to, type, start, stop, pitch) => {
    const node = ctx.createOscillator();
    node.type = type;
    glide(node.frequency, pitch);
    node.connect(to);
    node.start(start - from);
    node.stop(stop - from);
    return node;
  };
  // Stereo noise, looped. White is an even hiss; brown is deep and soft, like far thunder.
  const fill = (seconds, next) => {
    const buffer = ctx.createBuffer(2, seconds * RATE, RATE);
    for (const side of [0, 1]) {
      const data = buffer.getChannelData(side), sample = next();
      for (let i = 0; i < data.length; i++) data[i] = sample(i / RATE);
    }
    return buffer;
  };
  const white = fill(4, () => () => rnd() * 2 - 1);
  const brown = fill(4, () => { let v = 0; return () => (v = v * 0.985 + (rnd() * 2 - 1) * 0.17); });
  const noise = (to, buffer, start, stop) => {
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.loop = true;
    node.connect(to);
    node.start(start - from, rnd() * 3);
    node.stop(stop - from);
  };
  // An echoing space: noise that dies away, getting duller as it does.
  const space = (to, seconds, dull) => {
    const node = ctx.createConvolver();
    node.buffer = fill(seconds, () => { let v = 0; return (t) => (v += (rnd() * 2 - 1 - v) * dull * Math.exp(-t * 0.8)) * Math.exp((-t * 5.5) / seconds) * Math.min(1, t * 60); });
    node.connect(to);
    return node;
  };
  // A water drop or bubble: a short note that slides up as the bubble closes.
  const blip = (to, at, pitch, slide, peak, tail) => tone(hit(to, at, peak, 0.004, tail), "sine", at, at + tail * 7, [[at, pitch], [at + tail * 2.5, pitch * slide]]);
  const out = filter(ctx.destination, "highpass", 42, 0.5); // nothing lower than speakers can play
  return { ctx, out, rnd, between, gain, hit, filter, pan, tone, white, brown, noise, space, blip };
}

// ---------- Above the water ----------
export function mixAbove() {
  const { ctx, out, rnd, between, gain, hit, filter, pan, tone, white, brown, noise, space, blip } = studio(0, SINK + 1.4);
  // As the lens goes under, all of this is muffled at once, then lost.
  const air = filter(gain(out, [[0, 0], [0.35, 1], [SINK - 0.08, 1], [SINK + 0.08, 0.7], [SINK + 1.35, 0]]), "lowpass", [[0, 15000], [SINK - 0.08, 15000], [SINK + 0.05, 340]]);
  const street = space(gain(air, 0.5), 2, 0.5);

  // Storm: low wind, then rain that builds all the way down to the street.
  noise(filter(gain(air, [[0, 0.1], [0.6, 0.17], [1.5, 0.2], [2.6, 0.1], [4.9, 0.05], [7.4, 0.05]]), "bandpass", [[0, 280], [0.9, 460], [1.6, 320], [2.4, 540], [4, 350]], 0.7), brown, 0, 7.4);
  noise(filter(gain(air, [[0, 0.008], [0.8, 0.022], [1.7, 0.035], [2.8, 0]]), "bandpass", [[0, 620], [1.2, 930], [2.6, 700]], 5), white, 0, 2.8);
  noise(filter(filter(gain(air, [[1.5, 0], [2.2, 0.014], [3.2, 0.03], [4.2, 0.055], [4.8, 0.075], [HIT - 0.02, 0.036], [HIT + 0.4, 0.042], [7.4, 0.042]]), "highpass", 1100, 0.5), "lowpass", [[1.5, 3200], [4.8, 8500]], 0.5), white, 1.5, 7.4);
  for (let i = 0; i < 100; i++) { // single drops, more and more of them
    const at = 2.3 + (DIVE - 2.3) * Math.sqrt(rnd()), near = (at - 2.3) / 3.6;
    blip(pan(air, between(-0.9, 0.9)), at, between(1800, 4600), between(1.1, 1.5), between(0.006, 0.024) * near, between(0.005, 0.012));
  }

  // Thunder, exactly on the bolt: a tearing crack, then a long roll.
  const crack = gain(air, 0.62), rumble = gain(air, [[0, 0], [0.09, 0.3], [0.34, 0.17], [0.58, 0.25], [0.95, 0.12], [1.3, 0.17], [1.8, 0.07], [2.3, 0.09], [3.6, 0]].map(([t, v]) => [BOLT + t, v]));
  crack.connect(street);
  rumble.connect(street);
  [[0, 0.3], [0.034, 0.2], [0.06, 0.26], [0.115, 0.15], [0.2, 0.09]].forEach(([late, peak], i) =>
    noise(filter(filter(pan(hit(crack, BOLT + late, peak, 0.002, 0.024 + 0.008 * i), (i % 3 - 1) * 0.4 - 0.15), "highpass", 700), "lowpass", 5200), white, BOLT + late, BOLT + late + 0.5));
  noise(filter(hit(crack, BOLT, 0.42, 0.004, 0.16), "lowpass", [[BOLT, 2600], [BOLT + 0.6, 260]]), white, BOLT, BOLT + 1.6);
  noise(filter(rumble, "lowpass", [[BOLT, 800], [BOLT + 3.6, 170]]), brown, BOLT, BOLT + 3.6);

  // The droplet: a tiny glass "ting" as it forms, a moment before the lightning.
  for (const [pitch, peak, tail] of [[2093, 0.045, 0.2], [5777, 0.02, 0.11], [11302, 0.007, 0.05]]) {
    const ring = hit(air, 0.34, peak, 0.004, tail);
    ring.connect(street);
    tone(ring, "sine", 0.34, 2, pitch);
  }

  // The dive down Wall Street: air rushing past, loudest where the picture streaks most.
  noise(filter(gain(air, [[2.7, 0], [3.4, 0.05], [4.05, 0.15], [4.5, 0.09], [HIT - 0.06, 0]]), "bandpass", [[2.7, 190], [4.05, 860], [HIT - 0.06, 260]], 0.8), white, 2.7, HIT);
  noise(filter(gain(air, [[2.7, 0], [4.05, 0.1], [HIT - 0.06, 0.01]]), "lowpass", 320), brown, 2.7, HIT);

  // The splash: a round "plop", crisp spray, and the crown's beads falling back in slow motion.
  const splash = gain(air, 0.8);
  splash.connect(street);
  blip(splash, HIT, 430, 2.6, 0.32, 0.04);
  blip(splash, HIT + 0.06, 820, 2, 0.15, 0.03);
  tone(hit(splash, HIT, 0.24, 0.004, 0.07), "sine", HIT, HIT + 0.6, [[HIT, 130], [HIT + 0.2, 62]]);
  noise(filter(hit(splash, HIT, 0.28, 0.002, 0.035), "highpass", 2200), white, HIT, HIT + 0.4);
  noise(filter(hit(splash, HIT + 0.01, 0.26, 0.012, 0.15), "bandpass", [[HIT, 2600], [HIT + 0.6, 1100]], 0.6), white, HIT, HIT + 1.2);
  for (let i = 0; i < 18; i++) blip(pan(splash, between(-0.7, 0.7)), HIT + 0.14 + 0.72 * rnd(), between(1000, 2900), between(1.2, 1.6), between(0.012, 0.042), between(0.012, 0.024));
  return ctx.startRendering();
}

// ---------- Below the water ----------
const DEEP = SINK - 0.2; // where this soundtrack begins
export function mixBelow() {
  const { ctx, out, rnd, between, gain, hit, filter, pan, tone, white, brown, noise, space, blip } = studio(DEEP, TIMES.END);
  const water = gain(out, [[DEEP, 1], [TIMES.EXIT - 0.1, 1], [TIMES.EXIT + 0.45, 0.4], [TIMES.END - 0.1, 0]]); // fades out into the dashboard
  const sea = space(gain(water, 0.9), 2.8, 0.35);

  // Going under: a soft gulp, a rush of bubbles, then the deep.
  noise(filter(hit(water, SINK - 0.1, 0.26, 0.1, 0.22), "lowpass", 420), brown, SINK - 0.1, 8);
  tone(hit(water, SINK - 0.06, 0.12, 0.06, 0.16), "sine", SINK - 0.06, 7.4, [[SINK - 0.06, 95], [SINK + 0.5, 48]]);
  const bubbles = filter(water, "lowpass", 2400);
  bubbles.connect(gain(sea, 0.35));
  for (let i = 0; i < 64; i++) { // most of them in the first second, then a few strays
    const rush = i < 56, at = rush ? SINK - 0.05 + 1.5 * rnd() ** 1.8 : between(7.7, 10.6), size = rnd();
    blip(pan(bubbles, between(-0.8, 0.8)), at, 240 + 900 * size * size, between(1.25, 1.8), between(0.02, 0.06) * (rush ? 1 : 0.3), between(0.018, 0.045));
  }
  noise(filter(gain(water, [[SINK, 0], [6.6, 0.07], [TIMES.END, 0.05]]), "lowpass", 260), brown, SINK, TIMES.END);
  const drone = filter(gain(water, [[SINK, 0], [7.1, 0.1], [TIMES.END, 0.085]]), "lowpass", 520);
  [[55, 0.4], [82.6, 0.3], [110, 0.3], [110.5, 0.3], [165.2, 0.2], [220.7, 0.12]].forEach(([pitch, level], i) => {
    const part = gain(drone, level);
    tone(gain(part.gain, level * 0.35), "sine", SINK, TIMES.END, 0.17 + 0.06 * i); // each part swells and sinks on its own
    tone(part, "triangle", SINK, TIMES.END, pitch);
  });

  // The whale: one long call that climbs, breaks upward and sinks away into the sea's echo.
  const song = (points) => points.map(([t, v]) => [WHALE + t, v]);
  const voice = gain(pan(water, -0.2), song([[0, 0], [0.22, 0.022], [0.6, 0.047], [1.1, 0.05], [1.35, 0.049], [1.7, 0.032], [2.15, 0]]));
  voice.connect(gain(sea, 1.5));
  const chest = filter(filter(voice, "lowpass", song([[0, 420], [0.8, 850], [1.3, 1200], [2.1, 480]]), 1.4), "peaking", 520, 1.6);
  chest.gain.value = 8;
  const pitch = song([[0, 158], [0.3, 196], [0.75, 322], [1.05, 316], [1.32, 432], [1.5, 398], [1.85, 246], [2.15, 188]]);
  for (const [type, ratio, level] of [["sawtooth", 1, 0.36], ["triangle", 1.004, 0.8], ["sine", 0.5, 0.3]]) {
    const string = tone(gain(chest, level), type, WHALE, WHALE + 2.2, pitch.map(([t, v]) => [t, v * ratio]));
    tone(gain(string.detune, song([[0, 0], [0.8, 16], [1.4, 34], [2.1, 12]])), "sine", WHALE, WHALE + 2.2, 5.1); // a slow, living quiver
  }

  // The title: glassy grains gather as the lines form the letters, then a low, warm note as it settles.
  const glass = gain(water, 1), notes = [880, 1318.5, 1760, 1975.5, 2637, 3520, 3951];
  glass.connect(sea);
  for (let i = 0; i < 44; i++) {
    const k = rnd() ** 0.7, at = TIMES.TITLE + 0.05 + (TIMES.READY - TIMES.TITLE - 0.1) * k;
    tone(hit(pan(glass, between(-0.8, 0.8)), at, between(0.003, 0.011) * (0.4 + k), 0.05, between(0.12, 0.3)), "sine", at, at + 2, notes[Math.floor(rnd() * notes.length)] * between(0.998, 1.002));
  }
  noise(filter(gain(glass, [[TIMES.TITLE, 0], [TIMES.READY - 0.15, 0.012], [TIMES.READY + 0.7, 0]]), "bandpass", [[TIMES.TITLE, 2600], [TIMES.READY, 6500]], 0.9), white, TIMES.TITLE, TIMES.READY + 0.7);
  for (const [note, peak] of [[55, 0.06], [110, 0.1], [165, 0.055], [220, 0.065], [330, 0.032], [440, 0.016]]) {
    const low = hit(water, TIMES.READY - 0.05, peak, 0.14, 0.95);
    low.connect(gain(sea, 0.3));
    tone(low, "sine", TIMES.READY - 0.05, TIMES.END, note);
  }
  return ctx.startRendering();
}

// ---------- The player ----------
export function createPlayer(ctx) {
  const player = { ready: false, follow, hush };
  let tracks = null, playing = null; // playing: { level, sources, at, from } = the film's second `from` sounded at `at`
  Promise.all([mixAbove(), mixBelow()]).then(([above, below]) => { tracks = [[above, 0], [below, DEEP]]; })
    .catch((err) => console.warn("Intro sound unavailable:", err)).finally(() => { player.ready = true; });

  function hush(seconds) { // fades out, then stops
    if (!playing) return;
    const { level, sources } = playing, now = ctx.currentTime;
    level.gain.cancelScheduledValues(now);
    level.gain.setValueAtTime(level.gain.value, now);
    level.gain.linearRampToValueAtTime(0, now + seconds);
    for (const source of sources) source.stop(now + seconds);
    playing = null;
  }

  // Called every frame with the film's time. Starts the sound there, and moves it if the two drift apart.
  function follow(t) {
    if (!tracks || ctx.state !== "running" || t <= 0) return;
    const now = ctx.currentTime, want = t + Math.min(0.3, ctx.outputLatency || 0); // Bluetooth plays late, so start a little ahead
    if (playing && (Math.abs(playing.from + now - playing.at - want) < 0.08 || now - playing.at < 0.3)) return;
    const level = ctx.createGain(), fade = playing ? 0.05 : 0.2, sources = [];
    hush(0.05);
    level.connect(ctx.destination);
    level.gain.setValueAtTime(0, now);
    level.gain.linearRampToValueAtTime(1, now + fade);
    for (const [buffer, begins] of tracks) {
      if (want >= begins + buffer.duration) continue;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(level);
      source.start(now + Math.max(0, begins - want), Math.max(0, want - begins));
      sources.push(source);
    }
    playing = { level, sources, at: now, from: want };
  }
  return player;
}
