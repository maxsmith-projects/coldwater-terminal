// The ending: the whale becomes the name. Each of its 86 contour lines peels off, nose first,
// and settles as one stretch of the letters' outlines, while particles from its skin fill
// them in. The finished, sharp name is then drawn on top by js/intro.js, in the same place.

import { THREE, COMMON, TIMES } from "./shared.js";
import { bodyAt, SWIM, LINES, PEEL, SPREAD, FLIGHT } from "./whale.js";

const STEPS = 48; // points along each line

// Where a point of the whale is on its way into the letters. `to` is a place on screen, as a
// direction from the camera; `along` is how far from the nose it was (0 to 1).
const FLY = /* glsl */ `
  uniform vec3 eye, right, up, ahead; uniform float dist;
  float progress(float along, float late) { return clamp((time - ${PEEL.toFixed(2)} - ${SPREAD.toFixed(2)} * along - late) / ${FLIGHT.toFixed(2)}, 0.0, 1.0); }
  vec3 fly(vec3 from, vec4 skin, vec2 to, float k, float turn, float wide) {
    vec3 a = (modelMatrix * vec4(swim(from, skin), 1.0)).xyz, b = eye + (right * to.x + up * to.y + ahead) * dist;
    float e = smoothstep(0.0, 1.0, k); e = 1.0 - pow(1.0 - e, 1.8);
    turn += e * 0.9;                                                    // neighbors swirl together, as one current
    return mix(a, b, e) + (right * cos(turn) + up * (0.5 * sin(turn) + 0.25) + ahead * 0.8 * sin(turn)) * sin(e * 3.14159) * wide;
  }
`;

// The outlines of the letters, as closed loops of [x, y] in page pixels. Walks along the
// border between ink and no ink, placing each point by how dark the pixels beside it are.
function outlines(title, dpr) {
  const w = Math.ceil(title.width / dpr), h = Math.ceil(title.height / dpr), c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(title.levels[0], 0, 0, title.width / dpr, title.height / dpr);
  const pixels = g.getImageData(0, 0, w, h).data, ink = (x, y) => pixels[(y * w + x) * 4 + 3] / 255;
  const next = new Map(), place = new Map();
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const v = [ink(x, y), ink(x + 1, y), ink(x + 1, y + 1), ink(x, y + 1)]; // the corners, clockwise
    const sides = v.map((a, i) => (a > 0.5) - (v[(i + 1) % 4] > 0.5));      // 1: leaving the letter, -1: entering it
    if (sides.every((s) => !s)) continue;
    const keys = [2 * (y * w + x), 2 * (y * w + x + 1) + 1, 2 * ((y + 1) * w + x), 2 * (y * w + x) + 1];
    sides.forEach((s, i) => {
      if (s !== 1) return;
      const k = (v[i] - 0.5) / (v[i] - v[(i + 1) % 4]);
      place.set(keys[i], [[x + k, y], [x + 1, y + k], [x + 1 - k, y + 1], [x, y + 1 - k]][i]);
      let j = i;
      do j = (j + 1) % 4; while (sides[j] !== -1);
      next.set(keys[i], keys[j]);
    });
  }
  const loops = [];
  for (const start of place.keys()) {
    if (!next.has(start)) continue;
    const loop = [];
    for (let at = start; next.has(at);) { loop.push(place.get(at)); const to = next.get(at); next.delete(at); at = to; }
    if (loop.length > 8) loops.push(loop.map(([x, y]) => [x + 0.5 + title.x / dpr, y + 0.5 + title.y / dpr]));
  }
  return loops;
}

// Shares the outlines out between the whale's lines: 86 stretches of about the same length.
function strands(loops) {
  const sized = loops.map((loop) => {
    const at = [0];
    loop.forEach((p, i) => { const q = loop[(i + 1) % loop.length]; at.push(at[i] + Math.hypot(q[0] - p[0], q[1] - p[1])); });
    return { loop, at, length: at.at(-1), parts: 1 };
  });
  for (let left = LINES - sized.length; left > 0; left--) sized.reduce((a, b) => (b.length / b.parts > a.length / a.parts ? b : a)).parts++;
  const all = [];
  for (const { loop, at, length, parts } of sized) for (let n = 0; n < parts; n++) {
    let k = 0;
    all.push(Array.from({ length: STEPS + 1 }, (_, i) => {
      const d = ((n + i / STEPS) / parts) * length;
      while (k < loop.length - 1 && at[k + 1] < d) k++;
      const u = (d - at[k]) / (at[k + 1] - at[k] || 1), p = loop[k], q = loop[(k + 1) % loop.length];
      return [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u];
    }));
  }
  return all.slice(0, LINES).sort((a, b) => a[STEPS >> 1][0] - b[STEPS >> 1][0]); // left to right, so neighboring lines land side by side
}

