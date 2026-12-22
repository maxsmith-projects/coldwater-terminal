// The opening intro: about 4 seconds of Canvas 2D, played each time the site is
// opened. Streams of water become the S&P 500 line, the line becomes candles, and
// the candles break apart into the site's name. The dashboard loads underneath.
//
// - index.html decides whether it plays (not on a refresh or back/forward), and
//   sets "intro-on" on <html>.
// - Every position is worked out from the clock `t` (in seconds), never from the
//   frame before, so it looks the same at 60Hz and 120Hz.
// - Any click, tap or key skips it. Any error removes it.

import { loadMarket, getMarket } from "./data.js";
import { displaySymbol, formatPct, directionOf } from "./format.js";

// When each beat starts, in seconds.
const LINE = 0.8, CANDLES = 1.6, DEPTH = 2.0, FREEZE = 2.6, ENTER = 3.4, END = 4.0;

const BG = "#0B0E14", TEXT = "#E6E9EF", MUTED = "#8A93A6", GRID = "#1F2633"; // the site's colors
const UP = [34, 197, 94], DOWN = [239, 68, 68], DEEP = [79, 140, 255];
const ICE = [92, 214, 255], FROST = [214, 245, 255];                         // intro only
const MONO = `ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace`;

const rgba = ([r, g, b], a = 1) => `rgba(${r},${g},${b},${a})`;
const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
const lerp = (a, b, k) => a + (b - a) * k;
const ramp = (t, from, to) => Math.min(1, Math.max(0, (t - from) / (to - from))); // 0 → 1 between two times
const easeOut = (k) => 1 - (1 - k) ** 3;
const easeInOut = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2);
const easeBack = (k) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2; // overshoots a little, then settles

// Repeatable random numbers, so the intro looks the same every time.
let seed = 7;
function random() {
  seed = (seed + 0x6d2b79f5) | 0;
  let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
  return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
}
const between = (a, b) => a + random() * (b - a);

const root = document.documentElement;
if (root.classList.contains("intro-on")) {
  try {
    play();
  } catch (err) {
    console.error("Intro skipped:", err);
    document.querySelector(".intro")?.remove();
    root.classList.remove("intro-on");
  }
}

