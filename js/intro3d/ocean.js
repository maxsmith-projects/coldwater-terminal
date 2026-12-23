// Scene 4: the deep. y = 0 is the surface and the seafloor is at y = -52. The camera looks
// north (toward negative z) and sinks the whole time. In front of it: the data whale, small
// charts and tickers drifting by, jellyfish-like orbs, and on the seafloor the S&P 500's
// weekly candles, growing like coral. The seafloor's two slopes are the depth chart: the
// sizes of the S&P's up days on the left and down days on the right.

import { THREE, COMMON, UP, DOWN, TIMES, labelOf, signOf, screenPass, fluid } from "./shared.js";
import { ramp, smooth, makeChart } from "../intro.js";
import { formatChange, isRate } from "../format.js";
import { recentValues } from "../components.js";
import { createWhale } from "./whale.js";
import { createName } from "./name.js";

const FLOOR = -52, REACH = 62; // how far the candles and slopes stretch to each side

// Shared by everything underwater: the water's color in any direction, how things fade
// into it with distance, and the dancing light pattern (caustics).
const WATER = (small) => /* glsl */ `
  uniform vec3 eye; uniform float time, deep;
  vec3 waterAt(vec3 dir) {
    float up = dir.y * 0.5 + 0.5;
    vec3 c = mix(NAVY * 0.28, TEAL * 0.62, smoothstep(0.1, 0.62, up));
    c = mix(c, vec3(0.022, 0.23, 0.32), smoothstep(0.52, 0.95, up));
    return c * mix(0.84, 0.5, deep);
  }
  vec3 murk(vec3 c, vec3 p) {
    float d = distance(p, eye);
    c *= exp(-d * vec3(0.012, 0.004, 0.003));                         // water takes red light away first
    return mix(c, waterAt(normalize(p - eye)), 1.0 - exp(-pow(d / 74.0, 1.7)));
  }
  float caustics(vec2 p) {
    // Two moving nets of light; where they cross, it is brightest.
    float t = time * 0.5, sum = 1.0;
    for (int i = 0; i < ${small ? 1 : 2}; i++) {
      vec2 q = p * (${small ? "1.6" : "1.0"} + 0.7 * float(i)) + float(i) * 5.3;
      q += 0.55 * vec2(sin(q.y * 1.3 + t), cos(q.x * 1.2 - t * 0.9)) + 0.3 * vec2(sin(q.y * 2.7 - t * 1.3), cos(q.x * 2.9 + t));
      float ridge = 1.0 - abs(2.0 * noise2(q * 1.15 + vec2(t * 0.2, 0.0)) - 1.0);
      sum *= mix(0.3, 1.5, pow(ridge, 5.0));
    }
    return min(sum, 2.0);
  }
`;

// A ticker's last 30 days (the same ones as on the site's cards), and its change over exactly
// those days, written the way the site writes changes. The number and the line come from the same prices, so they always agree.
function thirtyDays(t) {
  const closes = recentValues(t.history), change = closes.at(-1) - closes[0];
  return { closes, pct: (change / closes[0]) * 100, ...formatChange({ ...t, change, changePct: (change / closes[0]) * 100 }) };
}

// The whale's path, coming out of the haze on the left and gliding past.
const swimX = fluid([[5.8, -46], [6.6, -25], [7.4, -5], [8.2, 4], [9.2, 9], [12, 12]]);
const swimY = fluid([[5.8, -23], [6.6, -19.5], [7.4, -17.5], [8.2, -25], [9.2, -38], [12, -44]]);
const swimZ = fluid([[5.8, -66], [6.6, -50], [7.4, -39], [8.2, -41], [9.2, -46], [12, -48]]);

