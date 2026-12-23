// Scene 2: Lower Manhattan. x runs east, z runs south, y is up. Wall Street is the line
// z = 0, from Trinity Church at its head (x = -190) down to the East River, and the
// droplet lands on it at (0, 0, 0). It's a compressed, stylized map, not a survey.
//
// Real data: 15 districts are the site's 15 sections, tinted by how many of their tickers
// are up or down. Each ticker also gets its own tower near Wall Street: tinted by its
// change, a little taller for a bigger market value, with its name on the roof.

import { THREE, COMMON, UP, DOWN, labelOf, signOf, screenPass } from "./shared.js";
import { createSplash, HIT } from "./splash.js";
import { ramp, smooth } from "../intro.js";
import { formatChange } from "../format.js";

const BX = 70, BZ = 58;                 // size of a street block
const WTC = [-318, -290];               // One World Trade Center
const CHURCH = -190;

// The shoreline: west (Hudson) and east (East River) edges for any z. North is negative z.
// The same formulas are in the ground shader below.
const shore = (z) => {
  const s = Math.sqrt(Math.max(0, 1 - (Math.max(0, z) / 440) ** 2)), n = Math.max(0, -z);
  return [-60 - 390 * s - 0.05 * n, -60 + 480 * s + 0.4 * n];
};
// Streets away from Wall Street bend a little, so the map isn't a chessboard.
const bend = (z) => 62 * Math.sin(Math.max(Math.abs(z) - 60, 0) * 0.0042) * Math.sign(z);

const PLACE = /* glsl */ `
  uniform vec3 eye;
  vec3 skyAt(vec3 dir) { return mix(TEAL * 0.75 + ICE * 0.045, NAVY * 0.3, smoothstep(-0.02, 0.55, dir.y)); }
  // Haze: thicker near the ground and with distance, and it ends in the sky's own color.
  vec3 haze(vec3 c, vec3 p) {
    float d = distance(p, eye), low = exp(-max(p.y, 0.0) / 190.0);
    float f = 1.0 - exp(-pow(d * (0.00024 + 0.0003 * low), 1.35));
    return mix(c, skyAt(vec3(0.0, 0.03, 0.0)) * (0.55 + 0.45 * low), f);
  }
`;

const FACADE = /* glsl */ `
  varying vec3 vWorld, vNormal, vTint; varying vec2 vUv; varying vec3 vSize; varying vec4 vInfo;
  // One layer of windows. When windows get smaller than a pixel, bigger groups of them
  // take over, so distant towers sparkle instead of flickering.
  vec3 windows(vec2 uv, vec2 cell, float seed, float lit, float close) {
    vec2 g = uv / cell, id = floor(g), f = fract(g), aa = clamp(fwidth(g), 0.015, 0.6);
    float run = noise2(vec2(id.x * 0.22 + seed, id.y * 7.0)), pick = hash2(id + seed * 17.0); // lit offices come in runs along a floor
    float on = step(1.0 - lit * (0.15 + 1.7 * run), pick);
    vec2 gap = vec2(0.17, 0.2), m = smoothstep(gap - aa * 0.5, gap + aa * 0.5, f) * smoothstep(gap - aa * 0.5, gap + aa * 0.5, 1.0 - f);
    float hole = m.x * m.y, bar = 1.0 - close * 0.8 * (1.0 - smoothstep(0.02, 0.02 + aa.x, abs(f.x - 0.5)));
    // Up close, a room: a bright ceiling, a darker floor, and blinds pulled to different heights.
    float room = mix(0.75, 0.16 + 1.0 * smoothstep(0.25, 0.85, f.y) * (0.75 + 0.5 * noise2(f * vec2(5.0, 2.0) + id * 9.0)), close);
    room *= mix(1.0, mix(0.35, 1.0, step(f.y, 0.45 + 0.6 * hash2(id + 5.0))), close);
    vec3 light = mix(ICE * 0.85, mix(ICE, FROST, 0.72) * 1.15, hash2(id + 31.0));
    light = mix(light, vTint * 1.1 + 0.05, step(1.0 - 0.1 * vInfo.z, hash2(id + 77.0)));         // a few windows carry the data's color
    return light * on * hole * bar * room * (0.25 + 0.9 * hash2(id * 1.7 + seed));
  }
  void main() {
    float seed = vInfo.x, lit = vInfo.y, d = distance(eye, vWorld), core = exp(-dot(vWorld.xz, vWorld.xz) / 160000.0);
    vec3 c = NAVY * 0.05;
    if (vNormal.y > 0.5) {
      vec2 e = min(vUv, vSize.xz - vUv);
      float w = max(0.3, fwidth(vUv.x) * 1.1), plant = step(0.62, noise2(floor(vUv / 5.0) + seed)); // rooftop machinery
      c += (ICE * 0.14 + vTint * 0.3 * vInfo.z) * (1.0 - smoothstep(0.0, w * 1.4, min(e.x, e.y))) * vInfo.w;
      c += TEAL * (0.05 + 0.14 * plant) + (ICE * 0.10 + TEAL * 0.3) * core * exp(-vWorld.y / 60.0);
      vec2 g = fract(vUv / 13.0) - 0.5; float w2 = max(0.5, fwidth(vUv.x) * 0.9);
      c += FROST * 0.9 * step(0.8, hash2(floor(vUv / 13.0) + seed)) * (1.0 - smoothstep(0.0, w2, length(g * 13.0)));  // a few roof lights
    } else {
      float px = max(fwidth(vUv.x) / 1.75, fwidth(vUv.y) / 3.5), lod = max(0.0, log2(px * 1.7 + 1e-4)), l0 = floor(lod);
      vec2 cell = vec2(1.75, 3.5); float close = 1.0 - smoothstep(0.05, 0.22, px);
      vec3 light = mix(windows(vUv, cell * exp2(l0), seed + l0, lit, close), windows(vUv, cell * exp2(l0 + 1.0), seed + l0 + 1.0, lit, close), lod - l0);
      c += light * (1.0 + 0.95 * lod) * mix(0.18, 1.0, smoothstep(8.0, 70.0, d));               // never a glaring pane right by the lens
      // Stone piers between the window columns, catching light from the street far below.
      float bay = abs(fract(vUv.x / 7.0) - 0.5) * 7.0, soften = fwidth(vUv.x), pier = smoothstep(3.22 - soften, 3.22 + soften, bay) * close;
      float street = exp(-vWorld.y / 15.0), high = exp(-vWorld.y / 60.0);
      float lines = abs(fract(vUv.y / 3.5) - 0.06) * 3.5, soft2 = fwidth(vUv.y);
      float grain = 0.7 + 0.6 * noise2(vUv * vec2(2.2, 0.35) + seed) * close;                     // weathered stone
      c += (TEAL * 0.55 + ICE * 0.14) * street * (0.25 + 0.55 * pier) * grain + TEAL * 0.12 * high * (0.35 + pier) * grain;
      c += ICE * 0.03 * close * (1.0 - smoothstep(0.09 - soft2, 0.09 + soft2, lines));   // floor lines
      // Fine lit corners, and a crown that glows softly in the building's data color.
      float w = max(0.12, fwidth(vUv.x) * 1.0), side = min(vUv.x, vSize.x - vUv.x);
      c += ICE * 0.3 * (1.0 - smoothstep(0.0, w * 1.5, side)) * clamp(0.35 / w, 0.0, 1.0);
      c += (vTint * 0.17 * vInfo.z + ICE * 0.05) * vInfo.w * exp(-(vSize.y - vUv.y) / 5.0) * mix(0.3, 1.0, smoothstep(60.0, 260.0, d));
      c += NAVY * 0.10 * max(0.0, dot(vNormal, normalize(vec3(0.5, 0.2, 0.6))));                 // a little moonlight, for shape
    }
    gl_FragColor = vec4(haze(c, vWorld), 1.0);
  }
`;

