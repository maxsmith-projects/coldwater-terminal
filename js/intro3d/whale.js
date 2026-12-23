// The data whale: a humpback shaped from hand-set width and height profiles, no 3D model.
// Its skin is drawn with one contour line per ticker (86), and each line is bent by that
// ticker's real price history. Pulses of light run along the lines, green or red by the day's move.

import { THREE, COMMON, UP, DOWN } from "./shared.js";
import { lerp } from "../intro.js";

const LENGTH = 44, SAMPLES = 64;
export const LINES = 86;
// The ending: when the nose starts to unravel, how long until the tail does, and each piece's flight time.
export const PEEL = 8.1, SPREAD = 0.4, FLIGHT = 0.72;

// Along the body from nose (0) to tail (1): height above and below the spine, and half-width.
// All are shares of the body's length.
const BODY = [
  [0.000, 0.005, -0.012, 0.010], [0.015, 0.018, -0.035, 0.036], [0.05, 0.026, -0.056, 0.054], [0.10, 0.033, -0.074, 0.066],
  [0.16, 0.048, -0.094, 0.079], [0.23, 0.064, -0.104, 0.088], [0.31, 0.076, -0.104, 0.091], [0.40, 0.080, -0.094, 0.086],
  [0.49, 0.077, -0.079, 0.076], [0.57, 0.071, -0.063, 0.063], [0.65, 0.062, -0.049, 0.049], [0.73, 0.050, -0.038, 0.036],
  [0.81, 0.037, -0.028, 0.025], [0.88, 0.027, -0.020, 0.016], [0.94, 0.019, -0.014, 0.010], [1.00, 0.008, -0.006, 0.007],
];
function profile(s, column) {
  let i = BODY.findIndex((row) => row[0] >= s);
  if (i <= 0) return BODY[0][column];
  const a = BODY[Math.max(0, i - 2)], b = BODY[i - 1], c = BODY[i], d = BODY[Math.min(BODY.length - 1, i + 1)], h = c[0] - b[0], u = (s - b[0]) / h;
  const m0 = ((c[column] - a[column]) / (c[0] - a[0])) * h, m1 = ((d[column] - b[column]) / (d[0] - b[0])) * h; // a smooth curve through the table
  return b[column] * (2 * u ** 3 - 3 * u * u + 1) + m0 * (u ** 3 - 2 * u * u + u) + c[column] * (3 * u * u - 2 * u ** 3) + m1 * (u ** 3 - u * u);
}

// A point on the body: s runs from nose (0) to tail (1), v once around it (0 to 1).
export function bodyAt(s, v) {
  const a = v * Math.PI * 2, up = Math.sin(a);
  return [0.42 - s, up > 0 ? up * profile(s, 1) : -up * profile(s, 2), Math.cos(a) * Math.abs(Math.cos(a)) ** 0.08 * profile(s, 3)];
}

const FLIPPER = [0.165, -0.04, 0.052]; // where the flippers join the body

// Bends any point of the whale to where it is while swimming.
export const SWIM = /* glsl */ `
  uniform float time;
  vec3 swim(vec3 p, vec4 skin) {
    if (skin.z > 0.5 && skin.z < 1.5) { // flippers row slowly, their tips lagging behind
      float side = sign(p.z), a = (0.16 * sin(time * 1.25) + 0.3 * skin.w * sin(time * 1.25 - 0.9)) * side;
      vec3 root = vec3(${FLIPPER[0]}, ${FLIPPER[1]}, ${FLIPPER[2]} * side), r = p - root;
      p = root + vec3(r.x, r.y * cos(a) - r.z * sin(a), r.y * sin(a) + r.z * cos(a));
    }
    float s = 0.42 - p.x, back = max(0.0, s - 0.25);
    p.y += back * back * 0.17 * sin(time * 1.9 - s * 3.6) + 0.006 * sin(time * 1.9 + 0.6);
    return p * ${LENGTH.toFixed(1)};
  }
`;