export function createName(W, H, small, water, whale) {
  const view = { right: { value: new THREE.Vector3() }, up: { value: new THREE.Vector3() }, ahead: { value: new THREE.Vector3() }, dist: { value: 30 } };
  const uniforms = { ...water, ...view, history: whale.history, pixel: { value: new THREE.Vector2(2 / W, 2 / H) } };
  const lines = new THREE.BufferGeometry(), specks = new THREE.BufferGeometry(), trash = [lines, specks];
  const count = small ? 3600 : 9000;
  const add = (Kind, geometry, vertexShader, fragmentShader, order) => {
    const material = new THREE.ShaderMaterial({ uniforms, vertexShader: COMMON + SWIM + FLY + vertexShader, fragmentShader: COMMON + fragmentShader,
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const mesh = new Kind(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    trash.push(material);
    whale.group.add(mesh); // so its starting points move with the whale
    return mesh;
  };

  // The lines, as ribbons that keep the same width on screen.
  const ribbons = add(THREE.Mesh, lines, /* glsl */ `
    attribute vec3 later; attribute vec4 to, info; uniform vec2 pixel; uniform sampler2D history; varying float side, power; varying vec3 tint;
    void main() {
      float along = info.x, id = info.y, late = 0.05 * hash1(id), k = progress(along, late), turn = 3.14159 * (1.0 + info.w);
      float wide = 4.5 + 1.5 * hash1(id + 0.7);
      vec4 a = projectionMatrix * viewMatrix * vec4(fly(position, vec4(0.0), to.xy, k, turn, wide), 1.0);
      vec4 b = projectionMatrix * viewMatrix * vec4(fly(later, vec4(0.0), to.zw, progress(along + ${(0.94 / STEPS).toFixed(5)}, late), turn, wide), 1.0);
      vec2 way = normalize((b.xy / b.w - a.xy / a.w) / pixel + 1e-5);
      side = info.z; a.xy += vec2(-way.y, way.x) * side * pixel * 1.5 * a.w;
      vec4 price = texture2D(history, vec2(0.5, (id + 0.5) / ${LINES}.0));
      vec3 move = price.g > 0.75 ? ${whale.UP} : price.g < 0.25 ? ${whale.DOWN} : ICE;
      float flying = sin(k * 3.14159);
      tint = mix(mix(ICE, FROST, 0.25 + 0.6 * k), move, 0.5 * flying * flying * step(0.55, hash1(id + 0.3))); // some still carry their ticker's color
      power = smoothstep(0.0, 0.05, k) * (0.5 + 0.4 * k) * (1.0 - smoothstep(${(TIMES.READY - 0.35).toFixed(2)}, ${(TIMES.READY + 0.02).toFixed(2)}, time));
      gl_Position = a;
    }`, /* glsl */ `varying float side, power; varying vec3 tint;
    void main() { gl_FragColor = vec4(tint * power * (1.0 - side * side), 1.0); }`, 9);

  // The particles. A few drift up out of the finished letters, like bubbles.
  const dust = add(THREE.Points, specks, /* glsl */ `
    uniform float scale; attribute vec4 skin; attribute vec3 to; attribute float seed; varying float power;
    void main() {
      float along = clamp(0.42 - position.x, 0.0, 1.0), k = progress(along, 0.1 * seed), stay = step(0.94, seed), after = max(0.0, time - ${TIMES.READY.toFixed(2)} + 0.2);
      vec3 p = fly(position, skin, to.xy, k, 3.14159 * (1.0 + to.z) + (seed - 0.5) * 1.6, 3.0 + 6.0 * fract(seed * 17.0));
      p += stay * vec3(0.5 * sin(time * 1.3 + seed * 400.0), 1.0, 0.0) * after * (0.5 + 1.2 * fract(seed * 91.0));
      vec4 v = viewMatrix * vec4(p, 1.0);
      power = smoothstep(0.0, 0.06, k) * mix(0.75, 0.5, k) * mix(1.0 - smoothstep(-0.12, 0.05, after - 0.2), 0.9 * (1.0 - smoothstep(0.8, 2.2, after)), stay);
      gl_PointSize = clamp(mix(0.16, 0.1, k) * scale / max(1.0, -v.z), 1.5, 9.0);
      gl_Position = projectionMatrix * v;
    }`, /* glsl */ `varying float power;
    void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(mix(ICE, FROST, 0.6) * exp(-d * d * 4.0) * power, 1.0); }`, 9);
  ribbons.visible = dust.visible = false;
  let ready = false;

  return {
    // Works out where every line and particle has to land. Once, when the font is ready.
    set(title, dpr, camera) {
      const tall = 1 / camera.projectionMatrix.elements[5], wide = 1 / camera.projectionMatrix.elements[0];
      const aim = ([x, y]) => [((x / W) * 2 - 1) * wide, (1 - (y / H) * 2) * tall];
      const position = [], later = [], to = [], info = [], index = [];
      // The whale dives nose down, so its belly's lines go to the left of the name and its back's to
      // the right. That way the current fans out instead of tangling.
      const order = Array.from({ length: LINES }, (_, id) => id).sort((a, b) => Math.sin(((a + 0.5) / LINES) * Math.PI * 2) - Math.sin(((b + 0.5) / LINES) * Math.PI * 2));
      strands(outlines(title, dpr)).forEach((strand, n) => {
        const id = order[n], v = (id + 0.5) / LINES, at = (i) => 0.02 + 0.94 * (i / STEPS);
        strand.forEach((point, i) => {
          const last = i === STEPS, [x, y] = aim(point), [x2, y2] = aim(last ? strand[i - 1] : strand[i + 1]);
          for (const side of [-1, 1]) {
            position.push(...bodyAt(at(i), v)); later.push(...bodyAt(at(i + 1), v));
            to.push(x, y, last ? 2 * x - x2 : x2, last ? 2 * y - y2 : y2); info.push(at(i), id, side, n / LINES);
          }
          if (!last) { const k = (n * (STEPS + 1) + i) * 2; index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
        });
      });
      for (const [name, values, n] of [["position", position, 3], ["later", later, 3], ["to", to, 4], ["info", info, 4]]) lines.setAttribute(name, new THREE.Float32BufferAttribute(values, n));
      lines.setIndex(index);

      const from = [], skin = [], land = [], seed = [], pick = (i, n) => ((i * n) % 1);
      const { position: spots, skin: skins, length } = whale.points;
      for (let i = 0; i < count; i++) {
        const k = Math.floor(pick(i, 0.61803398875) * length), p = title.inside[Math.floor(pick(i, 0.75487766625) * title.inside.length)];
        from.push(...spots.slice(k * 3, k * 3 + 3)); skin.push(...skins.slice(k * 4, k * 4 + 4));
        land.push(...aim([p[0] + pick(i, 0.569840291), p[1] + pick(i, 0.8191725)]), p[0] / W); seed.push(pick(i, 0.35417233));
      }
      for (const [name, values, n] of [["position", from, 3], ["skin", skin, 4], ["to", land, 3], ["seed", seed, 1]]) specks.setAttribute(name, new THREE.Float32BufferAttribute(values, n));
      ready = true;
    },
    // The letters stand upright, facing the camera, `distance` away.
    update(t, camera, distance) {
      ribbons.visible = ready && t > PEEL && t < TIMES.READY + 0.1;
      dust.visible = ready && t > PEEL && t < TIMES.END;
      view.dist.value = distance;
      camera.matrixWorld.extractBasis(view.right.value, view.up.value, view.ahead.value);
      view.ahead.value.negate();
    },
    warm() { ribbons.visible = dust.visible = ready; }, // drawn once unseen, before it is needed
    dispose() { for (const x of trash) x.dispose(); },
  };
}