// eyeAt(t): where the camera is at any time, to work out which rooftops it can really see.
export function createCity(renderer, W, H, dpr, small, eyeAt) {
  const eye = { value: new THREE.Vector3() }, time = { value: 0 };
  const ripple = { value: -1 }, blurry = { value: 0 }; // time since the splash, and how out of focus the far lights are
  const calm = { value: 1 }; // the lamps die down as the lens nears the water, so they don't fight with the crown
  const scene = new THREE.Scene(), mirrored = new THREE.Scene(); // mirrored: what the wet street reflects
  const solid = new THREE.Group();
  const trash = [];
  const material = (vertexShader, fragmentShader, uniforms = {}, options = {}) => {
    const m = new THREE.ShaderMaterial({ vertexShader, fragmentShader: COMMON + PLACE + fragmentShader, uniforms: { eye, time, ...uniforms }, ...options });
    trash.push(m);
    return m;
  };
  const add = (geometry, mat, parent = solid, order = 0) => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    trash.push(geometry);
    parent.add(mesh);
    return mesh;
  };

  // ---------- Sky ----------
  const unproject = { value: new THREE.Matrix4() };
  const sky = screenPass(PLACE + /* glsl */ `uniform mat4 unproject; uniform float time;
    void main() {
      vec4 far = unproject * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 dir = normalize(far.xyz / far.w - eye);
      vec3 c = skyAt(dir);
      if (dir.y > 0.0) { vec2 p = dir.xz / (dir.y + 0.12); c *= 0.7 + 0.6 * (0.6 * noise2(p * 1.6 + time * 0.05) + 0.4 * noise2(p * 4.1)); } // underside of the storm
      gl_FragColor = vec4(c, 1.0);
    }`, { unproject, eye, time });
  sky.renderOrder = -10;
  trash.push(sky.material);

  // ---------- Buildings: one box, drawn many times ----------
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", box.getAttribute("position"));
  geometry.setAttribute("normal", box.getAttribute("normal"));
  // Leave out the underside (the fourth face), or the street's mirror camera would only see that.
  geometry.setIndex([...box.index.array].filter((_, i) => i < 18 || i >= 24));
  const buildings = material(/* glsl */ `
    attribute vec3 at, size, tint; attribute vec4 info;
    varying vec3 vWorld, vNormal, vTint, vSize; varying vec2 vUv; varying vec4 vInfo;
    void main() {
      vec3 p = position * size, corner = p + vec3(size.x, 0.0, size.z) * 0.5;
      vWorld = at + p; vNormal = normal; vTint = tint; vInfo = info;
      vUv = abs(normal.y) > 0.5 ? corner.xz : vec2(abs(normal.x) > 0.5 ? corner.z : corner.x, p.y);
      vSize = abs(normal.x) > 0.5 ? vec3(size.z, size.y, size.x) : size;
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }`, FACADE);
  add(geometry, buildings);

  // Pointed crowns and thin masts for some of the taller towers, so the skyline isn't all flat roofs.
  const cone = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1, true).rotateY(Math.PI / 4).translate(0, 0.5, 0), crowns = new THREE.InstancedBufferGeometry();
  for (const name of ["position", "normal"]) crowns.setAttribute(name, cone.getAttribute(name));
  crowns.setIndex(cone.index);
  add(crowns, material(/* glsl */ `attribute vec3 at, size; varying vec3 vWorld, vNormal; varying float vUp, vThin;
    void main() { vWorld = at + position * size; vNormal = normal; vUp = position.y; vThin = step(size.x, 3.0); gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0); }`, /* glsl */ `
    varying vec3 vWorld, vNormal; varying float vUp, vThin;
    void main() {
      float ribs = 0.75 + 0.25 * step(0.5, fract(vUp * 9.0)), face = 0.12 + 0.88 * pow(max(0.0, dot(normalize(vNormal), normalize(vec3(0.75, 0.25, 0.45)))), 1.5);
      vec3 c = (TEAL * 0.5 + ICE * 0.06) * face * ribs + ICE * 0.22 * exp(-vUp * 14.0) + FROST * 0.8 * smoothstep(0.86, 1.0, vUp); // lit from the ledge below, with a lantern on top
      gl_FragColor = vec4(haze(mix(c, ICE * (0.1 + 0.8 * vUp * vUp * vUp), vThin), vWorld), 1.0);
    }`));

  // ---------- Landmarks: Trinity Church, the columned facade, One World Trade ----------
  // `lamp`: where a floodlight sits (height), how far it reaches, how strong it is, and
  // what it lights: 0 the church's stone, 1 the facade's stone (warmer), 2 a lit church window, 3 a lit facade window.
  const parts = { position: [], normal: [], lamp: [] };
  const put = (g, x, y, z, lamp, turn = 0) => {
    const part = (g.index ? g.toNonIndexed() : g).rotateY(turn).translate(x, y, z), n = part.getAttribute("position").count;
    parts.position.push(...part.getAttribute("position").array);
    parts.normal.push(...part.getAttribute("normal").array);
    for (let i = 0; i < n; i++) parts.lamp.push(...lamp);
  };
  const block = (w, h, d, x, y, z, lamp) => put(new THREE.BoxGeometry(w, h, d), x, y + h / 2, z, lamp);
  const spike = (r, h, x, y, z, sides, lamp) => put(new THREE.ConeGeometry(r, h, sides).toNonIndexed(), x, y + h / 2, z, lamp, Math.PI / sides);
  // Trinity: a square tower with buttresses and corner pinnacles, an octagonal spire, a low nave.
  const T = CHURCH, low = [0, 26, 4.2, 0], high = [38, 40, 5.0, 0];
  block(13, 44, 13, T, 0, 0, low);
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    block(3, 41, 3, T + sx * 6.6, 0, sz * 6.6, low);
    spike(2, 12, T + sx * 6.6, 41, sz * 6.6, 4, high);
  }
  spike(6.4, 48, T, 44, 0, 8, high);
  block(0.5, 5, 0.5, T, 91, 0, high); block(0.5, 0.5, 2.6, T, 93.4, 0, high);
  block(46, 17, 22, T - 29, 0, 0, [0, 14, 0.7, 0]);
  block(0.6, 9, 2.6, T + 6.4, 17, 0, [0, 1, 1, 2]); spike(1.8, 4, T + 5.6, 26, 0, 4, [0, 1, 1, 2]); // its tall window
  // The facade: a staircase, six tall columns with warm light behind them, a deep beam with
  // small teeth under it, and a triangular pediment. It faces the street.
  const F = -35, front = 10.5, columnLight = [7.5, 11, 4.2, 1], ends = F + 28;
  block(56, 6, 26, F, 0, front + 13.5, [0, 3.2, 1.5, 1]);
  block(57, 0.9, 27.4, F, 6, front + 13.5, [5, 2, 1.6, 1]);                                   // ledge on top of the base
  for (let i = 0; i < 6; i++) block(46, 1.15 * (i + 1), 4.6 - i * 0.7, F, 0, front - 2.1 + i * 0.35, [0, 4, 1.5, 1]);
  block(56, 30, 19, F, 7, front + 16.5, [7, 15, 0.9, 1]);
  for (let i = 0; i < 6; i++) {
    const x = F - 22.5 + i * 9, z = front + 2.6;
    put(new THREE.CylinderGeometry(1.35, 1.65, 21.4, 32), x, 19.3, z, columnLight);
    block(4.3, 0.8, 4.3, x, 6.9, z, columnLight); put(new THREE.CylinderGeometry(1.95, 2.1, 0.9, 24), x, 8.15, z, columnLight);
    put(new THREE.CylinderGeometry(2.3, 1.4, 1.5, 24), x, 30.6, z, [28, 4, 3.4, 1]); block(4.6, 0.7, 4.6, x, 31.3, z, [30, 3, 3, 1]);
    if (i < 5) block(5.6, 19, 0.3, x + 4.5, 8.4, front + 6.9, [8, 1, 1, 3]);                  // tall windows between the columns
  }
  block(56, 4.4, 8, F, 32, front + 4.4, [31, 5, 2.0, 1]);
  for (let i = 0; i < 38; i++) block(0.75, 0.8, 0.7, F - 27 + i * 1.46, 35.6, front - 0.1, [35, 2, 2.6, 1]);
  block(58, 0.8, 9.6, F, 36.4, front + 4.2, [35.5, 3, 2.2, 1]);
  const gable = new THREE.Shape([[-28, 0], [28, 0], [0, 10.5]].map(([x, y]) => new THREE.Vector2(x, y)));
  put(new THREE.ExtrudeGeometry(gable, { depth: 7, bevelEnabled: false }), F, 37.2, front + 0.9, [37, 6, 2.4, 1]);
  // The side wall we pass: flat pilasters and two warm lanterns, so it isn't a blank slab.
  for (let i = 0; i < 5; i++) block(0.7, 5.2, 1.5, ends + 0.2, 0.4, front + 2 + i * 5.6, [0, 3.2, 2.0, 1]);
  for (let i = 0; i < 2; i++) block(0.5, 1.1, 0.5, ends + 0.6, 3.1, front + 4.8 + i * 11.2, [0, 1, 1, 3]);

  const stone = new THREE.BufferGeometry();
  for (const [name, values] of Object.entries(parts)) stone.setAttribute(name, new THREE.Float32BufferAttribute(values, name === "lamp" ? 4 : 3));
  add(stone, material(/* glsl */ `
    attribute vec4 lamp; varying vec3 vWorld, vNormal; varying vec4 vLamp;
    void main() { vWorld = position; vNormal = normal; vLamp = lamp; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`, /* glsl */ `
    varying vec3 vWorld, vNormal; varying vec4 vLamp;
    // Stone blocks: raised in the middle, with dark, worn joints between them.
    float blocks(vec2 p, vec2 size, out float id) {
      p.x += step(0.5, fract(p.y / size.y * 0.5)) * size.x * 0.5;
      vec2 g = p / size, f = abs(fract(g) - 0.5) * size, w = max(fwidth(p), vec2(0.02)); id = hash2(floor(g));
      vec2 e = smoothstep(vec2(0.0), vec2(0.07) + w, size * 0.5 - f);
      return mix(0.5 + 0.5 * e.x * e.y, 0.95, clamp(max(w.x / size.x, w.y / size.y) * 3.0, 0.0, 1.0)); // far away, joints blend into the stone
    }
    void main() {
      vec3 n = normalize(vNormal), toEye = normalize(eye - vWorld);
      float facade = step(0.5, vLamp.w) * step(vLamp.w, 1.5), id;
      vec2 wall = abs(n.y) > 0.7 ? vWorld.xz : vec2(abs(n.x) > abs(n.z) ? vWorld.z : vWorld.x, vWorld.y);
      bool round = abs(n.x * n.z) > 0.02 && abs(n.y) < 0.2;
      // Texture: joints, stains running down with the rain, and fine grain.
      float joint = round ? 1.0 : blocks(wall, facade > 0.5 ? vec2(2.7, 1.2) : vec2(3.0, 1.5), id);
      float stain = 0.62 + 0.5 * noise2(vec2(wall.x * 1.3, wall.y * 0.16)) * (0.6 + 0.6 * noise2(wall * 0.6));
      float grain = 0.86 + 0.28 * noise2(wall * 7.0), stone = joint * stain * grain * (round ? 1.0 : 0.88 + 0.2 * id);
      float flute = round ? 0.32 + 0.68 * pow(0.5 + 0.5 * cos(atan(n.z, n.x + 1e-4) * 20.0), 0.7) : 1.0; // grooves in the columns
      // Floodlights at the foot of each part: bright pools that die away quickly going up.
      float up = max(0.0, vWorld.y - vLamp.x), flood = exp(-up / vLamp.y) * vLamp.z;
      float pools = mix(1.0, 0.35 + 1.0 * pow(0.5 + 0.5 * cos(wall.x * 6.2832 / 5.6 + 1.2), 2.0), facade * (round ? 0.0 : 1.0) * exp(-up / 9.0));
      float facing = 0.1 + 0.9 * max(0.0, dot(n, normalize(vec3(0.42, -0.2, -0.88))));
      vec3 lampColor = mix(mix(ICE, FROST, 0.4), vec3(1.0, 0.7, 0.42), facade * 0.72);
      vec3 c = lampColor * flood * pools * facing * flute * stone * 0.27 + (NAVY * 0.16 + TEAL * 0.05) * stone;
      c += ICE * 0.09 * pow(1.0 - max(0.0, dot(n, toEye)), 3.0) * joint;                       // wet edges catch the sky
      if (vLamp.w > 1.5) c = mix(ICE, FROST, 0.6) * 0.75;
      if (vLamp.w > 2.5) { // a glowing window: panes, brighter toward the floor
        vec2 pane = abs(fract(vec2(wall.x / 1.4, vWorld.y / 2.4)) - 0.5);
        c = vec3(1.0, 0.72, 0.44) * (0.28 + 0.75 * exp(-up / 7.0)) * (1.0 - 0.75 * step(0.44, max(pane.x, pane.y)));
      }
      gl_FragColor = vec4(haze(c, vWorld), 1.0);
    }`));

  // Floodlit mist behind the church, so the spire stands out at the end of the street.
  add(new THREE.PlaneGeometry(190, 230).rotateY(Math.PI / 2).translate(T - 62, 58, 0), material(`varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`, `varying vec2 vUv;
    void main() { vec2 p = (vUv - vec2(0.5, 0.36)) * vec2(2.0, 1.7); float g = max(0.0, 1.0 - length(p)); gl_FragColor = vec4((ICE * 0.3 + TEAL * 0.5) * g * g * smoothstep(420.0, 160.0, eye.y), 1.0); }`,
  {}, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), solid, 4);

  // One World Trade: a square base that twists into a square turned 45 degrees, so its
  // sides are eight tall triangles. `edge` lets the shader light up the real edges.
  const tower = { position: [], edge: [] }, b = 23, top = 330, r = 16.3 * Math.SQRT2;
  const base = [[-b, -b], [b, -b], [b, b], [-b, b]], roof = [[0, -r], [r, 0], [0, r], [-r, 0]];
  const tri = (...points) => points.forEach((p, i) => { tower.position.push(p[0] + WTC[0], p[1], p[2] + WTC[1]); tower.edge.push(+(i === 0), +(i === 1), +(i === 2)); });
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4, at = ([x, z], y) => [x, y, z];
    tri(at(base[j], 30), at(base[i], 30), at(roof[i], top));
    tri(at(roof[i], top), at(roof[j], top), at(base[j], 30));
    tri(at(base[j], 0), at(base[i], 0), at(base[i], 30)); tri(at(base[i], 30), at(base[j], 30), at(base[j], 0));
  }
  const glass = new THREE.BufferGeometry();
  glass.setAttribute("position", new THREE.Float32BufferAttribute(tower.position, 3));
  glass.setAttribute("edge", new THREE.Float32BufferAttribute(tower.edge, 3));
  add(glass, material(/* glsl */ `attribute vec3 edge; varying vec3 vWorld, vEdge;
    void main() { vWorld = position; vEdge = edge; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`, /* glsl */ `
    varying vec3 vWorld, vEdge;
    void main() {
      vec3 e = vEdge / max(fwidth(vEdge), 1e-5);
      float line = 1.0 - smoothstep(0.6, 2.2, min(e.x, min(e.y, e.z)));
      vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
      float floors = 0.5 + 0.5 * hash2(vec2(floor(vWorld.y / 5.0), floor(dot(vWorld.xz, vec2(0.21, 0.17)))));
      vec2 pane = floor(vec2(dot(vWorld.xz, vec2(0.7, 0.7)) / 3.0, vWorld.y / 5.0));
      vec3 c = mix(TEAL * 0.35, ICE * 0.5, 0.5 + 0.5 * n.x) * floors * (0.3 + 0.9 * vWorld.y / 330.0) + ICE * line * 0.45;
      c += FROST * 0.55 * step(0.72, hash2(pane));
      c += FROST * 1.2 * exp(-abs(vWorld.y - 326.0) / 3.0);
      gl_FragColor = vec4(haze(c, vWorld), 1.0);
    }`, {}, { side: THREE.DoubleSide }));

  // ---------- Points of light: far shores, the Brooklyn Bridge, street lamps, the tower's mast ----------
  const lights = [], rnd = generator(11);
  for (let i = 0; i < (small ? 500 : 1300); i++) {
    const z = -1500 + rnd() * 2700, west = rnd() < 0.45;
    lights.push(west ? -1050 - rnd() ** 2 * 900 : shore(z)[1] + 420 + rnd() ** 2 * 1000, 4 + rnd() ** 3 * 70, z, 5, 0.25 + 0.5 * rnd());
  }
  for (let i = 0; i <= 90; i++) { // the bridge's deck, and its cables hanging between two towers
    const k = i / 90, x = 470 + k * 520, z = -240 + k * 150, u = (k - 0.22) / 0.56, sag = u > 0 && u < 1 ? 58 * (2 * u - 1) ** 2 + 6 : Math.max(0, 64 - (u <= 0 ? -u : u - 1) * 150);
    lights.push(x, 24, z, 2.6, 0.9, x, 26 + sag, z, 2, 0.6);
  }
  for (let i = 0; i < (small ? 10 : 22); i++) { // boats, each a short row of lights with a faint wake; half of them in the harbor off the tip
    const a = 0.25 + rnd() * 2.6, far = 540 + rnd() * 520, harbor = i % 2, up = -700 + rnd() * 700;
    const z = harbor ? Math.sin(a) * far : up, x = harbor ? -60 + Math.cos(a) * far : i % 4 ? shore(up)[1] + 80 + rnd() * 250 : shore(up)[0] - 90 - rnd() * 300, way = rnd() < 0.5 ? -1 : 1;
    for (let k = 0; k < 4; k++) lights.push(x + k * 0.8, 3, z + way * k * 5, 9, 4);
    lights.push(x + 1.2, 4, z + way * 8, 34, 0.5); // a soft pool of light around it
    for (let k = 1; k < 9; k++) lights.push(x - k * 1.4, 1, z - way * k * 9, 6, 0.9 / k);
  }
  for (let y = 334; y < 424; y += 6) lights.push(WTC[0], y, WTC[1], 3.4, 1.1);
  for (let x = -130; x < 420; x += 19) for (const side of [-1, 1]) if (Math.abs(x) > 8) lights.push(x, 5.4, side * 6.8, 0.8, 2.6);
  const dots = new THREE.BufferGeometry(), dotData = new THREE.InterleavedBuffer(new Float32Array(lights), 5);
  dots.setAttribute("position", new THREE.InterleavedBufferAttribute(dotData, 3, 0));
  dots.setAttribute("look", new THREE.InterleavedBufferAttribute(dotData, 2, 3));
  const lamps = new THREE.Points(dots, material(/* glsl */ `attribute vec2 look; uniform float scale, blurry, calm; varying vec3 vWorld; varying float power;
    void main() {
      vWorld = position; vec4 p = viewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p;
      float size = look.x * scale / max(1.0, -p.z); float disc = blurry * scale * 0.045 * smoothstep(8.0, 60.0, -p.z);   // out of focus: a wide, even disc
      gl_PointSize = clamp(size + disc, 1.6, 120.0); 
      // The same light spread over a wider disc is dimmer. Distant lamps, which overlap, fade most.
      power = look.y * min(1.0, size / 1.6 + 0.25) * mix(1.0, (0.12 * smoothstep(95.0, 15.0, -p.z) + 0.003) * calm, blurry);
      if (blurry > 0.0) { vec4 near = projectionMatrix * vec4(p.xyz * 0.72, 1.0); gl_Position.z = near.z / near.w * gl_Position.w; } // so walls don't cut the discs
    }`, /* glsl */ `uniform float blurry; varying vec3 vWorld; varying float power;
    void main() {
      float d = length(gl_PointCoord - 0.5) * 2.0, glow = mix(exp(-d * d * 7.0) - 0.001, (0.55 + 0.45 * d * d) * (1.0 - smoothstep(0.88, 1.0, d)), blurry);
      if (d > 1.0) discard;
      gl_FragColor = vec4(mix(ICE, FROST, 0.5) * glow * power * exp(-distance(vWorld, eye) / 1500.0), 1.0);
    }`, { scale: { value: 1 }, blurry, calm }, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  lamps.frustumCulled = false;
  lamps.renderOrder = 5;
  trash.push(dots);
  solid.add(lamps);

  // ---------- The flag, on a pole over the street ----------
  add(new THREE.PlaneGeometry(1, 1, 36, 20), material(/* glsl */ `uniform float time; varying vec2 vUv; varying vec3 vWorld; varying float fold;
    void main() {
      vUv = uv;
      float free = 1.0 - uv.y, wave = sin(uv.x * 5.0 + free * 3.0 - time * 3.4) * 0.6 + sin(uv.x * 9.0 - time * 4.6 + free * 2.0) * 0.25;
      fold = cos(uv.x * 5.0 + free * 3.0 - time * 3.4);
      vWorld = vec3(-24.0 + wave * (0.25 + free * 1.3), 9.0 + uv.y * 13.0 + (0.5 - uv.x) * 1.0, 9.6 - uv.x * 7.6);
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }`, /* glsl */ `uniform float blurry; varying vec2 vUv; varying vec3 vWorld; varying float fold;
    void main() {
      // Hung from above, so the stripes run downward and the blue field is at the top left.
      vec2 p = vUv; float stripe = step(0.5, fract(p.x * 6.5));
      vec3 c = mix(vec3(0.2, 0.03, 0.045), vec3(0.4, 0.46, 0.5), stripe);        // muted, so the red never reads as "down"
      if (p.x < 0.538 && p.y > 0.6) {
        vec2 g = vec2(p.x / 0.538 * 5.0, (p.y - 0.6) / 0.4 * 6.0); g.x += 0.5 * mod(floor(g.y), 2.0);
        c = mix(vec3(0.012, 0.03, 0.09), vec3(0.45, 0.52, 0.56), 1.0 - smoothstep(0.1, 0.2, length(fract(g) - 0.5)));
      }
      c *= (1.0 - 0.6 * blurry) * (0.55 + 0.3 * fold) * (0.3 + 0.6 * (1.0 - p.y));
      gl_FragColor = vec4(haze(c * 1.05, vWorld), 1.0);
    }`, { blurry }, { side: THREE.DoubleSide }));

  // ---------- Ground: rivers, streets, and Wall Street's wet surface ----------
  const reflection = new THREE.WebGLRenderTarget(Math.ceil(W * dpr / 3), Math.ceil(H * dpr / 3), { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); // with smaller copies, for soft reflections
  trash.push(reflection);
  const wet = { value: 0 }, screen = { value: new THREE.Vector2(W * dpr, H * dpr) };
  add(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), material(/* glsl */ `varying vec3 vWorld;
    void main() { vWorld = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`, /* glsl */ `
    uniform sampler2D mirror; uniform vec2 screen; uniform float wet, time, ripple; varying vec3 vWorld;
    float street(float v, float size, float halfWidth) { float d = abs(fract(v / size + 0.5) - 0.5) * size, w = fwidth(v); return (1.0 - smoothstep(halfWidth - w, halfWidth + w, d)) * min(1.0, halfWidth * 1.6 / w); }
    void main() {
      vec2 p = vWorld.xz; float south = max(p.y, 0.0), north = max(-p.y, 0.0), s = sqrt(max(0.0, 1.0 - pow(south / 440.0, 2.0)));
      float inside = p.y > 440.0 ? -200.0 : min(p.x + 60.0 + 390.0 * s + 0.05 * north, -60.0 + 480.0 * s + 0.4 * north - p.x); // distance in from the shore
      // Around the island's rounded tip, measure outward from the middle instead of straight across.
      vec2 tip = vec2((p.x + 60.0) / (p.x > -60.0 ? 480.0 : 390.0), south / 440.0);
      if (p.y > 0.0) inside = (1.0 - length(tip)) * 430.0;
      vec3 dir = normalize(vWorld - eye), c;
      if (inside < 0.0) {
        // Rivers: almost black, catching long broken streaks of the city's light near the shore.
        float ripple = noise2(p * vec2(0.035, 0.35)) * noise2(p * vec2(0.11, 0.9) + time * 0.6);
        c = mix(NAVY * 0.3, skyAt(reflect(dir, vec3(0, 1, 0))) * 0.7, 0.16 + 0.5 * pow(1.0 - abs(dir.y), 4.0));
        c += (ICE * 0.5 + TEAL) * ripple * (exp(inside / 95.0) * 0.9 + 0.16);
        // Finger piers all along the shore, each with a string of lights around its edge.
        float berth = (p.y > 0.0 ? atan(tip.y, tip.x) * 430.0 : p.y) / 38.0, slot = abs(fract(berth) - 0.5) * 38.0, longest = 30.0 + 26.0 * hash2(vec2(floor(berth), 3.0));
        float pier = min(7.5 - slot, inside + longest) * step(0.25, hash2(vec2(floor(berth), 8.0))), w4 = max(1.0, fwidth(p.x));
        if (pier > 0.0) c = TEAL * 0.2 + ICE * 0.42 * (1.0 - smoothstep(0.0, w4 * 1.4, pier));
        c += ICE * 0.35 * exp(-abs(inside) / 5.0);                                                  // the lit waterfront
      } else {
        float a = max(abs(p.y) - 60.0, 0.0), gx = p.x - 62.0 * sin(a * 0.0042) * sign(p.y);
        float roads = max(street(gx, ${BX}.0, 6.0), street(p.y, ${BZ}.0, 6.0));
        float traffic = 0.45 + 0.9 * noise2(vec2(gx, p.y) * 0.07 + vec2(time * 1.2, -time));
        float core = exp(-dot(p, p) / 130000.0), far = smoothstep(120.0, 420.0, eye.y);
        vec2 lane = vec2(gx, p.y) / 6.5, spot = floor(lane); float w3 = max(0.09, fwidth(p.x) / 6.5);
        float cars = step(0.62, hash2(spot + 3.0)) * (1.0 - smoothstep(w3 * 0.5, w3 * 1.5, length(fract(lane) - 0.3 - 0.4 * vec2(hash2(spot), hash2(spot + 9.0))))) * far; // headlights, as sparks
        // The same dark, wet asphalt from every height: only a faint sheen, never a lit-up road.
        c = NAVY * 0.1 + (TEAL * 0.17 + ICE * 0.012) * roads * traffic * smoothstep(0.0, 40.0, inside) * (0.6 + 0.4 * core);
        c += mix(ICE, FROST, 0.5) * roads * cars * (0.3 + 0.7 * core);
        // Close up: dark asphalt, wet everywhere, with still puddles.
        if (wet > 0.0) {
          float puddle = smoothstep(0.42, 0.6, noise2(p * 0.21 + 3.0) * 0.65 + noise2(p * 0.9) * 0.35);
          puddle = max(puddle, 1.0 - smoothstep(6.5, 9.0, length(p * vec2(0.72, 1.25)) + noise2(p * 0.8) * 1.6)); // the one the droplet hits
          float rough = (1.0 - puddle) * 0.9 + 0.06, near = 1.0 / (1.0 + distance(eye, vWorld) * 0.05);
          vec2 uv = gl_FragCoord.xy / screen; uv.y = 1.0 - uv.y;
          uv += (vec2(noise2(p * 2.3 + time * 0.5), noise2(p * 2.3 + 40.0)) - 0.5) * vec2(0.02, 0.07) * (0.15 + rough) * near;
          // Rings spreading from the splash tilt the surface, so the reflected lights wobble.
          float rings = 0.0, reach = length(p);
          if (ripple > 0.0) {
            float edge = 0.5 + ripple * 5.2;
            rings = sin((reach - ripple * 5.2) * 5.5) * exp(-pow((reach - edge * 0.62) / (0.35 + edge * 0.42), 2.0)) * exp(-ripple * 0.9);
            vec2 away = p / max(reach, 0.01);
            uv += vec2(away.y * -0.05, 0.085 * away.x + 0.03) * rings;
          }
          vec3 r = vec3(0.0);
          for (int i = 0; i < 6; i++) r += texture2D(mirror, uv + vec2(0.0, (float(i) - 1.5) * 0.028 * rough), 3.0 * smoothstep(0.55, 0.85, ripple)).rgb; // wet asphalt smears light downward
          r /= 6.0;
          float shine = 0.16 + 0.84 * pow(1.0 - max(0.0, -dir.y), 4.0);
          vec3 asphalt = NAVY * 0.1 + TEAL * 0.07 * noise2(p * 7.0) + ICE * 0.02 * exp(-abs(abs(p.y) - 7.4) / 1.2);
          c = mix(c, asphalt + r * shine * mix(0.55, 1.05, puddle) + (ICE * 0.5 + TEAL * 0.2) * pow(max(0.0, rings), 5.0) * puddle, wet);
        }
      }
      gl_FragColor = vec4(haze(c, vWorld), 1.0);
    }`, { mirror: { value: reflection.texture }, screen, wet, ripple }), scene);
  const splash = createSplash(small, { mirror: { value: reflection.texture }, screen, eye });
  scene.add(splash.group);

  // ---------- Rain: thin streaks in a box that travels with the camera ----------
  const drops = small ? 420 : 1100, rainGeometry = new THREE.InstancedBufferGeometry(), plane = new THREE.PlaneGeometry(1, 1);
  rainGeometry.setAttribute("position", plane.getAttribute("position"));
  rainGeometry.setIndex(plane.index);
  rainGeometry.setAttribute("seed", new THREE.InstancedBufferAttribute(Float32Array.from({ length: drops * 3 }, rnd), 3));
  rainGeometry.instanceCount = drops;
  const rainPower = { value: 0 }, rainLength = { value: 2 };
  const rain = add(rainGeometry, material(/* glsl */ `attribute vec3 seed; uniform vec3 eye; uniform float time, len; varying float side, fade;
    const vec3 BOX = vec3(70.0, 60.0, 70.0);
    void main() {
      vec3 p = mod(seed * BOX - vec3(time * 3.0, time * 62.0, 0.0) - eye, BOX) - BOX * 0.5 + eye;
      vec4 a = viewMatrix * vec4(p, 1.0), b = viewMatrix * vec4(p + vec3(0.05, 1.0, 0.0) * len, 1.0);
      vec2 along = normalize(b.xy / min(b.z, -0.1) - a.xy / min(a.z, -0.1) + 1e-5);
      vec4 v = mix(a, b, position.y + 0.5);
      v.xy += vec2(-along.y, along.x) * position.x * (0.016 + 0.0009 * -v.z);
      side = position.x * 2.0; fade = smoothstep(1.5, 7.0, -a.z) * (1.0 - smoothstep(18.0, 36.0, -a.z)) * smoothstep(0.0, 0.6, p.y) * (0.4 + 0.6 * seed.x);
      gl_Position = a.z > -0.6 || b.z > -0.6 ? vec4(0.0, 0.0, 9.0, 1.0) : projectionMatrix * v;
    }`, /* glsl */ `uniform float power; varying float side, fade;
    void main() { gl_FragColor = vec4(mix(ICE, FROST, 0.3) * power * fade * (1.0 - side * side), 1.0); }`,
  { power: rainPower, len: rainLength }, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), scene, 6);

  // ---------- Rooftop labels ----------
  const sheet = document.createElement("canvas");
  sheet.width = sheet.height = 2048;
  const sheetTexture = new THREE.CanvasTexture(sheet);
  sheetTexture.generateMipmaps = true;
  sheetTexture.minFilter = THREE.LinearMipmapLinearFilter;
  sheetTexture.anisotropy = 4;
  trash.push(sheetTexture);
  const labelGeometry = new THREE.InstancedBufferGeometry();
  labelGeometry.setAttribute("position", plane.getAttribute("position"));
  labelGeometry.setAttribute("uv", plane.getAttribute("uv"));
  labelGeometry.setIndex(plane.index);
  labelGeometry.setAttribute("place", new THREE.InstancedBufferAttribute(new Float32Array(90 * 4), 4));
  labelGeometry.setAttribute("seen", new THREE.InstancedBufferAttribute(new Float32Array(90 * 4), 4));
  labelGeometry.instanceCount = 0;
  const labels = add(labelGeometry, material(/* glsl */ `attribute vec4 place, seen; varying vec2 vUv; varying float show; uniform vec3 eye; uniform float time;
    void main() {
      float d = distance(place.xyz, eye), size = clamp(d * 0.021, 1.6, 7.0); // stays about the same size on screen
      vec4 p = viewMatrix * vec4(place.xyz, 1.0);
      p.xy += (position.xy + vec2(0.0, 0.7)) * vec2(size * 5.6, size);
      show = smoothstep(16.0, 40.0, d) * (1.0 - smoothstep(330.0, 480.0, d));
      // Only while its roof is in plain view: "seen" says so at four moments, and it fades in between.
      float at = clamp((time - 2.5) / 0.35, 0.0, 3.0);
      show *= smoothstep(0.35, 1.0, dot(seen, max(vec4(0.0), 1.0 - abs(at - vec4(0.0, 1.0, 2.0, 3.0))))) * (1.0 - smoothstep(4.2, 4.8, time));
      vUv = (vec2(mod(place.w, 4.0), floor(place.w / 4.0)) + vec2(uv.x, 1.0 - uv.y)) * vec2(0.25, 1.0 / 22.0);
      vUv.y = 1.0 - vUv.y;
      gl_Position = projectionMatrix * p;
    }`, /* glsl */ `uniform sampler2D sheet; varying vec2 vUv; varying float show;
    void main() { vec4 c = texture2D(sheet, vUv); gl_FragColor = vec4(pow(c.rgb / max(c.a, 0.01), vec3(2.2)), c.a * show); }`,
  { sheet: { value: sheetTexture } }, { transparent: true, depthWrite: false }), scene, 7);

  scene.add(sky, solid);
  build(null);
  trash.push(box, plane, cone);

  // ---------- Lays out every building. Run once empty, and again when the data arrives. ----------
  function build(market) {
    const rnd = generator(5), at = [], size = [], tint = [], info = [], lots = [];
    const sections = market?.sections ?? [];
    // 15 district centers, nearest to Wall Street first.
    const centers = Array.from({ length: 15 }, (_, i) => [((i % 5) - 1.7) * 175 + (Math.floor(i / 5) % 2) * 70, [0, -165, 165][Math.floor(i / 5)] + ((i * 37) % 50) - 25]);
    const mood = sections.map((s) => {
      const moves = s.tickers.map((x) => signOf(market.tickers[x])).filter((x) => x);
      return moves.length ? moves.reduce((sum, x) => sum + x, 0) / moves.length : 0; // -1 all down, +1 all up
    });
    for (let i = -8; i < 15; i++) for (let k = small ? -12 : -20; k < 8; k++) {
      const z = (k + 0.5) * BZ, x = (i + 0.5) * BX + bend(z), [west, east] = shore(z);
      const edge = Math.min(x - west, east - x);
      if (edge < 32 || z > 395) continue;
      if (Math.abs(z) < 60 && x < -140 && x > -262) continue;                       // Trinity's churchyard
      if (Math.hypot(x - WTC[0], z - WTC[1]) < 62) continue;                          // One World Trade's plaza
      const onWall = Math.abs(z) < BZ && i >= -2 && i < 6, middle = Math.hypot(x / 330, z / 230);
      const cols = onWall || (middle < (small ? 1.2 : 2.4) && rnd() < 0.7) ? 2 : 1, rows = !onWall && middle < (small ? 1 : 2) && rnd() < 0.5 ? 2 : 1;
      const isFacade = i === -1 && k === 0;
      const w = 57 / cols, d = 45 / rows;
      for (let a = 0; a < cols; a++) for (let b = 0; b < rows; b++) {
        const tall = 38 + 185 * Math.exp(-middle * middle) + 130 * Math.exp(-(((x - WTC[0]) / 130) ** 2 + ((z - WTC[1]) / 130) ** 2));
        let h = tall * (0.55 + 0.75 * rnd()) * Math.min(1, 0.45 + edge / 130);
        if (onWall) h = Math.max(h, 92 + 60 * rnd());
        const depth = isFacade ? 16 : d - 2 - (onWall ? 0 : rnd() * 5);
        lots.push({ x: x - 28.5 + w * (a + 0.5), z: isFacade ? 44 : z - 22.5 + d * (b + 0.5), w: w - 2, d: depth, h, onWall, seed: rnd() * 100, tiers: rnd(), sector: 0, ticker: null });
      }
    }
    for (const lot of lots) {
      let best = Infinity;
      centers.forEach(([x, z], s) => { const d = (lot.x - x) ** 2 + (lot.z - z) ** 2; if (d < best) { best = d; lot.sector = s; } });
    }
    // Give every ticker the tower nearest Wall Street that is still free in its own district.
    const taken = new Set(), named = [];
    sections.forEach((s, n) => {
      const free = lots.filter((l) => l.sector === n).sort((a, b) => Math.abs(a.z) - Math.abs(b.z) || a.x - b.x);
      for (const symbol of s.tickers) {
        if (taken.has(symbol) || !free.length) continue;
        taken.add(symbol);
        const lot = free.shift(), t = market.tickers[symbol], worth = t?.stats?.marketCap ?? t?.stats?.totalAssets;
        lot.ticker = t;
        if (worth) lot.h *= 0.88 + 0.4 * ramp(Math.log10(worth), 9, 12.7);
        named.push({ symbol, t, lot });
      }
    });
    const tips = [], tipSizes = [];
    for (const lot of lots) {
      const own = lot.ticker && signOf(lot.ticker), m = own || (mood[lot.sector] ?? 0), strength = own ? 1 : Math.abs(m) * 0.45;
      const color = m >= 0 ? UP : DOWN, lit = 0.2 + 0.34 * rnd();
      // Older towers step inward as they rise, like a wedding cake.
      const steps = lot.h < 70 || lot.tiers < 0.3 ? [[1, 1]] : lot.tiers < 0.7 ? [[0.68, 1], [1, 0.72]] : [[0.5, 1], [0.78, 0.76], [1, 0.5]];
      let y = 0;
      steps.forEach(([to, width], n) => {
        const height = lot.h * to - y, last = n === steps.length - 1;
        at.push(lot.x, y, lot.z); size.push(lot.w * width, height, lot.d * width); tint.push(...color);
        info.push(lot.seed + n, lit, strength, last ? 1 : 0.35);
        y += height;
      });
      if (lot.onWall || lot.ticker || lot.h < 75) continue; // named towers keep a flat roof for their label
      const top = steps.at(-1)[1], w = lot.w * top, d = lot.d * top, pick = (lot.seed * 7.3) % 1;
      if (pick < 0.42) { tips.push(lot.x, y, lot.z); tipSizes.push(w * 0.92, Math.min(w, d) * (0.5 + pick * 2), d * 0.92); }
      if (pick > 0.3 && pick < 0.55) { tips.push(lot.x, y, lot.z); tipSizes.push(2.4, 26 + 60 * pick, 2.4); }
    }
    crowns.setAttribute("at", new THREE.InstancedBufferAttribute(new Float32Array(tips), 3));
    crowns.setAttribute("size", new THREE.InstancedBufferAttribute(new Float32Array(tipSizes), 3));
    crowns.instanceCount = tips.length / 3;
    const set = (name, values, n) => geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(values), n));
    set("at", at, 3); set("size", size, 3); set("tint", tint, 3); set("info", info, 4);
    geometry.instanceCount = at.length / 3;
    // Which rooftop labels can be seen, at four moments of the dive: no tower may stand between
    // the camera and the label's left end, middle or right end.
    const clear = ([ex, ey, ez], x, y, z, lot) => {
      const dx = x - ex, dy = y - ey, dz = z - ez;
      for (let i = 0; i < at.length; i += 3) {
        if (at[i + 1] + size[i + 1] < y || (at[i] === lot.x && at[i + 2] === lot.z)) continue;
        let near = 0, far = 1;
        for (const [p, d, low, high] of [[ex, dx, at[i] - size[i] / 2, at[i] + size[i] / 2], [ey, dy, at[i + 1], at[i + 1] + size[i + 1]], [ez, dz, at[i + 2] - size[i + 2] / 2, at[i + 2] + size[i + 2] / 2]]) {
          const a = (low - p) / d, b = (high - p) / d;
          near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b));
        }
        if (near < far) return false;
      }
      return true;
    };
    for (const n of named) n.seen = [2.5, 2.85, 3.2, 3.55].map((t) => {
      const eye = eyeAt(t), wide = 2.5 * Math.min(7, Math.max(1.6, 0.021 * Math.hypot(n.lot.x - eye[0], n.lot.h - eye[1], n.lot.z - eye[2])));
      return +[0, -wide, wide].every((off) => clear(eye, n.lot.x, n.lot.h + 1.5, n.lot.z + off, n.lot));
    });
    if (named.length) (document.fonts?.load("600 26px Inter") ?? Promise.resolve()).then(() => writeLabels(named), () => writeLabels(named));
  }

  function writeLabels(named) {
    const g = sheet.getContext("2d"), place = labelGeometry.getAttribute("place"), row = 1024 / 22;
    g.setTransform(2, 0, 0, 2, 0, 0); // drawn at double size, to stay sharp
    g.clearRect(0, 0, 1024, 1024);
    g.font = "600 25px Inter, system-ui, sans-serif";
    g.textBaseline = "middle";
    g.letterSpacing = "0.6px";
    const seen = labelGeometry.getAttribute("seen");
    named.slice(0, 88).forEach(({ symbol, t, lot, seen: when }, i) => {
      seen.setXYZW(i, ...when);
      const name = labelOf(symbol), { text: change, dir } = formatChange(t);
      const wide = g.measureText(name).width, all = wide + (change ? 10 + g.measureText(change).width : 0);
      const x = (i % 4) * 256 + (256 - all) / 2, y = (Math.floor(i / 4) + 0.5) * row;
      g.fillStyle = "#E8F2F7";
      g.fillText(name, x, y);
      g.fillStyle = { up: "#22C55E", down: "#EF4444", flat: "#8A93A6" }[dir];
      g.fillText(change, x + wide + 10, y);
      place.setXYZW(i, lot.x, lot.h, lot.z, i);
    });
    place.needsUpdate = seen.needsUpdate = true;
    labelGeometry.instanceCount = Math.min(88, named.length);
    sheetTexture.needsUpdate = true;
  }

  const mirrorCamera = new THREE.PerspectiveCamera();
  return {
    scene, build,
    visible: (t) => t > 1.55,
    update(t, camera, speed) {
      time.value = t;
      eye.value.copy(camera.position);
      unproject.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      lamps.material.uniforms.scale.value = H * dpr * camera.projectionMatrix.elements[5] * 0.5;
      rainPower.value = 0.26 * smooth(ramp(t, 1.7, 2.6));
      rainLength.value = 1.6 + Math.min(5, speed * 0.012);
      labels.visible = t > 2.2 && t < HIT;
      ripple.value = t - HIT;
      blurry.value = smooth(ramp(t, 4.85, 5.3));
      calm.value = 1 - 0.9 * smooth(ramp(t, 5.4, 5.75));
      splash.update(t);
      // The street's reflection: the same buildings, seen by a camera mirrored below the ground.
      wet.value = smooth(ramp(camera.position.y, 330, 130));
      if (wet.value > 0) {
        mirrorCamera.copy(camera);
        mirrorCamera.position.y *= -1;
        mirrorCamera.rotation.order = "YXZ";
        mirrorCamera.rotation.x *= -1;
        mirrorCamera.updateMatrixWorld();
        mirrored.add(solid, sky);
        unproject.value.multiplyMatrices(mirrorCamera.matrixWorld, mirrorCamera.projectionMatrixInverse);
        renderer.setRenderTarget(reflection);
        renderer.clear();
        renderer.render(mirrored, mirrorCamera);
        scene.add(solid, sky);
        unproject.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      }
      rain.visible = rainPower.value > 0;
    },
    dispose() { splash.dispose(); for (const x of trash) x.dispose(); },
  };
}

// Repeatable random numbers, so the city is the same every time.
function generator(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}