export function createWhale(small, water, WATER) {
  // ---------- Shape ----------
  const position = [], normal = [], skin = [], index = [];
  // Adds a curved sheet: at(u, v) gives a point, and look(u, v) its skin: [place along, line number, kind, reach].
  function sheet(nu, nv, at, look) {
    const first = position.length / 3, e = 1e-3;
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const u = i / nu, v = j / nv, p = at(u, v), a = at(Math.min(1, u + e), v), b = at(Math.max(0, u - e), v), c = at(u, v + e), d = at(u, v - e);
      const du = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dv = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
      const n = [du[1] * dv[2] - du[2] * dv[1], du[2] * dv[0] - du[0] * dv[2], du[0] * dv[1] - du[1] * dv[0]], l = Math.hypot(...n) || 1;
      position.push(...p); normal.push(...n.map((x) => x / l)); skin.push(...look(u, v));
      if (i < nu && j < nv) { const k = first + i * (nv + 1) + j; index.push(k, k + 1, k + nv + 1, k + 1, k + nv + 2, k + nv + 1); }
    }
  }
  const TAU = Math.PI * 2;
  sheet(small ? 80 : 130, small ? 40 : 64, (u, v) => bodyAt(u ** 1.25, v), (u, v) => [u ** 1.25, v * LINES, 0, 0]);
  for (const side of [1, -1]) {
    // Flipper: very long, a third of the body, with the humpback's bumpy front edge.
    sheet(small ? 24 : 40, 18, (u, v) => {
      const a = v * TAU, chord = 0.068 * (0.62 + 1.15 * u - 0.55 * u * u) * Math.max(0, 1 - u ** 4) ** 0.6;
      const across = Math.cos(a) * 0.5 * chord + (Math.cos(a) > 0 ? 0.0035 * Math.sin(u * 40) * u * Math.cos(a) : 0), thick = Math.sin(a) * chord * (0.14 - 0.06 * u);
      const reach = u * 0.335, sweep = -0.42 * reach - 0.5 * reach * u * 0.5;
      return [FLIPPER[0] + sweep + across, FLIPPER[1] - reach * 0.66 + thick * 0.7 - 0.02 * Math.sin(u * 3), side * (FLIPPER[2] + reach * 0.62 + thick * 0.7)];
    }, (u, v) => [u, v * 26, 1, u]);
    // Tail fluke: a wide, swept-back half with a notch in the middle.
    sheet(small ? 16 : 28, 14, (u, v) => {
      const a = v * TAU, chord = 0.088 * (1 - u) ** 0.75 * (0.72 + 0.5 * u) + 0.002, sweep = 0.012 + 0.085 * u ** 1.4;
      return [0.42 - 0.965 - sweep - chord * 0.42 + Math.cos(a) * chord * 0.5, 0.004 + Math.sin(a) * chord * 0.055 + 0.012 * u, side * u * 0.17];
    }, (u, v) => [u, v * 22, 2, u]);
  }
  // Dorsal fin: small and hooked, two thirds of the way back.
  sheet(12, 12, (u, v) => {
    const a = v * TAU, chord = 0.075 * (1 - u) ** 0.8 + 0.001;
    return [0.42 - 0.655 - 0.036 * u ** 1.5 + Math.cos(a) * chord * 0.5, 0.054 + u * 0.034, Math.sin(a) * chord * 0.07];
  }, (u, v) => [u, v * 14, 2, 0]);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("skin", new THREE.Float32BufferAttribute(skin, 4));
  geometry.setIndex(index);

  // Each ticker's year of prices, one row per line: red = price, green = today's direction.
  const data = new Uint8Array(LINES * SAMPLES * 4).fill(128);
  const history = new THREE.DataTexture(data, SAMPLES, LINES);
  history.minFilter = history.magFilter = THREE.LinearFilter;
  history.needsUpdate = true;

  const uniforms = { ...water, history: { value: history } };
  const body = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms, side: THREE.DoubleSide,
    vertexShader: SWIM + /* glsl */ `
      attribute vec4 skin; varying vec3 vWorld, vNormal; varying vec4 vSkin; varying float vAlong;
      void main() {
        vAlong = 0.42 - position.x;
        vec4 world = modelMatrix * vec4(swim(position, skin), 1.0);
        vWorld = world.xyz; vNormal = mat3(modelMatrix) * normal; vSkin = skin;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: COMMON + WATER + /* glsl */ `
      uniform sampler2D history; varying vec3 vWorld, vNormal; varying vec4 vSkin; varying float vAlong;
      void main() {
        // The ending: the skin comes apart from the nose back, line by line.
        float gone = (time - ${PEEL.toFixed(2)}) / ${SPREAD.toFixed(2)} - vAlong - 0.12 * hash1(floor(vSkin.y)) - 0.05 * noise2(vSkin.xy * vec2(40.0, 1.0));
        if (gone > 0.0) discard;
        vec3 toEye = normalize(eye - vWorld), n = normalize(vNormal);
        if (dot(n, toEye) < 0.0) n = -n;
        bool isBody = vSkin.z < 0.5;
        float s = vSkin.x, q = vSkin.y, id = floor(q), w = max(fwidth(q), 0.001);
        // One line in the middle of each lane, pushed up and down by its ticker's price.
        vec4 price = texture2D(history, vec2(isBody ? s : s * 0.5 + 0.2, (id + 0.5) / ${LINES}.0));
        float off = abs(fract(q) - 0.5 - (price.r - 0.5) * 0.72 * smoothstep(0.0, 0.08, s));
        float line = 1.0 - smoothstep(0.045 + w * 0.35, 0.045 + w * 1.35, off);
        line = mix(line, 0.3, smoothstep(0.3, 0.75, w));                               // where lines crowd together, an even glow
        float rim = pow(1.0 - max(0.0, dot(n, toEye)), 2.6), above = max(0.0, n.y);
        float belly = isBody ? smoothstep(0.1, -0.7, n.y) * smoothstep(0.58, 0.4, s) : 0.0;  // pale, grooved throat
        float pale = vSkin.z > 0.5 && vSkin.z < 1.5 ? 1.0 : 0.0;                         // and pale flippers
        float light = caustics(vWorld.xz * 0.16 + vWorld.y * 0.05) * above;

        vec3 c = NAVY * 0.08 + TEAL * (0.04 + 0.5 * above * above) + (TEAL * 0.6 + ICE * 0.1) * pale * (0.35 + 0.65 * max(0.0, 0.4 + n.y)) + TEAL * 0.25 * belly;
        c += (ICE * 0.55 + TEAL * 0.3) * light * 0.5;
        c += mix(ICE * 0.62, mix(ICE, FROST, 0.4), max(rim, above * 0.7)) * line * (0.34 + 0.6 * rim + 0.8 * above + 0.35 * belly + 0.6 * pale);
        c += (ICE * 0.55 + TEAL * 0.4) * rim * (0.2 + 1.0 * smoothstep(-0.3, 0.7, n.y));
        // Pulses running nose to tail along some of the lines.
        float pulse = pow(fract(-s * 1.4 + time * 0.42 + hash1(id * 3.7)), 14.0) * step(0.45, hash1(id + 0.3));
        vec3 move = price.g > 0.75 ? ${glslColor(UP)} : price.g < 0.25 ? ${glslColor(DOWN)} : ICE;
        if (isBody) c += (move * 0.9 + ICE * 0.25) * line * pulse * 1.6;
        if (isBody) { // the long mouth, and a small, calm eye just behind its corner
          float a = fract(q / ${LINES}.0) * 6.28318, down = a > 1.5708 && a < 4.7124 ? a - 3.14159 : (a > 3.14159 ? 6.28318 - a : -a); // angle below the side, on both sides
          float jaw = 0.1 + 0.42 * smoothstep(0.02, 0.175, s) - 0.2 * smoothstep(0.1, 0.0, s), aj = fwidth(down) + 0.012;
          float mouth = (1.0 - smoothstep(aj * 0.6, aj * 1.8, abs(down - jaw))) * step(s, 0.175) * step(0.012, s);
          c = mix(c, c * 0.25, mouth) + ICE * 0.22 * (1.0 - smoothstep(aj * 0.5, aj * 1.6, abs(down - jaw + aj * 1.6))) * step(s, 0.175) * step(0.012, s);
          float eyeAt = length(vec2((s - 0.182) * 1.0, (down - 0.42) * 0.085));
          c = mix(c, NAVY * 0.05, 1.0 - smoothstep(0.0046, 0.0062, eyeAt));
          c += ICE * 0.16 * (1.0 - smoothstep(0.0006, 0.0016, abs(eyeAt - 0.0066))) + FROST * 0.8 * (1.0 - smoothstep(0.0007, 0.0015, length(vec2(s - 0.1805, (down - 0.395) * 0.085))));
        }
        c += ICE * 0.8 * exp(gone * 22.0) * step(${(PEEL - 0.2).toFixed(2)}, time);
        gl_FragColor = vec4(murk(c, vWorld), 1.0);
      }`,
  }));
  body.frustumCulled = false;

  // ---------- A shimmer of particles leaving its skin (they will build the name at the end) ----------
  const count = small ? 1600 : 4200, spots = [], skins = [], seeds = [];
  for (let i = 0; i < count; i++) {
    const k = Math.floor(((i * 0.61803398875) % 1) * (position.length / 3)), out = 1.006;
    spots.push(position[k * 3], position[k * 3 + 1] * out, position[k * 3 + 2] * out);
    skins.push(...skin.slice(k * 4, k * 4 + 4));
    seeds.push(Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1);
  }
  const dust = new THREE.BufferGeometry();
  dust.setAttribute("position", new THREE.Float32BufferAttribute(spots, 3));
  dust.setAttribute("skin", new THREE.Float32BufferAttribute(skins, 4));
  dust.setAttribute("seed", new THREE.Float32BufferAttribute(seeds, 1));
  const shimmer = new THREE.Points(dust, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: COMMON + SWIM + /* glsl */ `
      uniform float scale; attribute vec4 skin; attribute float seed; varying float show; varying vec3 vWorld;
      void main() {
        vec3 p = swim(position, skin);
        float age = fract(seed * 7.0 + time * 0.16), trail = step(0.4, seed); // some cling to the skin, the rest drift off behind
        p += trail * age * vec3(-15.0, 3.0 * sin(seed * 40.0 + age * 3.0) + 1.5, 4.0 * cos(seed * 57.0 + age * 2.0)) * (0.35 + 0.65 * fract(seed * 13.0));
        vec4 world = modelMatrix * vec4(p, 1.0), v = viewMatrix * world;
        vWorld = world.xyz; show = mix(0.5 + 0.5 * sin(time * 2.0 + seed * 50.0), sin(age * 3.14159), trail) * (1.0 - smoothstep(${PEEL.toFixed(2)}, ${(PEEL + 0.5).toFixed(2)}, time));
        gl_PointSize = clamp((0.09 + 0.12 * fract(seed * 91.0)) * scale / max(1.0, -v.z), 1.2, 14.0);
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: COMMON + WATER + /* glsl */ `
      varying float show; varying vec3 vWorld;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard;
        gl_FragColor = vec4(mix(ICE, FROST, 0.4) * exp(-d * d * 4.0) * show * 0.75 * exp(-distance(eye, vWorld) / 60.0), 1.0);
      }`,
  }));
  shimmer.frustumCulled = false;
  shimmer.renderOrder = 6;

  const group = new THREE.Group().add(body, shimmer);
  return {
    group, history: uniforms.history, UP: glslColor(UP), DOWN: glslColor(DOWN),
    points: { position, skin, length: position.length / 3 },
    build(market, symbols, directionOf) {
      symbols.slice(0, LINES).forEach((symbol, row) => {
        const t = market.tickers[symbol], closes = (t?.history ?? []).map(([, v]) => v).filter((v) => v != null);
        if (closes.length < 2) return;
        const min = Math.min(...closes), max = Math.max(...closes), direction = directionOf(t);
        for (let i = 0; i < SAMPLES; i++) {
          const at = (i / (SAMPLES - 1)) * (closes.length - 1), k = Math.floor(at), v = lerp(closes[k], closes[Math.min(k + 1, closes.length - 1)], at - k);
          data[(row * SAMPLES + i) * 4] = max > min ? ((v - min) / (max - min)) * 255 : 128;
          data[(row * SAMPLES + i) * 4 + 1] = 128 + direction * 127;
        }
      });
      history.needsUpdate = true;
    },
    // Puts the whale somewhere, facing the way it is moving.
    place(from, to) {
      group.position.copy(from);
      const way = to.clone().sub(from).normalize();
      group.rotation.set(0, 0, 0);
      group.rotation.order = "YZX";
      group.rotation.y = Math.atan2(-way.z, way.x);
      group.rotation.z = Math.asin(way.y) * 0.55;
      group.rotation.x = 0.1;
    },
    dispose() { for (const x of [geometry, dust, history, body.material, shimmer.material]) x.dispose(); },
  };
}

const glslColor = (c) => `vec3(${c.map((v) => v.toFixed(4)).join(", ")})`;