function play() {
  loadMarket().catch(() => {}); // start the download now; main.js shows any error
  let config = null;
  fetch("config/sections.json").then((r) => r.json()).then((c) => { config = readConfig(c); }).catch(() => {});

  const overlay = document.createElement("div");
  overlay.className = "intro";
  overlay.setAttribute("aria-hidden", "true");
  const canvas = overlay.appendChild(document.createElement("canvas"));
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

  const chartW = Math.min(W - (small ? 40 : 128), 1180);
  const box = {
    left: (W - chartW) / 2, right: (W + chartW) / 2, width: chartW,
    plotWidth: chartW - (small ? 40 : 0), // phones keep space on the right for the price labels
    top: H * (small ? 0.24 : 0.19), bottom: H * (small ? 0.5 : 0.54),
    depthTop: H * (small ? 0.6 : 0.65), depthBottom: H * (small ? 0.78 : 0.86),
  };
  const name = nameLayout(W, H, small);

  const streams = makeStreams(small ? 200 : medium ? 320 : 480, W, H, small);
  const labels = makeLabels(small ? 9 : medium ? 14 : 18, W, H);
  const dots = sampleName(name, small ? 650 : medium ? 1000 : 1500);
  const glow = [2, 4, 8, 16].map((shrink) => {
    const c = document.createElement("canvas");
    c.width = Math.ceil(W / shrink);
    c.height = Math.ceil(H / shrink);
    return c.getContext("2d");
  });

  // ---------- The loop ----------
  let t = 0, last = null, frameId = 0, startedAt = 0, skipped = false;
  let chart = null, chartAt = 0;
  let glowLevel = 1, quality = 2; // 2 = everything, 1 = no glow, 0 = no glow and half the particles
  const frameTimes = [];
  const events = new AbortController();

  function frame(now) {
    frameId = requestAnimationFrame(frame);
    if (last === null) { last = now; startedAt = now; }
    const ms = now - last;
    last = now;
    t += Math.min(ms, 50) / 1000; // after a hiccup, carry on smoothly instead of jumping
    if (t >= END || now - startedAt > 7000) return remove();
    try {
      watchSpeed(ms);
      draw();
    } catch (err) {
      console.error("Intro skipped:", err);
      return remove();
    }
    root.classList.remove("intro-on"); // the first frame is up, so the plain cover can go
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
  }

  function remove() {
    cancelAnimationFrame(frameId);
    events.abort();
    overlay.remove();
    root.classList.remove("intro-on");
  }

  function skip() {
    if (skipped) return;
    skipped = true;
    overlay.classList.add("is-skipped");
    setTimeout(remove, 220);
  }

  const listen = { signal: events.signal };
  overlay.addEventListener("pointerdown", skip, listen);
  window.addEventListener("keydown", skip, { ...listen, capture: true });
  window.addEventListener("resize", () => { if (window.innerWidth !== W) skip(); }, listen); // e.g. phone rotated
  frameId = requestAnimationFrame(frame);

  // ---------- Drawing ----------
  function draw() {
    // Use the real S&P 500 as soon as it's here. At 0.8s, stop waiting.
    if (!chart) {
      const sp = getMarket()?.tickers["^GSPC"];
      const real = sp?.history?.length > 60;
      if (real || t >= LINE) {
        chart = makeChart(real ? sp : null, small ? 26 : 50, box);
        chartAt = t;
        aimDots(dots, chart, box);
      }
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, W, H);

    if (t < CANDLES + 0.3) drawStreams();
    if (t < LINE + 0.35) drawLabels();
    if (chart && t >= LINE) {
      if (t < FREEZE + 0.4) { drawScale(); drawLine(); drawCandles(); }
      if (t >= DEPTH && t < FREEZE + 0.6) drawDepth();
    }
    if (t >= FREEZE) { drawDots(); drawName(); drawReadouts(); }
    if (glowLevel > 0) drawGlow();

    ctx.globalCompositeOperation = "destination-over"; // the background goes in last, behind everything
    ctx.globalAlpha = 1;
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, W, H);
    if (t >= ENTER) drawEnter();
  }

  // 1. Water: each stream follows its current's curve, with a tail that fades out behind it.
  function drawStreams() {
    const SEGMENTS = 20;
    const aim = chart ? easeInOut(ramp(t, chartAt, chartAt + 0.2)) : 0;
    const step = quality === 0 ? 2 : 1;
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = ramp(t, 0, 0.25);
    ctx.lineCap = "butt"; // round ends would overlap and show as beads
    const paths = [];
    for (let i = 0; i < streams.length; i += step) {
      const s = streams[i];
      const endsAt = LINE + 0.76 * s.along + s.late;
      const u = (t - s.start) / (endsAt - s.start);
      const tail = s.tail / (endsAt - s.start);
      if (u <= 0 || u - tail >= 1) continue;
      const targetX = box.left + box.plotWidth * s.along;
      const targetY = lerp((box.top + box.bottom) / 2, chart ? chart.yAt(s.along) : 0, aim);
      const points = [];
      for (let j = 0; j <= SEGMENTS; j++) {
        points.push(streamPoint(s, Math.min(1, Math.max(0, u - (tail * j) / SEGMENTS)), targetX, targetY, t));
      }
      paths.push({ s, points });
    }
    for (const deep of [true, false]) {
      for (let j = 0; j < SEGMENTS; j++) {
        ctx.beginPath();
        for (const { s, points } of paths) {
          if (s.deep !== deep) continue;
          ctx.moveTo(points[j][0], points[j][1]);
          ctx.lineTo(points[j + 1][0], points[j + 1][1]);
        }
        const strength = (1 - j / SEGMENTS) ** 1.4; // bright and slightly wider at the front
        ctx.lineWidth = (deep ? 0.6 : 0.8) + 0.6 * strength;
        ctx.strokeStyle = rgba(deep ? DEEP : mix(ICE, FROST, strength * 0.6), (deep ? 0.5 : 0.7) * strength);
        ctx.stroke();
      }
    }
  }

  function drawLabels() {
    ctx.globalCompositeOperation = "source-over";
    ctx.font = `500 ${small ? 10 : 11}px ${MONO}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (const l of labels) {
      const text = l.word ?? config?.labels[l.pick % config.labels.length];
      if (!text) continue;
      ctx.globalAlpha = 0.85 * ramp(t, l.start, l.start + 0.18) * (1 - ramp(t, LINE - 0.05, LINE + 0.3));
      ctx.fillStyle = l.word ? rgba(ICE) : MUTED;
      ctx.fillText(text, l.x + l.drift * t, l.y);
    }
  }

  // The chart's own labels and price levels (only for real data).
  function drawScale() {
    if (!chart.real) return;
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = ramp(t, LINE, LINE + 0.4) * (1 - ramp(t, FREEZE, FREEZE + 0.15));
    ctx.font = `500 ${small ? 10 : 11}px ${MONO}`;
    ctx.strokeStyle = GRID;
    ctx.lineWidth = 1 / dpr;
    ctx.fillStyle = MUTED;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const plotRight = box.left + box.plotWidth;
    for (const level of chart.levels) {
      const y = crisp(chart.y(level)) + 0.5 / dpr;
      ctx.beginPath();
      ctx.moveTo(box.left, y);
      ctx.lineTo(plotRight, y);
      ctx.stroke();
      ctx.fillText(level.toLocaleString("en-US"), plotRight + (small ? 8 : 12), y);
    }
    ctx.fillStyle = TEXT;
    ctx.fillText("S&P 500", box.left, box.top - 28);
    ctx.fillStyle = MUTED;
    ctx.fillText(small ? "6M weekly" : "1Y weekly", box.left + (small ? 52 : 60), box.top - 28);
  }

  // 2. Line: drawn up to `head`; from 1.6s it gives way to candles, left to right.
  function drawLine() {
    const { points, candles } = chart;
    const head = ramp(t, LINE, CANDLES) * (points.length - 1);
    const firstWhole = candles.findIndex((c) => t < c.lockAt);
    if (firstWhole === -1) return;
    const from = firstWhole * 5;
    if (head <= from) return;

    const whole = Math.floor(head);
    const path = new Path2D();
    path.moveTo(points[from][0], points[from][1]);
    for (let i = from + 1; i <= whole; i++) path.lineTo(points[i][0], points[i][1]);
    let tip = points[whole];
    if (whole < points.length - 1) {
      const k = head - whole;
      tip = [lerp(points[whole][0], points[whole + 1][0], k), lerp(points[whole][1], points[whole + 1][1], k)];
      path.lineTo(tip[0], tip[1]);
    }

    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 1;
    const area = new Path2D(path);
    area.lineTo(tip[0], box.bottom + 20);
    area.lineTo(points[from][0], box.bottom + 20);
    const fill = ctx.createLinearGradient(0, box.top, 0, box.bottom + 20);
    fill.addColorStop(0, rgba(ICE, 0.08));
    fill.addColorStop(1, rgba(ICE, 0));
    ctx.fillStyle = fill;
    ctx.fill(area);

    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const [width, color] of [[6, rgba(DEEP, 0.12)], [3, rgba(ICE, 0.25)], [1.3, rgba(mix(ICE, FROST, 0.6), 0.95)]]) {
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke(path);
    }
    if (t < CANDLES + 0.1) { // the bright tip where the streams pour in
      const r = small ? 22 : 34;
      ctx.globalAlpha = 1 - ramp(t, CANDLES - 0.05, CANDLES + 0.1);
      const light = ctx.createRadialGradient(tip[0], tip[1], 0, tip[0], tip[1], r);
      light.addColorStop(0, rgba(FROST, 0.95));
      light.addColorStop(0.07, rgba(ICE, 0.45));
      light.addColorStop(0.3, rgba(ICE, 0.12));
      light.addColorStop(1, rgba(ICE, 0));
      ctx.fillStyle = light;
      ctx.fillRect(tip[0] - r, tip[1] - r, r * 2, r * 2);
    }
  }

  // 3. Candles: each week's piece of the line grows a body, then wicks, and flashes as it locks.
  function drawCandles() {
    ctx.globalCompositeOperation = "source-over";
    const fade = 1 - ramp(t, FREEZE, FREEZE + 0.22);
    for (const c of chart.candles) {
      const u = ramp(t, c.lockAt, c.lockAt + 0.22);
      if (u === 0) continue;
      const body = easeBack(ramp(u, 0, 0.65)), wick = easeOut(ramp(u, 0.35, 1));
      const top = lerp(c.middle, c.bodyTop, body), bottom = lerp(c.middle, c.bodyBottom, body);
      const width = Math.max(1, Math.round(lerp(1, c.width, body) * dpr)) / dpr;
      const x = crisp(c.x - width / 2);
      const color = c.up ? UP : DOWN;
      const wickW = Math.max(1, Math.round(1.25 * dpr)) / dpr;
      ctx.globalAlpha = fade;
      ctx.fillStyle = rgba(color, 0.75);
      ctx.fillRect(x + (width - wickW) / 2, lerp(top, c.high, wick), wickW, lerp(bottom, c.low, wick) - lerp(top, c.high, wick));
      ctx.fillStyle = rgba(color);
      ctx.fillRect(x, top, width, Math.max(1.5, bottom - top));
      if (u < 1) {
        ctx.fillStyle = rgba(FROST, (1 - u) ** 1.5);
        ctx.fillRect(x - 1, top - 1, width + 2, Math.max(1.5, bottom - top) + 2);
      }
    }
  }

  // 4. Depth: steps fill outward from the center, green to the left and red to the right.
  function drawDepth() {
    const open = easeOut(ramp(t, DEPTH, FREEZE + 0.2));
    const fade = 1 - ramp(t, FREEZE + 0.14, FREEZE + 0.36);
    const center = W / 2, half = box.width / 2;
    ctx.globalAlpha = fade;
    for (const [steps, sign, color] of [[chart.bids, -1, UP], [chart.asks, 1, DOWN]]) {
      const edge = new Path2D();
      const gap = 3, stepW = (half - gap) / steps.length;
      const reach = open * steps.length;
      let x = center + sign * gap;
      edge.moveTo(x, box.depthBottom);
      for (let i = 0; i < steps.length && i < reach; i++) {
        const rise = easeOut(Math.min(1, reach - i));
        const y = crisp(lerp(box.depthBottom, box.depthTop, steps[i] * rise));
        edge.lineTo(x, y);
        x = center + sign * (gap + stepW * Math.min(i + 1, reach));
        edge.lineTo(x, y);
      }
      const area = new Path2D(edge);
      area.lineTo(x, box.depthBottom);
      const fill = ctx.createLinearGradient(0, box.depthTop, 0, box.depthBottom);
      fill.addColorStop(0, rgba(color, 0.18));
      fill.addColorStop(1, rgba(color, 0.03));
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = fill;
      ctx.fill(area);
      ctx.globalCompositeOperation = "lighter";
      ctx.lineJoin = "miter";
      for (const [width, alpha] of [[5, 0.14], [1.5, 0.95]]) {
        ctx.lineWidth = width;
        ctx.strokeStyle = rgba(color, alpha);
        ctx.stroke(edge);
      }
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = fade * ramp(t, DEPTH + 0.1, DEPTH + 0.4);
    ctx.font = `500 ${small ? 10 : 11}px ${MONO}`;
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = MUTED;
    for (const [text, align, x] of [["BID", "left", box.left], ["DEPTH", "center", center], ["ASK", "right", box.right]]) {
      ctx.textAlign = align;
      ctx.fillText(text, x, box.depthBottom + 20);
    }
  }

  // 5. Freeze: green and red pieces of the chart turn icy as they snap into the letters.
  function drawDots() {
    const fade = 1 - ramp(t, 3.06, 3.2);
    if (fade === 0) return;
    const SHADES = 6;
    const dotsBy = new Map(), trailsBy = new Map();
    for (let i = 0; i < dots.length; i += quality === 0 ? 2 : 1) {
      const d = dots[i];
      const u = ramp(t, d.start, d.start + d.time);
      if (u === 0) continue;
      const [x, y] = dotPoint(d, u);
      const shade = Math.floor(ramp(u, 0.25, 0.8) * (SHADES - 1));
      const key = `${d.up ? "u" : "d"}${shade}`;
      if (!dotsBy.has(key)) { dotsBy.set(key, new Path2D()); trailsBy.set(key, new Path2D()); }
      dotsBy.get(key).rect(x - d.size / 2, y - d.size / 2, d.size, d.size);
      if (u < 1) {
        const [px, py] = dotPoint(d, Math.max(0, u - 0.09));
        trailsBy.get(key).moveTo(px, py);
        trailsBy.get(key).lineTo(x, y);
      }
    }
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = fade;
    ctx.lineWidth = 1;
    for (const [key, path] of dotsBy) {
      const color = mix(key[0] === "u" ? UP : DOWN, mix(ICE, FROST, 0.35), Number(key.slice(1)) / (SHADES - 1));
      ctx.fillStyle = rgba(color, 0.95);
      ctx.fill(path);
      ctx.strokeStyle = rgba(color, 0.35);
      ctx.stroke(trailsBy.get(key));
    }
  }

  function drawName() {
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = ramp(t, 2.98, 3.14);
    ctx.fillStyle = rgba(FROST);
    paintName(ctx, name);
    // A block cursor after the last letter, blinking.
    if (t >= 3 && (t - 3) % 0.44 < 0.26) {
      const end = name.lines.at(-1);
      ctx.globalAlpha = 1;
      ctx.fillStyle = rgba(ICE);
      ctx.fillRect(crisp(end.x + end.text.length * name.advance), crisp(end.y - name.size * 0.72), crisp(name.size * 0.46), crisp(name.size * 0.74));
    }
  }

  // Small readouts at the four corners of the name. A number that hasn't loaded is left out.
  function drawReadouts() {
    const count = easeOut(ramp(t, 2.86, 3.3));
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = ramp(t, 2.86, 3.05);
    ctx.font = `500 ${small ? 11 : 13}px ${MONO}`;
    ctx.textBaseline = "alphabetic";
    const { left, readoutRight: right, above, below } = name;
    ctx.textAlign = "left";
    ctx.fillStyle = MUTED;
    ctx.fillText(new Date().toLocaleTimeString("en-US", { hour12: false }), left, above);
    if (config) {
      ctx.fillText(`${Math.round(config.tickers * count)} TICKERS`, left, below);
      ctx.textAlign = "right";
      ctx.fillText(`${Math.round(config.sectors * count)} SECTORS`, right, below);
    }
    const pct = getMarket()?.tickers["^GSPC"]?.changePct;
    if (pct != null) {
      const text = formatPct(pct * count);
      ctx.textAlign = "right";
      ctx.fillText("S&P 500", right - ctx.measureText(`${text} `).width, above);
      const dir = directionOf(pct);
      ctx.fillStyle = dir === "up" ? rgba(UP) : dir === "down" ? rgba(DOWN) : MUTED;
      ctx.fillText(text, right, above);
    }
  }

  // Glow: shrink the picture, which blurs it, and put the blur behind the picture.
  // Behind, not on top, so the site's green and red keep their exact color.
  function drawGlow() {
    let source = canvas;
    for (const g of glow) {
      g.globalCompositeOperation = "copy";
      g.drawImage(source, 0, 0, g.canvas.width, g.canvas.height);
      source = g.canvas;
    }
    const flash = 1 + 0.8 * ramp(t, 2.95, 3.12) * (1 - ramp(t, 3.12, 3.45)); // the letters locking in
    ctx.globalCompositeOperation = "destination-over";
    glow.forEach((g, i) => {
      ctx.globalAlpha = Math.min(1, glowLevel * flash * [0.4, 0.4, 0.45, 0.5][i]);
      ctx.drawImage(g.canvas, 0, 0, W, H);
    });
  }

  // 6. Enter: a scan line sweeps down and wipes the intro away behind it.
  function drawEnter() {
    const k = ramp(t, ENTER, END);
    const y = k * k * (3 - 2 * k) * (H + 20); // eases in and out
    const soft = 90;
    ctx.globalCompositeOperation = "destination-out";
    ctx.globalAlpha = 1;
    const wipe = ctx.createLinearGradient(0, y - soft, 0, y);
    wipe.addColorStop(0, "rgba(0,0,0,1)");
    wipe.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = wipe;
    ctx.fillRect(0, 0, W, y);
    ctx.globalCompositeOperation = "source-over";
    const light = ctx.createLinearGradient(0, y - soft, 0, y);
    light.addColorStop(0, rgba(ICE, 0));
    light.addColorStop(1, rgba(ICE, 0.16));
    ctx.fillStyle = light;
    ctx.fillRect(0, y - soft, W, soft);
    ctx.fillStyle = rgba(FROST, 0.95);
    ctx.fillRect(0, crisp(y), W, 1.5);
    if (!skipped) overlay.style.opacity = 1 - ramp(t, 3.7, END) ** 2;
    canvas.style.transform = `scale(${1 + 0.05 * easeInOut(ramp(t, ENTER, END))})`;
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

// The streams run in a few shared currents, which is what makes them read as water.
// Each current: where it enters (as a share of the screen), which way it heads
// first, and which part of the price line it feeds.
function makeStreams(count, W, H, small) {
  const currents = [
    { x: -0.04, y: 0.14, dx: 0.36, dy: 0.02, feeds: [0, 0.6], side: -1 },
    { x: -0.04, y: 0.84, dx: 0.4, dy: -0.06, feeds: [0, 0.65], side: -1 },
    { x: 0.2, y: -0.06, dx: 0.14, dy: 0.34, feeds: [0.1, 0.55], side: -1 },
    { x: 0.4, y: 1.06, dx: 0.02, dy: -0.4, feeds: [0.25, 0.75], side: -1 },
    { x: 0.6, y: -0.06, dx: 0.06, dy: 0.32, feeds: [0.45, 0.9], side: -1 },
    { x: 1.04, y: 0.82, dx: -0.24, dy: -0.04, feeds: [0.6, 1], side: 1 },
    { x: 1.04, y: 0.24, dx: -0.2, dy: 0.08, feeds: [0.7, 1], side: 1 },
  ];
  return Array.from({ length: count }, (_, i) => {
    const c = currents[i % currents.length];
    const lane = random() + random() - 1; // -1 to 1, mostly near the middle
    const fromSide = c.x < 0 || c.x > 1;
    return {
      c, lane, fromSide,
      x0: c.x * W, y0: c.y * H,
      x1: (c.x + c.dx) * W, y1: (c.y + c.dy) * H,
      reach: c.side * W * between(0.03, 0.09), // it meets the price line from this side
      spread: (fromSide ? H : W) * 0.24,
      wave: Math.min(W, H) * 0.08, phase: (i % currents.length) * 1.7 + lane * 0.9,
      along: lerp(c.feeds[0], c.feeds[1], random()),
      start: between(-0.75, 0.2), late: between(-0.02, 0.05), tail: between(0.4, 0.85),
      deep: random() < 0.45,
    };
  });
}

// Where a stream is at progress u (0 = edge of the screen, 1 = on the price line).
function streamPoint(s, u, targetX, targetY, t) {
  const p = u * (0.78 + 0.22 * u * u); // speeds up as it nears the line
  const q = 1 - p;
  const a = q * q * q, b = 3 * q * q * p, c = 3 * q * p * p, d = p * p * p;
  // It levels out before it arrives, so it merges along the line instead of hitting it head-on.
  const x = a * s.x0 + b * s.x1 + c * (lerp(targetX, s.x1, 0.45) + s.reach) + d * targetX;
  const y = a * s.y0 + b * s.y1 + c * lerp(targetY, s.y1, 0.15) + d * targetY;
  const sway = s.lane * s.spread * q + Math.sin(p * 7 - t * 3 + s.phase) * s.wave * q;
  return s.fromSide ? [x, y + sway] : [x + sway, y];
}

// Drifting labels, one per cell of a loose grid so they never collide.
function makeLabels(count, W, H) {
  const words = ["BID", "ASK", "DEPTH", "LIQ"];
  const columns = W < 640 ? 3 : 6, rows = Math.ceil(count / columns);
  return Array.from({ length: count }, (_, i) => {
    const column = i % columns, row = Math.floor(i / columns);
    return {
      word: i % 4 === 2 ? words[Math.floor(i / 4) % words.length] : null,
      pick: i - Math.floor((i + 1) / 4),
      x: ((column + between(0.15, 0.6)) / columns) * W,
      y: ((row + between(0.2, 0.8)) / rows) * H * 0.84 + H * 0.08,
      drift: between(18, 46) * (column < columns / 2 ? 1 : -1),
      start: between(0.02, 0.35),
    };
  });
}

// Turns the S&P 500's daily closes into the line, the weekly candles and the
// depth steps. Without data it uses a fixed sample shape.
function makeChart(ticker, weeks, box) {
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
      up: close >= open, x: box.left + (k + 0.5) * slot, width: Math.max(3, slot * 0.62),
      bodyTop: y(Math.max(open, close)), bodyBottom: y(Math.min(open, close)), middle: y((open + close) / 2),
      high: y(Math.max(...week)), low: y(Math.min(...week)),
      lockAt: CANDLES + 0.58 * (k / count),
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

// One line on wide screens, two on phones. Letters are placed one by one at a
// fixed spacing, so the particles and the final text line up exactly.
function nameLayout(W, H, small) {
  const texts = small ? ["COLDWATER", "TERMINAL"] : ["COLDWATER TERMINAL"];
  const longest = texts[0].length;
  const width = Math.min(W - (small ? 56 : 128), 1000);
  const advance = width / (longest + 0.6); // leaves room for the cursor
  const size = advance / 0.72;
  const lineHeight = size * 1.2;
  const left = (W - width) / 2;
  const firstY = H * 0.47 + size * 0.36 - ((texts.length - 1) * lineHeight) / 2;
  const lines = texts.map((text, i) => ({ text, x: left, y: firstY + i * lineHeight }));
  return {
    W, H, size, advance, lines, left, right: left + width,
    readoutRight: small ? left + longest * advance - (advance - size * 0.6) : left + width, // under the last letter
    above: firstY - size * 0.72 - (small ? 24 : 36), below: lines.at(-1).y + (small ? 36 : 52),
  };
}

function paintName(ctx, name) {
  ctx.font = `500 ${name.size}px ${MONO}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  for (const line of name.lines) {
    [...line.text].forEach((letter, i) => ctx.fillText(letter, line.x + i * name.advance, line.y));
  }
}