export function createOcean(W, H, dpr, small) {
  const scene = new THREE.Scene(), trash = [];
  const time = { value: 0 }, eye = { value: new THREE.Vector3() }, deep = { value: 0 }, scale = { value: 1 }, unproject = { value: new THREE.Matrix4() };
  const water = { time, eye, deep, scale }, code = COMMON + WATER(small);
  const add = (geometry, vertexShader, fragmentShader, uniforms = {}, options = {}, order = 0, Kind = THREE.Mesh) => {
    const material = new THREE.ShaderMaterial({ vertexShader: COMMON + vertexShader, fragmentShader: code + fragmentShader, uniforms: { ...water, ...uniforms }, ...options });
    const mesh = new Kind(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    trash.push(geometry, material);
    scene.add(mesh);
    return mesh;
  };
  const glowing = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const instanced = (base, count, attributes) => {
    const g = new THREE.InstancedBufferGeometry();
    for (const name of ["position", "normal", "uv"]) if (base.getAttribute(name)) g.setAttribute(name, base.getAttribute(name));
    g.setIndex(base.index);
    for (const [name, values, n] of attributes) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(values), n));
    g.instanceCount = count;
    return g;
  };
  let seed = 3;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, between = (a, b) => a + rnd() * (b - a);

  // ---------- Open water, and rays of light coming down from the surface ----------
  const RAYS = /* glsl */ `
    // Rays run parallel to the light, so on screen they fan out from the point it comes from.
    float rays(vec3 dir) {
      vec3 sun = normalize(vec3(-0.18, 1.0, -0.42)), a = normalize(cross(sun, vec3(0.0, 0.0, 1.0))), b = cross(sun, a);
      float turn = atan(dot(dir, a), dot(dir, b)), near = dot(dir, sun);
      float r = noise2(vec2(turn * 7.0, time * 0.22)) * 0.6 + noise2(vec2(turn * 19.0 + 4.0, time * 0.35)) * 0.4;
      return pow(smoothstep(0.36, 0.84, r), 1.9) * smoothstep(-0.35, 0.75, near);
    }`;
  const LOOK = "uniform mat4 unproject; vec3 look() { vec4 far = unproject * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); return normalize(far.xyz / far.w - eye); }";
  const back = screenPass(WATER(small) + RAYS + LOOK + /* glsl */ `void main() {
      vec3 dir = look(), c = waterAt(dir);
      c += (ICE * 0.24 + TEAL * 0.6) * rays(dir) * mix(1.0, 0.55, deep);
      gl_FragColor = vec4(c, 1.0);
    }`, { ...water, unproject });
  back.renderOrder = -10;
  const front = screenPass(WATER(small) + RAYS + LOOK + /* glsl */ `void main() {
      gl_FragColor = vec4((ICE * 0.05 + TEAL * 0.22) * rays(look()) * mix(1.0, 0.5, deep), 1.0); // a little in front of everything, too
    }`, { ...water, unproject }, { ...glowing });
  front.renderOrder = 20;
  trash.push(back.material, front.material);
  scene.add(back, front);

  // ---------- Seafloor ----------
  const floor = new THREE.PlaneGeometry(300, 190, small ? 90 : 150, small ? 50 : 84).rotateX(-Math.PI / 2).translate(0, 0, -55);
  let slopes = null;
  const lit = { value: new THREE.Vector4(0, -50, 12, 0) };
  const wave = (x, z) => Math.sin(x * 0.07 + 1) * Math.cos(z * 0.09) * 1.3 + Math.sin(x * 0.19 + z * 0.13) * 0.5;
  function heightAt(x, z) {
    let h = wave(x, z);
    if (slopes) { // the depth chart, as two hillsides rising away from the middle
      const side = x < 0 ? slopes.bids : slopes.asks, at = Math.min(0.999, Math.abs(x) / 96) * (side.length - 1), k = Math.floor(at);
      const step = side[k] + (side[k + 1] - side[k]) * smooth(smooth(at - k));
      h += step * 21 * smooth(ramp(z, 24, -20)) + step * 5;
    }
    // Level sand where the name comes to rest.
    return FLOOR + h * (1 - smooth(ramp(Math.abs(x), 34, 16)) * smooth(ramp(z, -64, -54)));
  }
  add(floor, /* glsl */ `varying vec3 vWorld, vNormal; void main() { vWorld = position; vNormal = normal; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`, /* glsl */ `
    varying vec3 vWorld, vNormal; uniform vec4 lit; // lit: the name's middle (x), distance (z), half its width, brightness
    void main() {
      vec3 n = normalize(vNormal);
      float sand = 0.75 + 0.35 * noise2(vWorld.xz * 1.7) + 0.12 * sin(vWorld.x * 2.2 + 3.0 * noise2(vWorld.xz * 0.3));
      // Up close: ripples left by the current, and grain.
      float close = exp(-distance(eye, vWorld) / 16.0), bent = vWorld.z + 1.3 * noise2(vWorld.xz * 0.35) + 0.25 * noise2(vWorld.xz * 1.6);
      sand *= 1.0 + close * (0.5 * sin(bent * 5.2) + 0.7 * (noise2(vWorld.xz * 14.0) - 0.5));
      vec3 c = (TEAL * 0.24 + NAVY * 0.12) * sand * (0.35 + 0.65 * n.y);
      c += (ICE * 0.34 + TEAL * 0.4) * caustics(vWorld.xz * 0.2) * n.y * (1.0 - 0.55 * close) * ${small ? "0.4" : "0.62"};
      // Height lines, like a depth map: fine, and tinted by their side of the depth chart.
      float level = vWorld.y / 1.5, w = fwidth(level), line = 1.0 - smoothstep(w * 0.6, w * 1.7, abs(fract(level + 0.5) - 0.5));
      vec3 tint = mix(ICE * 0.5, vWorld.x < 0.0 ? ${vec(UP)} : ${vec(DOWN)}, 0.55 * smoothstep(8.0, 34.0, abs(vWorld.x)));
      c += tint * line * 0.5 * smoothstep(0.9, 0.3, w) * smoothstep(${(FLOOR + 1.5).toFixed(1)}, ${(FLOOR + 5).toFixed(1)}, vWorld.y);
      // The letters light the sand they stand on.
      vec2 off = vec2(max(0.0, abs(vWorld.x - lit.x) - lit.z), vWorld.z - lit.y);
      c += (ICE * 0.5 + TEAL * 0.3) * lit.w * sand * exp(-dot(off, off) / 26.0);
      gl_FragColor = vec4(murk(c, vWorld), 1.0);
    }`, { lit });

  // ---------- Candles, as coral ----------
  const candles = add(new THREE.InstancedBufferGeometry(), /* glsl */ `
    attribute vec3 at, tint; attribute vec4 span; attribute vec2 lean; uniform float time, grown; varying vec3 vWorld, vTint, vNormal; varying vec2 vAt; varying float vStem; varying vec3 vCap;
    void main() {
      float grow = smoothstep(0.0, 1.0, clamp(grown * 1.7 - span.w * 0.7, 0.0, 1.0)); // from the middle outward
      float y = mix(span.x, span.y, position.y) * grow, stem = step(span.z, 0.5);
      // Bodies are slightly pinched at both ends, so they look grown, not built.
      // No two grow alike: knobbly trunks, and lumpy tubes of different widths.
      float own = hash1(at.x * 0.37), h = position.y;
      float round = mix(0.86, 1.0, pow(sin(clamp(h, 0.0, 1.0) * 3.14159), 0.3)) * (0.94 + 0.16 * noise2(vec2(y * 1.4 + own * 30.0, atan(position.z, position.x + 1e-4) * 1.2))) * mix(0.82, 1.12, hash1(at.x + 4.0));
      float wide = span.z * (stem > 0.5 ? (1.5 - 0.8 * h) * (0.65 + 0.8 * noise2(vec2(y * 1.1, at.x))) : round) * (0.4 + 0.6 * grow);
      vec3 p = at + vec3(position.x * wide, y, position.z * wide);
      p.xz += lean * h * (1.25 - 0.25 * h) * grow; // side branches reach outward
      float bow = y * 0.13 + own * 6.28; p.x += 0.55 * (sin(bow) - sin(own * 6.28)) * (own + 0.3); p.z += 0.4 * cos(bow * 1.3); // stems aren't ruler-straight
      float sway = y * y * 0.0021;
      p.x += sin(time * 0.95 + at.x * 0.13) * sway; p.z += cos(time * 0.8 + at.x * 0.21) * sway * 0.6;
      vWorld = p; vTint = tint; vNormal = normal; vAt = vec2(position.x, position.y); vStem = stem; vCap = vec3(position.xz * 2.0, normal.y);
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    }`, /* glsl */ `
    varying vec3 vWorld, vTint, vNormal; varying vec2 vAt; varying float vStem; varying vec3 vCap;
    void main() {
      vec3 n = normalize(vNormal), toEye = normalize(eye - vWorld);
      float edge = pow(1.0 - abs(dot(n, toEye)), 1.5), veins = 0.72 + 0.42 * noise2(vec2(vAt.x * 5.0 + vWorld.x, vWorld.y * 0.9 - time * 0.5));
      float ribs = 0.62 + 0.38 * pow(0.5 + 0.5 * cos(atan(n.z, n.x + 1e-4) * 9.0), 1.5);          // grooves, like tube coral
      vec3 c = vTint * mix((0.4 + 0.75 * smoothstep(0.0, 1.0, vAt.y)) * veins * ribs + 0.9 * edge, 0.7, vStem);
      if (vCap.z > 0.5 && vStem < 0.5) c = vTint * (0.1 + 1.1 * smoothstep(0.55, 0.95, length(vCap.xy)));                       // open at the top, like a sponge
      c += vTint * caustics(vWorld.xy * 0.3) * 0.22 * (1.0 - vStem);
      gl_FragColor = vec4(murk(c, vWorld), 1.0);
    }`, { grown: { value: 0 } });
  const stalk = new THREE.CylinderGeometry(0.5, 0.5, 1, small ? 6 : 9, small ? 5 : 9).translate(0, 0.5, 0);
  trash.push(stalk);

  // Branching coral around the candles' feet. It carries no data, so it stays in the water's own colors.
  const branches = { position: [], normal: [], index: [] };
  (function branch(x, y, z, lean, turn, long, wide, left) {
    const dx = Math.sin(lean) * Math.cos(turn), dy = Math.cos(lean), dz = Math.sin(lean) * Math.sin(turn), first = branches.position.length / 3;
    for (let i = 0; i < 2; i++) for (let j = 0; j < 5; j++) {
      const a = (j / 5) * Math.PI * 2, r = wide * (i ? 0.72 : 1);
      branches.position.push(x + dx * long * i + Math.cos(a) * r, y + dy * long * i, z + dz * long * i + Math.sin(a) * r);
      branches.normal.push(Math.cos(a), 0.25, Math.sin(a));
      if (!i) { const k = first + j, n = first + ((j + 1) % 5); branches.index.push(k, k + 5, n, n, k + 5, n + 5); }
    }
    if (left) for (let i = 0; i < 3; i++) branch(x + dx * long, y + dy * long, z + dz * long, lean * 0.55 + between(0.25, 0.6), turn + i * 2.1 + between(-0.4, 0.4), long * between(0.66, 0.86), wide * 0.78, left - 1);
  })(0, 0, 0, 0.05, 0, 0.8, 0.15, 3);
  const coral = new THREE.BufferGeometry();
  coral.setAttribute("position", new THREE.Float32BufferAttribute(branches.position, 3));
  coral.setAttribute("normal", new THREE.Float32BufferAttribute(branches.normal, 3));
  coral.setIndex(branches.index);
  trash.push(coral);
  const tufts = Array.from({ length: small ? 34 : 90 }, (_, i) => {
    const x = between(-1, 1) * (small ? 34 : 60);
    return [x, between(-74, i % 4 ? -52 : -34), between(1.1, 2.9), between(0, 6.28)];
  }).filter(([x, z]) => z < -60 || Math.abs(x) > 19);
  // Phones see a lot of sand below the name, so a few small corals grow in the foreground there.
  if (small) tufts.push([-2.6, -26, 0.62, 1], [-1.9, -26.8, 0.4, 3], [-3.1, -28.4, 0.8, 4], [2.4, -25.6, 0.55, 5], [3, -27, 0.8, 2], [1.9, -27.4, 0.34, 0.5], [3.9, -30, 0.9, 2.6], [-1.45, -23.4, 0.34, 2], [-1.1, -23.9, 0.2, 5.1], [1.5, -23.8, 0.3, 3.7]); // the middle stays clear for the name
  const reef = add(instanced(coral, tufts.length, [["at", tufts.flatMap(([x, z, s, a]) => [x, 0, z, s]), 4], ["turn", tufts.map((p) => p[3]), 1]]), /* glsl */ `
    attribute vec4 at; attribute float turn; uniform float time; varying vec3 vWorld, vNormal; varying float vUp;
    void main() {
      mat2 r = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)); vec3 p = position * at.w; p.xz = r * p.xz;
      p.x += sin(time * 0.9 + turn * 3.0) * position.y * position.y * 0.035;
      vWorld = p + at.xyz; vNormal = vec3(r * normal.xz, normal.y).xzy; vUp = position.y;
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }`, /* glsl */ `
    varying vec3 vWorld, vNormal; varying float vUp;
    void main() {
      vec3 n = normalize(vNormal); float edge = pow(1.0 - abs(dot(n, normalize(eye - vWorld))), 2.0), tip = smoothstep(0.7, 2.6, vUp);
      vec3 c = TEAL * (0.1 + 0.3 * max(0.0, n.y + 0.4 * n.x)) + (TEAL * 0.6 + ICE * 0.12) * edge + ICE * 0.34 * tip * tip;
      gl_FragColor = vec4(murk(c, vWorld), 1.0);
    }`);

  // ---------- Jellyfish-like orbs ----------
  const bell = { position: [], normal: [], index: [] };
  for (let i = 0; i <= 9; i++) for (let j = 0; j <= 18; j++) {
    const a = (i / 9) * 1.75, b = (j / 18) * Math.PI * 2, r = Math.sin(a) * (i > 7 ? 0.97 : 1), k = i * 19 + j;
    bell.position.push(Math.cos(b) * r, Math.cos(a) * 0.82, Math.sin(b) * r); bell.normal.push(Math.cos(b) * Math.sin(a), Math.cos(a), Math.sin(b) * Math.sin(a));
    if (i < 9 && j < 18) bell.index.push(k, k + 1, k + 19, k + 1, k + 20, k + 19);
  }
  for (let j = 0; j < 9; j++) { // tentacles: thin ribbons hanging from the rim
    const b = (j / 9) * Math.PI * 2, r = j % 3 ? 0.86 : 0.3, first = bell.position.length / 3;
    for (let i = 0; i <= 10; i++) for (const side of [-1, 1]) {
      bell.position.push(Math.cos(b) * r - Math.sin(b) * side * 0.03, -0.1 - (i / 10) * (j % 3 ? 2.3 : 3.1), Math.sin(b) * r + Math.cos(b) * side * 0.03); bell.normal.push(0, 0, 0);
      if (i < 10 && side < 0) { const k = first + i * 2; bell.index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
  }
  const orb = new THREE.BufferGeometry();
  orb.setAttribute("position", new THREE.Float32BufferAttribute(bell.position, 3));
  orb.setAttribute("normal", new THREE.Float32BufferAttribute(bell.normal, 3));
  orb.setIndex(bell.index);
  trash.push(orb);
  const orbs = small
    ? [[-6, -14, -58, 1.7], [9, -19, -62, 2], [-10, -27, -44, 2], [-3, -32, -62, 1.6], [10, -45, -34, 1]]
    : [[-28, -8, -34, 1.5], [21, -26, -30, 1.9], [-27, -31, -44, 2.3], [37, -18, -58, 2.4], [-9, -37, -30, 1.1], [9, -16, -60, 1.7], [-38, -20, -60, 2.6], [20, -42, -36, 1.3], [-15, -24, -62, 1.8], [38, -33, -52, 2]];
  add(instanced(orb, orbs.length, [["at", orbs.flat(), 4]]), /* glsl */ `
    attribute vec4 at; uniform float time; varying vec3 vWorld, vNormal; varying float vHang, vShow;
    void main() {
      float beat = sin(time * 2.1 + at.x), hang = max(0.0, -position.y - 0.1);
      vec3 p = position; p.xz *= position.y > -0.2 ? 1.0 + 0.1 * beat * (1.0 - position.y) : 1.0 - 0.12 * hang;
      p.x += sin(time * 1.4 + hang * 2.2 + at.z) * hang * 0.16; p.z += cos(time * 1.2 + hang * 1.9 + at.x) * hang * 0.14;
      vWorld = p * at.w + at.xyz + vec3(sin(time * 0.3 + at.z) * 1.5, (time - 7.0) * 0.8 + 0.25 * beat, 0.0);
      vNormal = normal; vHang = length(normal) < 0.1 ? 0.2 + hang : 0.0; vShow = smoothstep(0.0, 1.1, time - 5.95 - 0.5 * hash1(at.x));
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }`, /* glsl */ `
    varying vec3 vWorld, vNormal; varying float vHang, vShow;
    void main() {
      float fade = exp(-distance(eye, vWorld) / 48.0) * smoothstep(2.5, 6.0, distance(eye, vWorld)) * vShow, g;
      if (vHang > 0.0) g = 0.3 * exp(-vHang * 0.9);
      else {
        vec3 n = normalize(vNormal); float a = atan(n.z, n.x);
        g = 0.1 + 0.95 * pow(1.0 - abs(dot(n, normalize(eye - vWorld))), 2.2) + 0.16 * pow(0.5 + 0.5 * cos(a * 8.0), 6.0) + 0.5 * exp(-(1.0 - n.y) * 9.0);
      }
      gl_FragColor = vec4(mix(ICE, FROST, 0.15) * g * fade * 0.85, 1.0);
    }`, {}, { ...glowing, side: THREE.DoubleSide }, 5);

  // ---------- Tickers and small charts, drifting by ----------
  // Spots picked so that, as everything drifts and the camera sinks, no card covers another or the whale.
  const spots = small
    ? [[-1, -9, -55], [8, -37, -43], [8, -4, -52], [-3, -37, -37], [10, -10, -55], [-4, 0, -40], [-6, -4, -42], [8, 3, -45], [1, -37, -56]]
    : [[0, -37, -33], [-1, -2, -43], [-23, -4, -39], [33, -36, -53], [23, -15, -43], [18, -5, -29], [9, -9, -44], [27, -20, -46], [38, -30, -58], [25, -9, -45],
      [10, -3, -42], [-11, -3, -32], [-4, -8, -44], [-29, -37, -51], [-38, -30, -63], [12, -37, -33]];
  const CARDS = spots.length, sheet = document.createElement("canvas");
  sheet.width = 2048; sheet.height = 1024; // 4 across, 5 down
  const sheetTexture = new THREE.CanvasTexture(sheet);
  sheetTexture.premultiplyAlpha = true; // keeps the letters' edges clean
  sheetTexture.anisotropy = 4;
  trash.push(sheetTexture);
  const quad = new THREE.PlaneGeometry(1, 1);
  trash.push(quad);
  const cards = add(instanced(quad, 0, [["at", spots.flatMap((p, i) => [...p, i]), 4]]), /* glsl */ `
    attribute vec4 at; uniform float time; varying vec2 vUv; varying vec3 vWorld; varying float vShow;
    void main() {
      vShow = smoothstep(0.0, 0.7, time - 6.0 - 0.07 * mod(at.w * 5.0, 16.0)); // they surface one after another
      vec3 p = at.xyz + vec3(sin(time * 0.35 + at.w) * 1.2 + (time - 7.4) * (mod(at.w, 2.0) - 0.5) * 1.6, sin(time * 0.6 + at.w * 2.0) * 0.5 + (time - 7.4) * 0.7, 0.0);
      vec4 v = viewMatrix * vec4(p, 1.0);
      float tilt = 0.07 * sin(time * 0.5 + at.w * 1.7); mat2 turn = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt));
      v.xy += turn * (position.xy * vec2(9.4, 3.76)); vWorld = p;
      vUv = (vec2(mod(at.w, 4.0), 4.0 - floor(at.w / 4.0)) + uv) * vec2(0.25, 0.2);
      gl_Position = projectionMatrix * v;
    }`, /* glsl */ `
    uniform sampler2D sheet; varying vec2 vUv; varying vec3 vWorld; varying float vShow;
    void main() {
      vec4 c = texture2D(sheet, vUv); float d = distance(eye, vWorld);
      gl_FragColor = vec4(pow(c.rgb / max(c.a, 0.01), vec3(2.2)), c.a * exp(-pow(d / 70.0, 2.0)) * smoothstep(7.0, 15.0, d) * vShow * (1.0 - smoothstep(7.9, 8.6, time)));
    }`, { sheet: { value: sheetTexture } }, { transparent: true, depthWrite: false }, 6); // in front of the jellyfish, so they never cover a number

  // ---------- Bubbles from the plunge, and specks drifting in the water ----------
  const COUNT = small ? 160 : 420, plunge = { value: 0 };
  add(instanced(quad, COUNT, [["seed", Array.from({ length: COUNT * 4 }, rnd), 4]]), /* glsl */ `
    attribute vec4 seed; uniform float plunge; uniform vec3 eye; varying vec2 vAt; varying float show;
    void main() {
      float a = seed.x * 6.28318, r = 0.5 + 6.5 * sqrt(seed.y), depth = 2.2 + 13.0 * seed.z;
      // Dragged down with us at first, then racing back up to the surface.
      vec3 p = eye + vec3(cos(a) * r, sin(a) * r * 0.7 - 5.5 + plunge * plunge * (15.0 + 22.0 * seed.w) - plunge * 2.0, -depth);
      p.x += sin(plunge * 9.0 + seed.w * 20.0) * 0.18;
      float size = 0.03 + 0.30 * pow(seed.w, 5.0);
      vec4 v = viewMatrix * vec4(p, 1.0); v.xy += position.xy * 2.0 * size;
      vAt = position.xy * 2.0; show = smoothstep(0.0, 0.05, plunge) * (1.0 - smoothstep(0.75, 1.35, plunge));
      gl_Position = projectionMatrix * v;
    }`, /* glsl */ `
    varying vec2 vAt; varying float show;
    void main() {
      float d = length(vAt); if (d > 1.0 || show < 0.01) discard;
      float g = 0.02 + 0.42 * pow(d, 7.0) * (1.0 - smoothstep(0.93, 1.0, d)) * (0.6 + 0.4 * vAt.y) + 0.55 * exp(-dot(vAt - vec2(-0.35, 0.5), vAt - vec2(-0.35, 0.5)) * 55.0);
      gl_FragColor = vec4(mix(ICE, FROST, 0.4) * g * show * 0.8, 1.0);
    }`, { plunge }, glowing, 8);
  const specks = new THREE.BufferGeometry(), many = small ? 350 : 950;
  specks.setAttribute("position", new THREE.Float32BufferAttribute(Array.from({ length: many * 3 }, rnd), 3));
  add(specks, /* glsl */ `
    uniform vec3 eye; uniform float time, scale; varying float power;
    const vec3 BOX = vec3(64.0, 44.0, 60.0);
    void main() {
      vec3 p = mod(position * BOX + vec3(sin(time * 0.4 + position.y * 30.0), -time * 0.35, 0.0) - eye, BOX) - BOX * 0.5 + eye;
      vec4 v = viewMatrix * vec4(p, 1.0); float size = (0.035 + 0.06 * position.x) * scale / max(1.0, -v.z);
      power = min(1.0, size) * smoothstep(1.0, 5.0, -v.z) * (1.0 - smoothstep(18.0, 30.0, -v.z)) * (0.3 + 0.7 * position.z);
      gl_PointSize = clamp(size, 1.0, 9.0); gl_Position = projectionMatrix * v;
    }`, /* glsl */ `varying float power;
    void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(ICE * exp(-d * d * 4.0) * power * 0.5, 1.0); }`, {}, glowing, 7, THREE.Points);

  const whale = createWhale(small, water, WATER(small));
  scene.add(whale.group);
  const name = createName(W, H, small, water, whale);
  let distance = 30; // from the camera to the name
  build(null);

  // ---------- Fills in the real data. Run once empty, and again when it arrives. ----------
  function build(market) {
    const sp = market?.tickers["^GSPC"], real = sp?.history?.length > 60 ? sp : null, reach = small ? REACH * 0.62 : REACH;
    // The same weekly candles and depth steps the 2D intro uses, measured in sea units.
    const chart = makeChart(real, small ? 26 : 50, { left: -reach, right: reach, width: reach * 2, plotWidth: reach * 2, top: 35, bottom: 6, depthTop: 0, depthBottom: 0 });
    slopes = { bids: [0, ...chart.bids], asks: [0, ...chart.asks] };
    const p = floor.getAttribute("position");
    for (let i = 0; i < p.count; i++) p.setY(i, heightAt(p.getX(i), p.getZ(i)));
    p.needsUpdate = true;
    floor.computeVertexNormals();

    const roots = reef.geometry.getAttribute("at");
    for (let i = 0; i < roots.count; i++) roots.setY(i, heightAt(roots.getX(i), roots.getZ(i)) - 0.2);
    roots.needsUpdate = true;

    const at = [], span = [], tint = [], lean = [], slot = (reach * 2) / chart.candles.length;
    for (const c of chart.candles) {
      const z = -70 + (c.x / reach) ** 2 * 15 + Math.sin(c.x * 1.7) * 1.6, ground = heightAt(c.x, z) - 0.4, color = c.up ? UP : DOWN, away = Math.abs(c.x) / reach;
      const low = Math.min(c.bodyTop, c.bodyBottom), high = Math.max(c.bodyTop, c.bodyBottom, low + 1.1);
      for (let i = 0; i < 3; i++) at.push(c.x, ground, z);
      // A dim stem up from the sand, the wick between the week's low and high, then the body.
      const bottom = Math.min(c.high, c.low, low), top = Math.max(c.high, c.low, high);
      span.push(0, bottom, 0.46, away, bottom, top, 0.2, away, low, high, slot * 0.7, away);
      lean.push(0, 0, 0, 0, 0, 0);
      tint.push(...color.map((v, k) => v * 0.17 + [0.004, 0.03, 0.045][k]), ...color, ...color);
      // Branches along the trunk, all below the week's low, so the candle itself stays exact.
      for (let i = 0; i < (small ? 5 : 7); i++) {
        const k = 0.12 + 0.13 * i + 0.05 * Math.sin(c.x * 3 + i * 9), long = (1.9 - k) * (1 + 0.35 * Math.sin(c.x * 7 + i * 5)), turn = i * 2.4 + c.x, foot = bottom * k;
        if (foot + long * 1.3 > bottom) continue;
        at.push(c.x, ground, z); span.push(foot, foot + long * 1.3, 0.26, away); lean.push(Math.cos(turn) * long, Math.sin(turn) * long * 0.7);
        tint.push(...color.map((v, n) => v * 0.2 + [0.012, 0.06, 0.085][n]));
      }
    }
    candles.geometry.dispose();
    candles.geometry = instanced(stalk, at.length / 3, [["at", at, 3], ["span", span, 4], ["tint", tint, 3], ["lean", lean, 2]]);

    if (!market) return;
    const symbols = [...new Set(market.sections.flatMap((s) => s.tickers))];
    whale.build(market, symbols, signOf);
    // One ticker from every section, then the biggest movers, all over their last 30 days.
    const usable = (s) => market.tickers[s]?.history?.length > 30 && (market.tickers[s].frequency ?? "daily") === "daily";
    const size = (s) => Math.abs(thirtyDays(market.tickers[s]).pct);
    const firsts = market.sections.map((s) => s.tickers.find(usable)).filter(Boolean);
    const movers = symbols.filter((s) => usable(s) && !isRate(market.tickers[s].type)).map((s) => [s, size(s)]).sort((a, b) => b[1] - a[1]).map(([s]) => s);
    const chosen = [...new Set([...firsts, ...movers])].slice(0, CARDS);
    const draw = () => drawCards(market, chosen);
    (document.fonts?.load("600 26px Inter") ?? Promise.resolve()).then(draw, draw);
  }

  function drawCards(market, chosen) {
    const g = sheet.getContext("2d"), colors = { up: "#22C55E", down: "#EF4444", flat: "#8A93A6" };
    g.clearRect(0, 0, sheet.width, sheet.height);
    g.textBaseline = "alphabetic";
    chosen.forEach((symbol, i) => {
      const { closes, text, dir } = thirtyDays(market.tickers[symbol]), x = (i % 4) * 512 + 30, y = Math.floor(i / 4) * 204.8 + 12;
      g.shadowColor = "rgba(4, 16, 26, 0.9)"; g.shadowBlur = 16; // so it stays readable in front of a candle
      g.textAlign = "left"; g.font = "600 46px Inter, system-ui, sans-serif"; g.fillStyle = "#E8F2F7"; g.fillText(labelOf(symbol), x, y + 48);
      g.textAlign = "right"; g.font = "500 38px Inter, system-ui, sans-serif"; g.fillStyle = colors[dir]; g.fillText(text, x + 452, y + 47);
      const min = Math.min(...closes), max = Math.max(...closes);
      g.beginPath();
      closes.forEach((v, k) => g[k ? "lineTo" : "moveTo"](x + (k / (closes.length - 1)) * 452, y + 166 - (max > min ? (v - min) / (max - min) : 0.5) * 88));
      g.strokeStyle = colors[dir]; g.lineWidth = 5; g.lineJoin = g.lineCap = "round"; g.stroke();
    });
    cards.geometry.instanceCount = chosen.length;
    sheetTexture.needsUpdate = true;
  }

  const here = new THREE.Vector3(), next = new THREE.Vector3();
  return {
    scene, build,
    get distance() { return distance; },
    // Stands the name on the sand: `rest` is the camera where it ends up.
    setTitle(title, titleDpr, rest) {
      const bottom = (1 - (title.baseline / H) * 2) / rest.projectionMatrix.elements[5], pitch = rest.rotation.x;
      distance = Math.min(44, (rest.position.y - FLOOR) / Math.max(0.05, -(bottom * Math.cos(pitch) + Math.sin(pitch))));
      lit.value.set(rest.position.x, rest.position.z - distance, (0.5 * (title.right - title.left) / W) * 2 * distance / rest.projectionMatrix.elements[0], 0);
      name.set(title, titleDpr, rest);
    },
    update(t, camera) {
      time.value = t;
      eye.value.copy(camera.position);
      deep.value = smooth(ramp(camera.position.y, -14, -42));
      plunge.value = t - 5.92;
      scale.value = H * dpr * camera.projectionMatrix.elements[5] * 0.5;
      unproject.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      candles.material.uniforms.grown.value = smooth(ramp(t, 6.05, 7.9));
      const far = small ? 1.45 : 1; // phones see a narrower slice, so the whale passes further away
      here.set(swimX(t) * (small ? 0.8 : 1), swimY(t), swimZ(t) * far);
      next.set(swimX(t + 0.05) * (small ? 0.8 : 1), swimY(t + 0.05), swimZ(t + 0.05) * far);
      whale.place(here, next);
      name.update(t, camera, distance);
      lit.value.w = smooth(ramp(t, TIMES.FOCUS - 0.1, TIMES.READY + 0.2)) * (1 - smooth(ramp(t, TIMES.EXIT, TIMES.EXIT + 0.5)));
    },
    warmName: () => name.warm(),
    dispose() { whale.dispose(); name.dispose(); for (const x of trash) x.dispose(); candles.geometry.dispose(); },
  };
}

const vec = (c) => `vec3(${c.map((v) => v.toFixed(4)).join(", ")})`;
