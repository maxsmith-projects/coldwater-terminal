// The opening intro, played each time the page is opened or refreshed. On devices that can handle
// it, that's the 12-second 3D film in js/intro3d/. Everywhere else it's the version in
// this file: about 6.5 seconds of Canvas 2D. Fine streams of water settle into the S&P 500 line, the line becomes
// candles, and the candles dissolve into the site's name, which then cross-fades
// into the dashboard. The dashboard loads underneath the whole time.
//
// - index.html decides whether it plays (not on back/forward), and
//   sets "intro-on" on <html>. It also marks devices worth trying in 3D.
// - start() below picks 3D or 2D before the first frame; it never switches midway.
//   Both share play(): the clock, skipping, the name, the facts row and the cross-fade.
// - Every position is worked out from the clock `t` (in seconds), never from the
//   frame before, so it looks the same at 60Hz and 120Hz.
// - Any click, tap or key skips it, except on the Sound button. Any error removes it.
// - The 3D film has sound (js/intro3d/sound.js), off until the visitor turns it on.

import { loadMarket, getMarket } from "./data.js";
import { displaySymbol, formatPct, directionOf } from "./format.js";

// When each beat starts, in seconds. The name is sharp from READY until EXIT.
const LINE = 1.1, CANDLES = 2.1, DEPTH = 2.5, TITLE = 3.5, READY = 4.3, EXIT = 5.85, END = 6.6;
const TIMES_2D = { TITLE, READY, EXIT, END }; // the 3D intro has its own
const CANDLE_WAVE = 0.95; // how long the change from line to candles takes to cross the chart

const BG = "#0B0E14", TEXT = "#E6E9EF", MUTED = "#8A93A6", GRID = "#1F2633"; // the site's colors
export const UP = [34, 197, 94], DOWN = [239, 68, 68];
const ICE = [132, 200, 222], DEEP = [84, 122, 178], FROST = [232, 242, 247];  // intro only: muted, icy
const SYSTEM_FONT = `system-ui, -apple-system, "Segoe UI", sans-serif`;

export const rgba = ([r, g, b], a = 1) => `rgba(${r},${g},${b},${a})`;
const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
export const lerp = (a, b, k) => a + (b - a) * k;
export const ramp = (t, from, to) => Math.min(1, Math.max(0, (t - from) / (to - from))); // 0 → 1 between two times

// Easing: nothing moves at a constant speed.
export const smooth = (k) => k * k * (3 - 2 * k);                  // gentle start and end
export const easeOut = (k) => 1 - (1 - k) ** 3;                    // cubic: fast, then settles
export const expoOut = (k) => (k >= 1 ? 1 : 1 - 2 ** (-10 * k));   // faster, with a longer settle
export const glide = (k) => easeOut(smooth(k));                    // gentle start, long soft landing
// The reverse of glide: at what point in time (0 to 1) has it covered this much?
function whenGlide(amount) {
  let low = 0, high = 1;
  for (let i = 0; i < 20; i++) {
    const middle = (low + high) / 2;
    if (glide(middle) < amount) low = middle; else high = middle;
  }
  return high;
}

// Repeatable random numbers, so the intro looks the same every time.
let seed = 7;
export function random() {
  seed = (seed + 0x6d2b79f5) | 0;
  let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
  return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
}
export const between = (a, b) => a + random() * (b - a);

const root = document.documentElement;
if (root.classList.contains("intro-on")) start();

// "Replay intro" in the footer. It plays right here, without a refresh, because browsers
// only allow sound that starts from a click, and a refresh would forget the click.
document.getElementById("replay-intro")?.addEventListener("click", () => {
  if (root.classList.contains("intro-on") || document.querySelector(".intro")) return;
  window.scrollTo({ top: 0, behavior: "instant" });
  window.coverPage();
  if (root.classList.contains("intro-on")) start(performance.now());
});

async function start(since = 0) { // since: when the wait began. 0 is when the page opened.
  seed = 7;
  // The Skip button is there from the start, even while the 3D files are still arriving.
  const button = document.createElement("button");
  button.type = "button";
  button.className = "intro-skip";
  button.textContent = "Skip ›";
  button.setAttribute("aria-label", "Skip intro");
  button.addEventListener("click", () => root.classList.remove("intro-on"));
  document.body.append(button);
  let sound = null;
  try {
    if (!root.dataset.intro3d) return play(null, button);
    sound = makeSound(); // before any waiting, or a click on "Replay intro" would no longer count
    loadMarket().catch(() => {}); // don't let the 3D wait delay the data
    const stage = await load3D(since);
    if (!stage) sound.close(); // the 2D intro is silent
    // Skipped, or the safety net in index.html already showed the dashboard.
    if (!root.classList.contains("intro-on")) { button.remove(); sound.close(); return stage?.dispose(); }
    play(stage, button, stage && sound);
  } catch (err) {
    console.error("Intro skipped:", err);
    sound?.close();
    document.querySelector(".intro")?.remove();
    button.remove();
    root.classList.remove("intro-on");
  }
}

// Gives the 3D version 0.8 seconds to download. Returns null (so 2D plays) if it is
// late, fails, or the speed test inside createStage() says this device is too slow.
async function load3D(since) {
  const forced = root.dataset.intro3d === "forced";
  const limit = forced ? 2500 : Math.min(800, 2500 - (performance.now() - since));
  const waiting = new AbortController();
  const skip = () => root.classList.remove("intro-on");
  for (const type of ["pointerdown", "keydown"]) window.addEventListener(type, skip, { signal: waiting.signal });
  try {
    const late = new Promise((resolve) => setTimeout(resolve, limit));
    const module = await Promise.race([import("./intro3d/stage.js"), late]);
    return (await module?.createStage({ W: root.clientWidth, H: window.innerHeight, forced })) ?? null;
  } catch (err) {
    console.warn("3D intro unavailable, playing the 2D one:", err);
    return null;
  } finally {
    waiting.abort();
  }
}