// Draws the name on a hidden canvas and returns up to `count` points inside the letters.
function sampleName(name, count) {
  const c = document.createElement("canvas");
  c.width = name.W;
  c.height = name.H;
  const hidden = c.getContext("2d", { willReadFrequently: true });
  paintName(hidden, name);
  const top = Math.floor(name.above), height = Math.ceil(name.below) - top;
  const { data } = hidden.getImageData(0, top, name.W, height);
  const inside = (x, y) => data[(Math.floor(y) * name.W + Math.floor(x)) * 4 + 3] > 128;
  let area = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 128) area++;
  const step = Math.max(1.5, Math.sqrt(area / count));
  const dots = [];
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < name.W; x += step) {
      if (inside(x, y)) dots.push({ x, y: y + top, size: Math.max(1.2, step * 0.55) });
    }
  }
  return dots;
}

// Gives every letter point a starting place on the chart. Both lists run left to
// right, so the pieces flow inward together instead of criss-crossing.
function aimDots(dots, chart, box) {
  const starts = dots.map((_, i) => {
    if (i % 5 < 3) {
      const c = chart.candles[Math.floor(random() * chart.candles.length)];
      return { x: c.x + between(-0.5, 0.5) * c.width, y: between(c.bodyTop, c.bodyBottom), up: c.up, start: FREEZE + between(0, 0.12) };
    }
    const up = random() < 0.5, steps = up ? chart.bids : chart.asks;
    const k = Math.floor(random() * steps.length);
    return {
      x: (box.left + box.right) / 2 + (up ? -1 : 1) * ((k + random()) / steps.length) * (box.width / 2),
      y: lerp(box.depthBottom, box.depthTop, steps[k] * between(0.7, 1)), up, start: FREEZE + between(0.06, 0.16),
    };
  });
  starts.sort((a, b) => a.x - b.x);
  dots.sort((a, b) => a.x - b.x);
  dots.forEach((d, i) => {
    const s = starts[i];
    Object.assign(d, { fromX: s.x, fromY: s.y, up: s.up, start: s.start, time: between(0.28, 0.36), bend: between(-40, 40) });
  });
}

function dotPoint(d, u) {
  const k = easeInOut(u);
  return [lerp(d.fromX, d.x, k) + Math.sin(k * Math.PI) * d.bend, lerp(d.fromY, d.y, k)];
}