// The Sound button and what it switches. With sound off nothing is created or downloaded.
// The choice is remembered. If the browser blocks sound until a tap, the button shows "off".
function makeSound() {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "intro-sound";
  button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path class="speaker" d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path class="waves" d="M15.5 9.2a4 4 0 0 1 0 5.6M18 6.7a7.5 7.5 0 0 1 0 10.6"/><path class="muted" d="m16 9.5 5 5m0-5-5 5"/></svg>Sound`;
  let ctx = null, player = null, loading = null, on = false;
  const show = (value) => { on = value; button.setAttribute("aria-pressed", value); };
  const remember = (value) => { try { localStorage.setItem("intro-sound", value); } catch {} }; // private windows may refuse

  function open() {
    const mine = ctx ??= new AudioContext();
    mine.onstatechange = () => { if (mine === ctx && mine.state === "running") show(true); };
    mine.resume().catch(() => {});
  }
  // Runs with the film, not before, so making the soundtrack can't slow down the 3D speed test.
  const allowed = () => ctx?.state === "running";
  async function load() {
    const mine = loading = ctx;
    try {
      const { createPlayer } = await import("./intro3d/sound.js");
      if (mine === ctx) player = createPlayer(mine);
    } catch (err) { console.warn("Intro sound unavailable:", err); }
  }
  function close(fade = 0) { // fades out over `fade` ms, then hands the sound system back
    const old = ctx;
    player?.hush(fade / 1000);
    ctx = player = null;
    show(false);
    if (old) setTimeout(() => old.close(), fade);
  }

  show(false);
  button.addEventListener("pointerdown", (e) => e.stopPropagation()); // a tap here must not skip the film
  button.addEventListener("click", () => {
    remember(on ? "off" : "on");
    if (on) return close(150);
    open();
    show(true);
  });
  let wanted = null;
  try { wanted = localStorage.getItem("intro-sound"); } catch {}
  if (wanted === "on") open();
  return {
    button, close,
    follow(t) {
      if (allowed() && loading !== ctx) load();
      player?.follow(t);
    },
    preparing: () => allowed() && !player?.ready,
    pause: (paused) => (paused ? ctx?.suspend() : ctx?.resume())?.catch(() => {}),
  };
}

function play(stage, button, sound = null) {
  const { TITLE, READY, EXIT, END, FOCUS = TITLE + 0.3 } = stage?.times ?? TIMES_2D; // FOCUS: when the name starts to appear
  loadMarket().catch(() => {}); // start the download now; main.js shows any error
  let config = null;
  fetch("config/sections.json").then((r) => r.json()).then((c) => { config = readConfig(c); }).catch(() => {});

  // All text waits for the site's font. If Inter isn't ready shortly before the
  // name forms, draw() settles on the system font for good, so it never swaps.
  let font = null;
  document.fonts?.load("500 64px Inter", "COLDWATER TERMINAL")
    .then((faces) => { if (faces.length) font ??= `Inter, ${SYSTEM_FONT}`; }).catch(() => {});

  const overlay = document.createElement("div");
  overlay.className = "intro";
  const canvas = overlay.appendChild(document.createElement("canvas"));
  if (stage) overlay.prepend(stage.canvas); // the 3D picture; the canvas above it holds the name and facts
  for (const c of overlay.children) c.setAttribute("aria-hidden", "true");
  button.addEventListener("click", () => skip());
  if (sound) overlay.append(sound.button);
  overlay.append(button);
  document.body.append(overlay);

  // ---------- Size and layout ----------
  const W = overlay.clientWidth, H = overlay.clientHeight;
  const small = W < 640, medium = !small && W < 1024;
  // Up to 2x sharpness on high-DPI screens, less on very large ones to stay fast.
  const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(8.5e6 / (W * H)));
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext("2d");
  const crisp = (v) => Math.round(v * dpr) / dpr; // snap to a whole screen pixel
  const hair = 1 / dpr;                           // the thinnest line the screen can show

  const chartW = Math.min(W - (small ? 40 : 128), 1120);
  const box = {
    left: (W - chartW) / 2, right: (W + chartW) / 2, width: chartW,
    plotWidth: chartW - (small ? 40 : 0), // phones keep space on the right for the price labels
    top: H * (small ? 0.25 : 0.2), bottom: H * (small ? 0.5 : 0.55),
    depthTop: H * (small ? 0.62 : 0.69), depthBottom: H * (small ? 0.76 : 0.84),
  };

  const streams = makeStreams(small ? 72 : medium ? 120 : 174, W, H, box);
  const labels = makeLabels(small ? 6 : medium ? 9 : 12, W, H);
  // Highlights are drawn again here, small, and blurred to make the glow.
  const light = [4, 8, 16].map((shrink) => {
    const c = document.createElement("canvas");
    c.width = Math.ceil(W / shrink);
    c.height = Math.ceil(H / shrink);
    return c.getContext("2d");
  });

  // ---------- The loop ----------
  let t = 0, last = null, frameId = 0, startedAt = 0, skipped = false;
  let chart = null, chartAt = 0, title = null, pieces = null, readouts = null;
  let glowLevel = 1, quality = 2; // 2 = everything, 1 = no glow or live blur, 0 = also half the particles
  const frameTimes = [];
  const events = new AbortController();
  // For testing: ?intro=3d&at=4.2 holds the 3D intro still at 4.2 seconds.
  const freeze = stage ? new URLSearchParams(location.search).get("at") : null;
  let still = 0;

  function frame(now) {
    frameId = requestAnimationFrame(frame);
    if (last === null) { last = now; startedAt = now; }
    const ms = now - last;
    last = now;
    const wait = t === 0 && now - startedAt < 1500 && sound?.preparing(); // the soundtrack, or the thunder would be missed
    t += (Math.min(ms, 50) / 1000) * (freeze === null && !wait ? stage?.pace(t) ?? 1 : 0); // after a hiccup, carry on smoothly instead of jumping
    if (freeze !== null) t = Number(freeze);
    else if (t >= END || now - startedAt > (END + 4) * 1000) return remove();
    if (freeze === null) sound?.follow(t);
    if (stage?.failed) skip();
    if (stage && freeze === null && t > 0 && tooSlow(ms)) {
      cancelAnimationFrame(frameId); // hold the last picture, so the fade itself is smooth
      return leave(700);
    }
    try {
      watchSpeed(ms);
      draw();
    } catch (err) {
      console.error("Intro skipped:", err);
      return remove();
    }
    root.classList.remove("intro-on"); // the first frame is up, so the plain cover can go
  }

  // Safety net for the 3D intro: true if the typical frame of the last second was slower than
  // 42 ms (under 24 a second). One long hiccup can't trigger it, and neither can the steady
  // 30 a second of an iPhone in Low Power Mode.
  const lastSecond = [];
  let covered = 0;
  function tooSlow(ms) {
    lastSecond.push(ms);
    covered += Math.min(ms, 250);
    while (covered - Math.min(lastSecond[0], 250) >= 1000) covered -= Math.min(lastSecond.shift(), 250);
    return covered >= 1000 && [...lastSecond].sort((a, b) => a - b)[lastSecond.length >> 1] > 42;
  }

  // If the typical recent frame is slow, drop the glow, then half the particles.
  function watchSpeed(ms) {
    frameTimes.push(ms);
    if (frameTimes.length >= 16) {
      const typical = [...frameTimes].sort((a, b) => a - b)[8];
      if (typical > 21 && quality > 0) quality--;
      frameTimes.length = 0;
    }
    if (quality < 2) glowLevel = Math.max(0, glowLevel - ms / 200);
    if (freeze === null) stage?.setQuality(quality);
  }

  function remove() {
    cancelAnimationFrame(frameId);
    events.abort();
    sound?.close();
    stage?.dispose();
    overlay.remove();
    root.classList.remove("intro-on");
  }

  function skip() { leave(240); }

  function leave(fade) { // fades to the dashboard, in ms
    if (skipped) return;
    skipped = true;
    sound?.close(fade);
    overlay.style.transition = `opacity ${fade}ms var(--ease)`;
    overlay.classList.add("is-skipped");
    setTimeout(remove, fade + 20);
  }

  const listen = { signal: events.signal };
  overlay.addEventListener("pointerdown", skip, listen);
  window.addEventListener("keydown", (e) => {
    // Moving to a button, pressing the Sound button and changing the volume don't skip.
    if (/^(Tab|Shift|AudioVolume.*)$/.test(e.key) || (sound?.button === e.target && /^(Enter| )$/.test(e.key))) return;
    skip();
  }, { ...listen, capture: true });
  document.addEventListener("visibilitychange", () => sound?.pause(document.hidden), listen); // the film stops in a hidden tab, so the sound does too
  window.addEventListener("resize", () => { if (window.innerWidth !== W) skip(); }, listen); // e.g. phone rotated
  window.addEventListener("pagehide", remove, listen); // or the back button could bring back a half-played intro
  frameId = requestAnimationFrame(frame);

  // ---------- Drawing ----------
  function draw() {
    if (stage) return draw3D();
    // Use the real S&P 500 as soon as it's here. When the line has to start, stop waiting.
    if (!chart) {
      const sp = getMarket()?.tickers["^GSPC"];
      const real = sp?.history?.length > 60;
      if (real || t >= LINE) {
        chart = makeChart(real ? sp : null, small ? 26 : 50, box);
        chartAt = t;
      }
    }
    if (!font && t >= TITLE - 0.3) font = SYSTEM_FONT;
    if (font && !title) title = makeTitle(W, H, dpr, small, font);
    if (title && chart && !pieces) pieces = makePieces(title, chart, box, small ? 300 : medium ? 480 : 720);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, W, H);
    light[0].setTransform(0.25, 0, 0, 0.25, 0, 0);
    light[0].clearRect(0, 0, W, H);

    if (t < CANDLES + 0.1) drawStreams();
    if (font && t < LINE + 0.5) drawLabels();
    if (chart && t >= LINE && t < TITLE + 0.5) {
      drawScale();
      if (t < CANDLES + 0.7) drawLine();
      if (t >= CANDLES) drawCandles();
      if (t >= DEPTH) drawDepth();
      if (glowLevel > 0) drawGlow();
    }
    if (t >= TITLE) { drawPieces(); drawTitle(); drawReadouts(); }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = "destination-over"; // the background goes in last, behind everything
    ctx.globalAlpha = 1;
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, W, H);
    if (t >= EXIT) crossFade();
  }

  // The 3D version: the stage draws the picture, and the name and facts go on top.
  function draw3D() {
    const busy = stage.setData(getMarket(), freeze === null ? t : 0);
    if (!font && t >= TITLE - 0.3) font = SYSTEM_FONT;
    if (font && !title && !busy) {
      title = makeTitle(W, H, dpr, small, font, stage.titleMiddle);
      stage.setTitle(title, dpr);
    }
    stage.render(t);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, W, H);
    if (t >= TITLE && title) { drawTitle(); drawReadouts(); }
    if (t >= EXIT) crossFade();
    if (freeze !== null && stage.ready && getMarket() && config && title && ++still === 5) root.dataset.frozen = "1";
  }

  // 1. Water: hairlines that follow their current's curve and taper at both ends.
  function drawStreams() {
    const SEGMENTS = 30;
    const aim = chart ? smooth(ramp(t, chartAt, chartAt + 0.5)) : 0;
    const paths = [[], [], []]; // one list per style below
    for (let i = 0; i < streams.length; i += quality === 0 ? 2 : 1) {
      const s = streams[i];
      const front = travel(ramp(t, s.start, s.end)), back = travel(ramp(t, s.start + s.lag, s.end + s.lag));
      if (front === 0 || back === 1) continue;
      const targetX = box.left + box.plotWidth * s.along;
      const targetY = lerp((box.top + box.bottom) / 2, chart ? chart.yAt(s.along) : 0, aim);
      const points = [];
      for (let j = 0; j <= SEGMENTS; j++) {
        points.push(streamPoint(s, lerp(front, back, j / SEGMENTS), targetX, targetY, t));
      }
      paths[s.style].push(points);
    }
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = smooth(ramp(t, 0, 0.55)) * (1 - smooth(ramp(t, CANDLES - 0.5, CANDLES + 0.1)));
    ctx.lineCap = "butt"; // round ends would overlap and show as beads
    ctx.lineWidth = hair * (dpr > 1 ? 1.3 : 1);
    [[mix(ICE, FROST, 0.6), 1], [ICE, 0.72], [DEEP, 0.85]].forEach(([color, alpha], style) => {
      for (let j = 0; j < SEGMENTS; j++) {
        ctx.beginPath();
        for (const points of paths[style]) {
          ctx.moveTo(points[j][0], points[j][1]);
          ctx.lineTo(points[j + 1][0], points[j + 1][1]);
        }
        ctx.strokeStyle = rgba(color, alpha * Math.min(1, (j + 1) / 5) * (1 - j / SEGMENTS) ** 1.1);
        ctx.stroke();
      }
    });
  }

  function annotate(alpha, align = "left", baseline = "middle") {
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = alpha;
    ctx.font = `400 ${small ? 10 : 11}px ${font}`;
    ctx.textAlign = align;
    ctx.textBaseline = baseline;
    ctx.fillStyle = MUTED;
  }

  function drawLabels() {
    for (const l of labels) {
      const text = l.word ?? config?.labels[l.pick % config.labels.length];
      if (!text) continue;
      annotate(0.5 * smooth(ramp(t, l.start, l.start + 0.5)) * (1 - smooth(ramp(t, LINE - 0.1, LINE + 0.45))));
      ctx.fillText(text, l.x + l.drift * easeOut(ramp(t, 0, LINE + 0.5)), l.y);
    }
  }

  // The chart's own labels and price levels (only for real data).
  function drawScale() {
    if (!chart.real) return;
    const alpha = smooth(ramp(t, LINE, LINE + 0.7)) * (1 - smooth(ramp(t, TITLE, TITLE + 0.3)));
    const plotRight = box.left + box.plotWidth;
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = alpha * 0.7;
    ctx.strokeStyle = GRID;
    ctx.lineWidth = hair;
    ctx.beginPath();
    for (const level of chart.levels) {
      const y = crisp(chart.y(level)) + hair / 2;
      ctx.moveTo(box.left, y);
      ctx.lineTo(plotRight, y);
    }
    ctx.stroke();
    if (!font) return;
    annotate(alpha * 0.6);
    for (const level of chart.levels) ctx.fillText(level.toLocaleString("en-US"), plotRight + (small ? 8 : 12), chart.y(level));
    ctx.fillText(small ? "6 months, weekly" : "1 year, weekly", box.left + ctx.measureText("S&P 500").width + 10, box.top - 30);
    ctx.globalAlpha = alpha * 0.9;
    ctx.fillStyle = TEXT;
    ctx.fillText("S&P 500", box.left, box.top - 30);
  }

  // 2. Line: one fine stroke, brightest at its tip. Its left end fades as the candles take over.
  function drawLine() {
    const { points } = chart;
    const head = glide(ramp(t, LINE, CANDLES + 0.1)) * (points.length - 1);
    const whole = Math.min(points.length - 2, Math.floor(head));
    const tip = [lerp(points[whole][0], points[whole + 1][0], head - whole), lerp(points[whole][1], points[whole + 1][1], head - whole)];
    const soft = box.plotWidth * 0.08;
    const fadeX = lerp(box.left - soft, tip[0], glide(ramp(t, CANDLES, CANDLES + CANDLE_WAVE)));

    const path = new Path2D(), recent = new Path2D();
    const recentFrom = Math.max(0, whole - Math.round(points.length * 0.12));
    path.moveTo(points[0][0], points[0][1]);
    recent.moveTo(points[recentFrom][0], points[recentFrom][1]);
    for (let i = 1; i <= whole; i++) {
      path.lineTo(points[i][0], points[i][1]);
      if (i > recentFrom) recent.lineTo(points[i][0], points[i][1]);
    }
    path.lineTo(tip[0], tip[1]);
    recent.lineTo(tip[0], tip[1]);

    const span = Math.max(1, tip[0] - fadeX);
    const stroke = ctx.createLinearGradient(fadeX, 0, fadeX + span, 0);
    stroke.addColorStop(0, rgba(ICE, 0));
    stroke.addColorStop(Math.min(1, soft / span), rgba(mix(ICE, FROST, 0.25), 0.95));
    stroke.addColorStop(1, rgba(FROST));
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1 - smooth(ramp(t, CANDLES + 0.5, CANDLES + 0.7)); // so no scrap is left at the end
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = stroke;
    ctx.stroke(path);

    const bright = 1 - smooth(ramp(t, CANDLES - 0.3, CANDLES + 0.3));
    const near = light[0].createLinearGradient(points[recentFrom][0], 0, tip[0] + 1, 0);
    near.addColorStop(0, rgba(ICE, 0));
    near.addColorStop(1, rgba(ICE, 0.6 * bright * smooth(ramp(t, LINE, LINE + 0.4))));
    light[0].lineWidth = 5;
    light[0].strokeStyle = near;
    light[0].stroke(recent);
  }

  // 3. Candles: each week's piece of the line opens into a slim candle and takes on its color.
  function drawCandles() {
    ctx.globalCompositeOperation = "source-over";
    const gone = smooth(ramp(t, TITLE, TITLE + 0.4));
    for (const c of chart.candles) {
      const u = ramp(t, c.lockAt, c.lockAt + 0.65);
      if (u === 0) continue;
      const open = expoOut(u), wick = expoOut(ramp(u, 0.15, 1));
      const width = crisp(c.width), left = crisp(c.x - width / 2), middleX = left + width / 2;
      const top = lerp(c.middle, crisp(c.bodyTop), open), bottom = lerp(c.middle, crisp(c.bodyBottom), open);
      const w = lerp(hair, width, open), height = Math.max(2 * hair, bottom - top);
      const color = mix(ICE, c.up ? UP : DOWN, smooth(ramp(u, 0.1, 0.7)));
      ctx.globalAlpha = smooth(ramp(u, 0, 0.3)) * (1 - gone);
      ctx.fillStyle = rgba(color);
      const wickX = crisp(middleX - hair / 2), high = lerp(top, c.high, wick), low = lerp(bottom, c.low, wick);
      ctx.fillRect(wickX, high, hair, top - high);
      ctx.fillRect(wickX, top + height, hair, Math.max(0, low - top - height));
      ctx.fillRect(middleX - w / 2, top, w, height);
      if (u < 1) { // only a candle that is still forming glows
        light[0].fillStyle = rgba(color, 0.28 * smooth(ramp(u, 0, 0.2)) * (1 - smooth(u)));
        light[0].fillRect(middleX - w / 2 - 1, top - 1, w + 2, height + 2);
      }
    }
  }

  // 4. Depth: fine steps open outward from the center, green to the left and red to the right.
  function drawDepth() {
    const open = glide(ramp(t, DEPTH, DEPTH + 0.95)), swell = 16; // how many outer steps are still rising
    const fade = 1 - smooth(ramp(t, TITLE + 0.05, TITLE + 0.45));
    const center = W / 2, gap = 4;
    ctx.globalCompositeOperation = "source-over";
    for (const [steps, sign, color] of [[chart.bids, -1, UP], [chart.asks, 1, DOWN]]) {
      const stepW = (box.width / 2 - gap) / steps.length;
      const reach = open * (steps.length + swell);
      const edge = new Path2D();
      let x = center + sign * gap;
      edge.moveTo(x, box.depthBottom);
      for (let i = 0; i < steps.length && i < reach; i++) {
        const y = lerp(box.depthBottom, crisp(lerp(box.depthBottom, box.depthTop, steps[i])), smooth(Math.min(1, (reach - i) / swell)));
        edge.lineTo(x, y);
        x = center + sign * (gap + stepW * (i + 1));
        edge.lineTo(x, y);
      }
      const area = new Path2D(edge);
      area.lineTo(x, box.depthBottom);
      const fill = ctx.createLinearGradient(0, box.depthTop, 0, box.depthBottom);
      fill.addColorStop(0, rgba(color, 0.12));
      fill.addColorStop(1, rgba(color, 0));
      ctx.globalAlpha = fade;
      ctx.fillStyle = fill;
      ctx.fill(area);
      ctx.lineJoin = "miter";
      ctx.lineCap = "butt";
      ctx.lineWidth = 2 * hair;
      ctx.strokeStyle = rgba(color, 0.7);
      ctx.stroke(edge);
    }
    if (!font) return;
    for (const [text, align, x] of [["Bid", "left", box.left], ["Depth", "center", center], ["Ask", "right", box.right]]) {
      annotate(0.6 * fade * smooth(ramp(t, DEPTH + 0.2, DEPTH + 0.8)), align, "alphabetic");
      ctx.fillText(text, x, box.depthBottom + 22);
    }
  }

  // Glow: only the highlights, blurred by shrinking them, and placed behind the picture.
  // Behind, not on top, so the site's green and red keep their exact color.
  function drawGlow() {
    for (let i = 1; i < light.length; i++) {
      light[i].globalCompositeOperation = "copy";
      light[i].drawImage(light[i - 1].canvas, 0, 0, light[i].canvas.width, light[i].canvas.height);
    }
    ctx.globalCompositeOperation = "destination-over";
    light.forEach((l, i) => {
      ctx.globalAlpha = glowLevel * [0.25, 0.4, 0.5][i];
      ctx.drawImage(l.canvas, 0, 0, l.canvas.width * [4, 8, 16][i], l.canvas.height * [4, 8, 16][i]);
    });
  }

  // 5. Title: fine pieces of the chart drift into the letters and fade as they land...
  function drawPieces() {
    if (t > READY) return;
    const STEPS = 14, TAIL = 6;
    const groups = new Map(); // pieces at the same point of their flight share a color
    for (let i = 0; i < pieces.length; i += quality === 0 ? 2 : 1) {
      const d = pieces[i];
      let u = ramp(t, d.start, d.start + d.time);
      if (u === 0 || u === 1) continue;
      const key = Math.floor(u * STEPS) * 2 + (d.up ? 1 : 0);
      if (!groups.has(key)) groups.set(key, Array.from({ length: TAIL }, () => new Path2D()));
      let [x, y] = piecePoint(d, u);
      for (const path of groups.get(key)) { // a curved tail that thins out, like the streams
        path.moveTo(x, y);
        [x, y] = piecePoint(d, Math.max(0, u -= 0.034));
        path.lineTo(x, y);
      }
    }
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 1;
    ctx.lineCap = "butt";
    ctx.lineWidth = hair * (dpr > 1 ? 1.3 : 1);
    for (const [key, tail] of groups) {
      const u = (Math.floor(key / 2) + 0.5) / STEPS;
      const color = mix(key % 2 ? UP : DOWN, ICE, 0.5 + 0.5 * smooth(ramp(u, 0, 0.35)));
      const alpha = 0.7 * smooth(ramp(u, 0, 0.2)) * (1 - smooth(ramp(u, 0.5, 0.95)));
      tail.forEach((path, j) => {
        ctx.strokeStyle = rgba(color, alpha * (1 - j / TAIL) ** 1.2);
        ctx.stroke(path);
      });
    }
  }

  // ...while the name comes into focus: from a soft blur to sharp, settling slightly in size.
  function drawTitle() {
    const arrive = ramp(t, FOCUS, READY), leave = smooth(ramp(t, EXIT, EXIT + 0.32));
    if (arrive === 0) return;
    const focus = easeOut(arrive);
    const blur = arrive < 1 ? (title.levels.length - 1) * (1 - focus) : 4 * leave;
    paintTitle(blur, smooth(ramp(arrive, 0, 0.6)) * (1 - leave), 1 + 0.035 * (1 - focus), "lighter");
    if (glowLevel > 0) paintTitle(title.levels.length - 1, 0.16 * glowLevel * focus * (1 - leave), 1, "destination-over");
  }

  // Draws the name at any blur, by blending the two nearest ready-made versions.
  function paintTitle(blur, alpha, scale, operation) {
    const sharper = Math.min(title.levels.length - 1, Math.floor(blur)), k = blur - sharper;
    ctx.setTransform(1, 0, 0, 1, 0, 0); // whole screen pixels, so the finished name is crisp
    ctx.globalCompositeOperation = operation;
    const w = title.width * scale, h = title.height * scale;
    const x = title.x - (w - title.width) / 2, y = title.y - (h - title.height) / 2;
    for (const [level, share] of [[sharper, 1 - k], [sharper + 1, k]]) {
      if (share < 0.004 || !title.levels[level]) continue;
      ctx.globalAlpha = alpha * share;
      ctx.drawImage(title.levels[level], x, y, w, h);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // One quiet row of facts under the name (two rows on phones). What hasn't loaded is left out.
  function drawReadouts() {
    const from = READY - 0.4;
    if (t < from) return;
    const count = expoOut(ramp(t, from, from + 0.9));
    const clock = () => new Date().toLocaleTimeString("en-US", { hour12: false });
    ctx.font = `400 ${small ? 11 : 12}px ${font}`;
    if (!readouts) { // laid out once from the final values, so nothing shifts while they count up
      const pct = getMarket()?.tickers["^GSPC"]?.changePct;
      const items = [
        pct != null && { label: "S&P 500 ", value: (k) => formatPct(pct * k), color: { up: rgba(UP), down: rgba(DOWN) }[directionOf(pct)] },
        config && { label: "", value: (k) => `${Math.round(config.tickers * k)} tickers` },
        config && { label: "", value: (k) => `${Math.round(config.sectors * k)} sectors` },
        { label: "", value: clock },
      ].filter(Boolean);
      const perRow = small ? 2 : items.length, gap = small ? 24 : 36;
      items.forEach((item) => {
        item.labelWidth = ctx.measureText(item.label).width;
        item.width = item.labelWidth + ctx.measureText(item.value(1)).width;
      });
      for (let i = 0; i < items.length; i += perRow) {
        const row = items.slice(i, i + perRow);
        let x = (W - row.reduce((sum, item) => sum + item.width + gap, -gap)) / 2;
        for (const item of row) {
          item.x = x;
          item.y = title.below + (i / perRow) * 22;
          x += item.width + gap;
        }
      }
      readouts = items;
    }
    ctx.globalCompositeOperation = "source-over";
    const color = stage ? "#B9C6D3" : MUTED; // a little brighter over the 3D picture
    ctx.globalAlpha = (stage ? 1 : 0.75) * smooth(ramp(t, from, from + 0.6)) * (1 - smooth(ramp(t, EXIT, EXIT + 0.3)));
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    const rise = 6 * (1 - expoOut(ramp(t, from, from + 0.9)));
    for (const item of readouts) {
      ctx.fillStyle = color;
      ctx.fillText(item.label, item.x, item.y + rise);
      ctx.fillStyle = item.color ?? color;
      ctx.fillText(item.value(count), item.x + item.labelWidth, item.y + rise);
    }
  }

  // 6. Enter: the name softens and clears first, so it never overlaps the dashboard's text.
  // Then the dark dissolves, drifting slightly larger, as the dashboard comes into focus.
  // The live blur is only for wide screens that are keeping up; it's too slow for phones.
  function crossFade() {
    const k = smooth(ramp(t, EXIT + 0.2, END));
    for (const b of overlay.querySelectorAll("button")) b.style.opacity = 1 - smooth(ramp(t, EXIT, EXIT + 0.4));
    for (const layer of overlay.querySelectorAll("canvas")) {
      layer.style.opacity = 1 - k;
      layer.style.transform = `scale(${1 + 0.04 * smooth(ramp(t, EXIT, END))})`;
    }
    if (!small && !medium) {
      const blur = quality === 2 ? `blur(${(10 * (1 - k)).toFixed(2)}px)` : "none";
      overlay.style.webkitBackdropFilter = blur;
      overlay.style.backdropFilter = blur;
    }
  }
}

// ---------- Setup: what each beat draws ----------

// Label text and the two counts from config/sections.json: the first ticker of
// every section, except rates, where the 10-year Treasury is the one people know.
function readConfig({ sections }) {
  const NAMES = { "^GSPC": "S&P 500", "^TNX": "10Y" };
  const symbols = sections.map((s) => (s.tickers.find((x) => x.symbol === "^TNX") ?? s.tickers[0]).symbol);
  return {
    labels: symbols.map((s) => NAMES[s] ?? displaySymbol(s)),
    tickers: new Set(sections.flatMap((s) => s.tickers.map((x) => x.symbol))).size,
    sectors: sections.length,
  };
}

// The streams run in six currents, which is what makes them read as water. Each
// current: where it enters (as a share of the screen), which way it heads first,
// and which part of the price line it feeds. Its streams lie side by side in even
// lanes, and `order` keeps their endings in the same order, so they rarely cross.
function makeStreams(count, W, H, box) {
  const currents = [
    { x: -0.04, y: 0.12, dx: 0.34, dy: 0.04, feeds: [0, 0.5], order: -1, delay: 0 },
    { x: -0.04, y: 0.88, dx: 0.38, dy: -0.06, feeds: [0, 0.6], order: 1, delay: 0.1 },
    { x: 0.5, y: -0.06, dx: -0.04, dy: 0.34, feeds: [0.2, 0.75], order: 1, delay: 0.15 },
    { x: 0.6, y: 1.06, dx: -0.06, dy: -0.38, feeds: [0.35, 0.9], order: 1, delay: 0.05 },
    { x: 1.04, y: 0.14, dx: -0.26, dy: 0.04, feeds: [0.6, 1], order: 1, delay: 0.1 },
    { x: 1.04, y: 0.86, dx: -0.28, dy: -0.06, feeds: [0.65, 1], order: -1, delay: 0 },
  ];
  const lanes = Math.ceil(count / currents.length);
  return Array.from({ length: count }, (_, i) => {
    const c = currents[i % currents.length], n = Math.floor(i / currents.length);
    const lane = ((n + 0.5) / lanes) * 2 - 1 + between(-0.4, 0.4) / lanes; // -1 to 1, evenly spread
    const along = lerp(c.feeds[0], c.feeds[1], (1 + lane * c.order) / 2);
    const fromSide = c.x < 0 || c.x > 1;
    // Never head past the landing point, or the stream would have to double back.
    const limit = lerp(c.x * W, box.left + box.plotWidth * along, 0.7);
    const x1 = (c.x + c.dx) * W;
    return {
      lane, fromSide, along, level: fromSide ? 0.45 : 0.2,
      x0: c.x * W, y0: c.y * H,
      x1: c.x < 0 ? Math.min(x1, limit) : c.x > 1 ? Math.max(x1, limit) : x1, y1: (c.y + c.dy) * H,
      spread: (fromSide ? H * 0.3 : W * 0.26),
      wave: Math.min(W, H) * 0.06, phase: (i % currents.length) * 1.7 + lane * 1.1,
      start: -0.5 + c.delay + 0.25 * lane * lane + between(0, 0.2),
      end: LINE + whenGlide(along) * (CANDLES + 0.1 - LINE), // lands just as the line gets there
      lag: between(0.85, 1.15),                              // how far the tail trails behind
      style: n % 6 === 0 ? 0 : n % 3 === 1 ? 2 : 1,          // a few bright, the rest quiet
    };
  });
}

// How far along its path a stream is: quick at first, then it eases into the line.
const travel = (k) => 1 - (1 - k) ** 1.7;

// Where a stream is at progress p (0 = edge of the screen, 1 = on the price line).
function streamPoint(s, p, targetX, targetY, t) {
  const q = 1 - p;
  const a = q * q * q, b = 3 * q * q * p, c = 3 * q * p * p, d = p * p * p;
  // It levels out before it arrives, so it merges along the line instead of hitting it head-on.
  const x = a * s.x0 + b * s.x1 + c * lerp(targetX, s.x1, s.level) + d * targetX;
  const y = a * s.y0 + b * s.y1 + c * lerp(targetY, s.y1, 0.15) + d * targetY;
  const sway = s.lane * s.spread * q + Math.sin(p * 5 - t * 1.6 + s.phase) * s.wave * q;
  return s.fromSide ? [x, y + sway] : [x + sway, y];
}

// Drifting labels, one per cell of a loose grid so they never collide.
function makeLabels(count, W, H) {
  const words = ["Bid", "Ask", "Depth", "Liq"];
  const columns = W < 640 ? 2 : 4, rows = Math.ceil(count / columns);
  return Array.from({ length: count }, (_, i) => {
    const column = i % columns, row = Math.floor(i / columns);
    return {
      word: i % 4 === 2 ? words[Math.floor(i / 4) % words.length] : null,
      pick: i - Math.floor((i + 1) / 4),
      x: ((column + between(0.2, 0.65)) / columns) * W,
      y: ((row + between(0.2, 0.8)) / rows) * H * 0.84 + H * 0.08,
      drift: between(14, 30) * (column < columns / 2 ? 1 : -1),
      start: between(0.05, 0.45),
    };
  });
}

// Turns the S&P 500's daily closes into the line, the weekly candles and the
// depth steps. Without data it uses a fixed sample shape.
export function makeChart(ticker, weeks, box) {
  const all = ticker
    ? ticker.history.map(([, close]) => close)
    : Array.from({ length: 251 }, (_, i) => 100 + i * 0.03 + 6 * Math.sin(i * 0.045) + 2.4 * Math.sin(i * 0.21 + 1) + 1.1 * Math.sin(i * 0.73));
  const count = Math.min(weeks, Math.floor((all.length - 1) / 5));
  const closes = all.slice(-(count * 5 + 1)); // one extra: the first candle opens at the close before it
  const min = Math.min(...closes), max = Math.max(...closes);
  const y = (v) => lerp(box.bottom, box.top, (v - min) / (max - min));
  const points = closes.map((v, i) => [box.left + (i / (closes.length - 1)) * box.plotWidth, y(v)]);

  // A week opens at the previous week's last close; its high and low are real closes too.
  const slot = box.plotWidth / count;
  const candles = Array.from({ length: count }, (_, k) => {
    const week = closes.slice(k * 5, k * 5 + 6);
    const open = week[0], close = week.at(-1);
    return {
      up: close >= open, x: box.left + (k + 0.5) * slot, width: Math.min(9, Math.max(3, slot * 0.42)),
      bodyTop: y(Math.max(open, close)), bodyBottom: y(Math.min(open, close)), middle: y((open + close) / 2),
      high: y(Math.max(...week)), low: y(Math.min(...week)),
      lockAt: CANDLES + CANDLE_WAVE * whenGlide(k / count),
    };
  });

  // Depth isn't a real order book (there's no bid/ask data). It stacks the size of
  // real daily moves outward from the center: up days on the left, down days on the
  // right, newest first, a few days to a step.
  const moves = closes.slice(1).map((v, i) => v - closes[i]).reverse();
  const stack = (sizes) => {
    const steps = [];
    const perStep = Math.max(1, Math.round(sizes.length / 24));
    let sum = 0;
    sizes.forEach((v, i) => {
      sum += v;
      if (i % perStep === perStep - 1 || i === sizes.length - 1) steps.push(sum);
    });
    return steps;
  };
  const bids = stack(moves.filter((m) => m > 0)), asks = stack(moves.filter((m) => m < 0).map((m) => -m));
  const tallest = Math.max(bids.at(-1) ?? 1, asks.at(-1) ?? 1);

  const gap = max - min > 900 ? 500 : 250; // points between price levels
  const levels = [];
  for (let v = Math.ceil(min / gap) * gap; v <= max; v += gap) levels.push(v);
  return {
    real: !!ticker, points, candles, levels, y,
    bids: bids.map((v) => v / tallest), asks: asks.map((v) => v / tallest),
    yAt: (along) => points[Math.round(along * (points.length - 1))][1],
  };
}

// The name, in the site's font with wide letter spacing: one line on wide screens,
// two on phones. It's drawn once, sharp, plus five ready-made versions that are each
// blurrier than the last. Blending those looks like a lens focusing, and costs far
// less than blurring live on every frame.
export function makeTitle(W, H, dpr, small, font, middle = 0.47) { // middle: how far down the page
  const texts = small ? ["COLDWATER", "TERMINAL"] : ["COLDWATER TERMINAL"];
  const SPACING = 0.2; // between letters, as a share of the font size
  const probe = document.createElement("canvas").getContext("2d");
  probe.font = `500 100px ${font}`;
  const lines = texts.map((text) => {
    let at = 0;
    const letters = [...text].map((letter) => {
      const start = at;
      at += probe.measureText(letter).width / 100 + SPACING;
      return { letter, at: start };
    });
    return { letters, width: at - SPACING };
  });
  const size = Math.min(W - (small ? 64 : 144), 960) / Math.max(...lines.map((l) => l.width));
  const lineHeight = size * 1.45, capHeight = size * 0.73;
  const block = capHeight + (lines.length - 1) * lineHeight;
  const firstY = H * middle - block / 2 + capHeight;

  const pad = small ? 40 : 72; // room for the blur to spread
  const x = Math.round((small ? 32 - pad : (W - Math.max(...lines.map((l) => l.width)) * size) / 2 - pad) * dpr);
  const y = Math.round((firstY - capHeight - pad) * dpr);
  const width = Math.round(W * dpr) - 2 * x, height = Math.round((block + 2 * pad) * dpr);
  const paint = (context, scale) => {
    context.setTransform(scale, 0, 0, scale, (-x / dpr) * scale, (-y / dpr) * scale);
    context.font = `500 ${size}px ${font}`;
    context.textBaseline = "alphabetic";
    context.fillStyle = rgba(FROST);
    lines.forEach((line, i) => {
      const left = (W - line.width * size) / 2;
      for (const { letter, at } of line.letters) context.fillText(letter, left + at * size, firstY + i * lineHeight);
    });
  };

  const blank = (w, h, options) => {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.ceil(w));
    c.height = Math.max(1, Math.ceil(h));
    return c.getContext("2d", options);
  };
  const sharp = blank(width, height);
  paint(sharp, dpr);
  const levels = [sharp.canvas];
  for (let level = 1; level <= 5; level++) { // halve it `level` times, then double it back up
    const sizes = Array.from({ length: level + 1 }, (_, i) => [width / 2 ** i, height / 2 ** i]);
    let image = sharp.canvas;
    for (const [w, h] of [...sizes.slice(1), ...sizes.slice(0, -1).reverse()]) {
      const next = blank(w, h);
      next.imageSmoothingQuality = "high";
      next.drawImage(image, 0, 0, next.canvas.width, next.canvas.height);
      image = next.canvas;
    }
    levels.push(image);
  }

  // Every pixel inside the letters, for the pieces to aim at.
  const w1 = Math.ceil(width / dpr), h1 = Math.ceil(height / dpr);
  const plain = blank(w1, h1, { willReadFrequently: true });
  paint(plain, 1);
  const { data } = plain.getImageData(0, 0, w1, h1);
  const inside = [];
  for (let i = 0; i < w1 * h1; i++) if (data[i * 4 + 3] > 128) inside.push([(i % w1) + x / dpr, Math.floor(i / w1) + y / dpr]);

  const baseline = firstY + (lines.length - 1) * lineHeight;
  return { levels, x, y, width, height, inside, plain: { pixels: data, w: w1, h: h1 }, baseline, left: x / dpr + pad, right: W - x / dpr - pad, below: baseline + (small ? 44 : 56) };
}

// The fine pieces that carry the chart into the name. Starts and landings both run
// left to right, and neighbors curve the same way, so they flow together.
function makePieces(title, chart, box, count) {
  const byX = (a, b) => a.x - b.x;
  const ends = Array.from({ length: count }, () => {
    const [x, y] = title.inside[Math.floor(random() * title.inside.length)];
    return { x, y };
  }).sort(byX);
  const starts = Array.from({ length: count }, (_, i) => {
    if (i % 5 < 3) {
      const c = chart.candles[Math.floor(random() * chart.candles.length)];
      return { x: c.x + between(-0.5, 0.5) * c.width, y: between(c.bodyTop, c.bodyBottom), up: c.up };
    }
    const up = random() < 0.5, steps = up ? chart.bids : chart.asks;
    const k = Math.floor(random() * steps.length);
    return {
      x: (box.left + box.right) / 2 + (up ? -1 : 1) * ((k + random()) / steps.length) * (box.width / 2),
      y: lerp(box.depthBottom, box.depthTop, steps[k]), up,
    };
  }).sort(byX);
  return ends.map((end, i) => ({
    x: end.x, y: end.y, fromX: starts[i].x, fromY: starts[i].y, up: starts[i].up,
    start: TITLE + 0.12 * Math.abs((2 * i) / count - 1) + between(0, 0.1), // from the center outward
    time: between(0.52, 0.62), bend: (starts[i].y < end.y ? 1 : -1) * box.width * between(0.03, 0.06),
  }));
}

function piecePoint(d, u) {
  const k = glide(u);
  return [lerp(d.fromX, d.x, k) + Math.sin(k * Math.PI) * d.bend, lerp(d.fromY, d.y, k)];
}
