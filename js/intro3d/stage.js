// The 3D intro's stage: the renderer, the camera's path, the droplet, the speed test
// and the final image pass. js/intro.js runs the clock and calls render(t). Every
// picture is worked out from `t` alone, so any moment can be frozen with ?intro=3d&at=4.2.

import { THREE, TIMES, curve, fluid, screenPass } from "./shared.js";
import { lerp, ramp, smooth, expoOut } from "../intro.js";
import { createStorm, lightning } from "./storm.js";
import { createCity } from "./city.js";
import { HIT } from "./splash.js";
import { createOcean } from "./ocean.js";

const TOO_SLOW = 11; // ms per frame in the speed test; 60fps allows 16.7
const CITY = 1.55; // when the first of the city can be seen through the clouds
export const DIVE = 5.88, UNDER = 6.2; // the lens starts to go under, and is fully under

// ---------- The camera: one unbroken move ----------
// The droplet falls to the point (0, 0, 0), on Wall Street at Broad Street. The camera's
// height and distance follow curves of their logarithm, so the dive feels like one
// steady speed even though it covers 1,700 units and ends a step from the ground.
const log = (keys) => { const c = fluid(keys.map(([t, v]) => [t, Math.log(v)])); return (t) => Math.exp(c(t)); };
const path = {
  height: log([[-0.4, 1650], [0.4, 1625], [1, 1540], [1.5, 1350], [2, 1040], [2.6, 640], [3.2, 310], [3.75, 124], [4.25, 42], [4.65, 14.5], [5, 5], [5.35, 2.25], [5.7, 1.15], [5.95, 0.36], [6.2, 0.12], [6.6, 0.06]]),
  east: log([[-0.4, 422], [0.4, 416], [1, 380], [1.5, 316], [2, 254], [2.6, 226], [3.2, 222], [3.75, 188], [4.25, 116], [4.65, 54], [5, 21], [5.35, 9.6], [5.7, 5.8], [5.95, 4.1], [6.2, 3.1], [6.6, 2.4]]),
  south: fluid([[-0.4, 130], [0.6, 125], [1.4, 104], [2.2, 60], [2.9, 20], [3.5, 2], [4.2, 0], [6, 0]]),
  pitch: fluid([[-0.4, -4.5], [0.4, -6], [0.95, -18], [1.5, -44], [2.05, -65], [2.55, -69], [3.1, -56], [3.65, -34], [4.2, -16.5], [4.7, -8.5], [5.2, -6.5], [5.7, -5], [6.2, -4], [6.6, -4]]),
  yaw: fluid([[-0.4, 34.5], [0.4, 33], [1.2, 26], [2.4, 9], [3.3, 0.8], [4.2, 0], [6, 0]]),
};

// Underwater the camera has its own path, sinking all the way to the seafloor. It is already
// moving when the lens goes under, and it never quite stops: it still drifts during the last fade.
const sink = {
  x: fluid([[5.4, -2.2], [6.4, -0.6], [7.4, 1.1], [8.4, 0.7], [9.4, 0], [13, 0]]),
  y: fluid([[5.4, 1.6], [5.9, -1.4], [6.4, -7], [6.9, -13.4], [7.5, -21], [8.1, -29], [8.6, -36.4], [9.05, -42.4], [9.5, -46.4], [10, -48.3], [10.7, -49], [13, -49.1]]),
  z: fluid([[5.4, 11.5], [6.4, 7.4], [7.4, 1], [8.4, -6.6], [9.2, -12.2], [10, -15.2], [11.2, -16.6], [13, -18]]),
  pitch: fluid([[5.4, -1], [6, -3.4], [6.7, -2], [7.4, 0], [8.2, -2.2], [9, -1], [9.9, 1.1], [11, 1.5], [13, 1.5]], 0.4),
};

// ---------- The droplet ----------
// Position is a share of the screen, size a share of its shorter side.
const drop = {
  x: curve([[0, 0.56], [1.2, 0.53], [2, 0.5], [5, 0.5]]),
  y: curve([[0, 0.53], [0.8, 0.52], [1.4, 0.47], [2, 0.5], [5, 0.46]]),
  size: curve([[0.05, 0], [0.55, 0.135], [1.0, 0.165], [1.6, 0.15], [2.4, 0.12], [5, 0.09]]),
};

function place(camera, t, under = false) {
  if (under) {
    camera.position.set(sink.x(t), sink.y(t), sink.z(t));
    camera.rotation.set(sink.pitch(t) * Math.PI / 180, 0, 0);
    camera.updateMatrixWorld();
    return;
  }
  camera.position.set(path.east(t), path.height(t), path.south(t));
  camera.rotation.set(path.pitch(t) * Math.PI / 180, (90 + path.yaw(t)) * Math.PI / 180, 0);
  camera.updateMatrixWorld();
}

export async function createStage({ W, H, forced }) {
  const small = W < 640;
  const canvas = document.createElement("canvas");
  // failIfMajorPerformanceCaveat: refuse to run on a computer without real graphics hardware.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", failIfMajorPerformanceCaveat: true });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the final pass converts to screen color itself
  renderer.autoClear = false;
  // Sharpness: phones up to 1.5x, others up to 2x, with a limit on total pixels.
  const dpr = Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2, Math.sqrt(1.9e6 / (W * H)));
  renderer.setPixelRatio(dpr);
  renderer.setSize(W, H, false);

  const camera = new THREE.PerspectiveCamera(W < H ? 64 : 50, W / H, 0.1, 6000);
  camera.rotation.order = "YXZ";

  // The scene is drawn here first, then the final pass turns it into the finished picture.
  const w = canvas.width, h = canvas.height, half = { type: THREE.HalfFloatType, depthBuffer: false };
  const picture = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 });
  picture.depthTexture = new THREE.DepthTexture(w, h);
  const soft = [0, 1].map(() => new THREE.WebGLRenderTarget(w >> 2, h >> 2, half));  // a blurred copy, for focus
  const glow = [0, 1].map(() => new THREE.WebGLRenderTarget(w >> 4, h >> 4, half));  // a much blurrier one, for glow

  const blur = screenPass(/* glsl */ `
    uniform sampler2D map; uniform vec2 dir; uniform float cut;
    vec3 get(vec2 uv) { vec3 c = min(texture2D(map, uv).rgb, 3.0); return cut > 0.0 ? c * smoothstep(cut, cut * 3.0, max(c.r, max(c.g, c.b))) : c; }
    void main() {
      gl_FragColor = vec4(get(vUv) * 0.227 + (get(vUv + dir * 1.385) + get(vUv - dir * 1.385)) * 0.316
        + (get(vUv + dir * 3.231) + get(vUv - dir * 3.231)) * 0.0705, 1.0);
    }`, { map: { value: null }, dir: { value: new THREE.Vector2() }, cut: { value: 0 } });
  const blurScene = new THREE.Scene().add(blur);
  function blurInto(target, source, x, y, cut = 0) {
    const u = blur.material.uniforms;
    u.map.value = source.texture;
    u.dir.value.set(x / target.width, y / target.height);
    u.cut.value = cut;
    renderer.setRenderTarget(target);
    renderer.render(blurScene, camera);
  }

  const u = {
    picture: { value: picture.texture }, soft: { value: soft[1].texture }, glow: { value: glow[1].texture },
    depth: { value: picture.depthTexture }, close: { value: new THREE.Vector2(30, 0) }, focus: { value: new THREE.Vector3(10, 30, 0) }, // close: soft nearer than x, strength y; focus: sharp up to x, fully soft at y, strength z
    lens: { value: new THREE.Vector2(camera.near, camera.far) },
    size: { value: new THREE.Vector2(w, h) }, t: { value: 0 }, flash: { value: 0 }, finish: { value: 1 }, dim: { value: 0 }, line: { value: 0 }, rush: { value: 0 },
    drop: { value: new THREE.Vector3() }, shape: { value: new THREE.Vector3() }, flashAt: { value: new THREE.Vector2(0.36, 0.62) },
  };
  const final = screenPass(/* glsl */ `
    uniform sampler2D picture, soft, glow, depth; uniform vec2 size, flashAt, lens, close; uniform float t, flash, finish, dim, rush, line; uniform vec3 drop, shape, focus;
    vec3 world(vec2 uv) {
      vec3 c = texture2D(picture, uv).rgb;
      if (focus.z + close.y > 0.0 && (uv.y >= line || line >= 1.0)) { // focus: things far behind the subject, or right by the lens, are soft
        float z = texture2D(depth, uv).r, away = lens.x * lens.y / (lens.y - z * (lens.y - lens.x));
        c = mix(c, texture2D(soft, uv).rgb, max(focus.z * smoothstep(focus.x, focus.y, away), close.y * smoothstep(close.x, close.x * 0.3, away)));
      }
      return c + texture2D(glow, uv).rgb * vec3(0.42, 0.62, 0.72) * finish;
    }

    // The droplet is a real lens: each point inside it shows the scene behind, upside
    // down and squeezed, with a little color separation at the rim.
    vec3 droplet(vec3 c) {
      vec2 p = (gl_FragCoord.xy - drop.xy) / drop.z;
      if (drop.z < 1.0 || dot(p, p) > 4.0) return c;
      float angle = atan(p.y, p.x);
      float edge = 1.0 + shape.x * cos(2.0 * angle) + shape.y * cos(3.0 * angle + 1.0) - shape.z * sin(angle) * 0.5;
      float r = length(p) / edge, aa = 1.5 / drop.z;
      vec3 halo = ICE * 0.05 * exp(-max(0.0, r - 1.0) * 5.0);
      if (r > 1.0 + aa) return c + halo;
      vec2 q = p / edge; float k = min(r, 1.0), z = sqrt(max(0.0, 1.0 - k * k));
      vec3 normal = vec3(q, z);
      float bend = 1.35 + 2.6 * k * k * k, scale = drop.z / size.y;
      vec2 aspect = vec2(size.y / size.x, 1.0), middle = drop.xy / size, look = -q * scale * bend * aspect;
      vec3 inside = vec3(world(clamp(middle + look * 0.97, 0.002, 0.998)).r, world(clamp(middle + look, 0.002, 0.998)).g, world(clamp(middle + look * 1.04, 0.002, 0.998)).b);
      inside = inside * (0.62 + 0.38 * z) * vec3(0.9, 0.98, 1.0) + ICE * 0.012;
      float rim = pow(1.0 - z, 3.5);
      vec2 toFlash = normalize(flashAt - middle);
      inside *= 1.0 - 0.75 * smoothstep(0.72, 0.97, k) * (1.0 - rim);                        // dark band inside the edge
      inside += mix(ICE, FROST, 0.12) * rim * (0.32 + 0.28 * q.y);                            // thin bright rim
      inside += FROST * rim * flash * 1.6 * max(0.0, dot(normalize(q + 1e-4), toFlash));     // the rim nearest the lightning
      // A small, stretched moon highlight, and a thin crescent of focused light opposite it.
      vec2 hl = mat2(0.78, 0.62, -0.62, 0.78) * (q - vec2(-0.42, 0.52));
      inside += FROST * (0.8 + 1.4 * flash) * exp(-dot(hl * vec2(9.0, 22.0), hl * vec2(9.0, 22.0)));
      float crescent = exp(-pow((k - 0.86) / 0.05, 2.0)) * pow(max(0.0, dot(normalize(q + 1e-4), normalize(vec2(0.5, -0.86)))), 6.0);
      inside += mix(ICE, FROST, 0.3) * crescent * (0.55 + flash);
      return mix(c + halo, inside, smoothstep(1.0 + aa, 1.0 - aa, r));
    }
    void main() {
      vec2 at = vUv; float meniscus = 0.0;
      if (line > 0.0) {
        // Underwater the picture sways a little. While the lens goes under, a wavy waterline climbs it.
        float swell = clamp(line * 12.0, 0.0, 1.0) * clamp((1.0 - line) * 12.0, 0.0, 1.0), level = line >= 1.0 ? 2.0 : line + swell * (0.014 * sin(vUv.x * 9.0 + t * 9.0) + 0.008 * sin(vUv.x * 23.0 - t * 12.0)), gap = vUv.y - level;
        if (gap < 0.0) at += vec2(sin(vUv.y * 21.0 + t * 1.9), cos(vUv.x * 17.0 + t * 1.6)) * 0.0011;
        meniscus = line < 1.0 ? swell * exp(-abs(gap) * 70.0) : 0.0;
        at.y += (gap < 0.0 ? -1.0 : 1.0) * meniscus * 0.05;
        if (line < 1.0) at.y = gap < 0.0 ? min(at.y, line - 0.004) : max(at.y, line + 0.004);
      }
      vec3 c = world(at) + (ICE * 0.22 + TEAL * 0.2) * meniscus;
      vec2 out2 = vUv - drop.xy / size; float edge = smoothstep(0.12, 0.62, length(out2)) * rush;
      if (edge > 0.01) { // motion blur: during the dive, the edges of the picture streak outward
        float n = hash2(gl_FragCoord.xy);
        for (int i = 1; i < 7; i++) c += world(vUv - out2 * edge * 0.17 * (float(i) - n) / 6.0);
        c /= 7.0;
      }
      c = droplet(c);
      vec2 v = vUv - 0.5;
      c *= 1.0 - 0.75 * smoothstep(0.25, 0.95, dot(v, v) * 2.2);          // darker corners
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(c, c * mix(vec3(0.8, 0.98, 1.14), vec3(1.0), smoothstep(0.0, 0.35, l)), 0.6); // cool the shadows, leave the rest
      c = mix(c, BG, dim);
      c = min(c, 0.72) + 0.28 * (1.0 - exp(-max(c - 0.72, 0.0) / 0.28));  // roll off the very brightest light
      c = mix(c * 12.92, 1.055 * pow(max(c, 0.0031308), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
      c += (hash2(gl_FragCoord.xy + fract(t) * 531.0) - 0.5) * 0.022 * (1.0 - smoothstep(0.6, 1.0, dim));    // faint film grain; also hides banding
      gl_FragColor = vec4(c, 1.0);
    }`, u);
  const finalScene = new THREE.Scene().add(final);

  const storm = createStorm(renderer, W, H, dpr, small), city = createCity(renderer, W, H, dpr, small, (t) => [path.east(t), path.height(t), path.south(t)]);
  const ocean = createOcean(W, H, dpr, small);
  let holding = true, heldSince = 0, quick = 0, named = false; // before the clock starts: see pace()
  let preparing = null, given = false, givenOcean = false, cityReady = false, late = 0, lastLook = 0;

  const stage = {
    canvas, times: TIMES, ready: false, failed: false,
    // How fast the clock may run. If the city isn't ready when we reach it, slow down and
    // wait inside the clouds; after a second of that, give up and show the dashboard.
    pace(t) {
      const now = performance.now(), waited = now - lastLook;
      lastLook = now;
      if (holding) {
        // Behind the dark cover, get everything ready first, so nothing heavy happens once it plays.
        // It starts when all is ready and frames come quickly, or after 0.6 seconds at the latest.
        heldSince ||= now;
        quick = stage.ready && given && givenOcean && named && waited < 25 ? quick + 1 : 0;
        if (quick < 2 && now - heldSince < 600) return 0;
        holding = false;
      }
      const gate = !cityReady ? CITY : !stage.ready ? DIVE : Infinity; // the next scene that isn't ready yet
      if (t < gate - 0.4) return 1;
      if ((late += Math.min(waited, 50)) > 1000) stage.failed = true;
      return Math.max(0, (gate - t) / 0.4);
    },
    // The real market data, once for each scene, and only while that scene is still out of sight.
    // One per frame, so no single frame has to do it all. Returns true if this frame did some.
    setData(market, t) {
      if (!market) return false;
      if (!given && t < CITY) { given = true; city.build(market); return true; }
      if (!givenOcean && t < DIVE - 0.4) { givenOcean = true; ocean.build(market); return true; }
      return false;
    },
    // Where the finished name stands on the page, so the whale's lines can land exactly there.
    titleMiddle: small ? 0.56 : 0.6,
    setTitle(title, titleDpr) {
      named = true;
      const rest = camera.clone();
      place(rest, TIMES.END, true);
      ocean.setTitle(title, titleDpr, rest);
    },
    setQuality(q) { if (q < 2) u.finish.value = 0; },
    render(t) {
      if (holding && t === 0) { // still dark: don't draw a storm nobody can see
        u.dim.value = 1;
        renderer.setRenderTarget(null);
        renderer.render(finalScene, camera);
        return;
      }
      place(camera, t);

      if (storm.visible(t)) storm.update(t, camera);
      const above = t < UNDER, under = t >= DIVE && stage.ready;
      const showCity = above && city.visible(t) && cityReady;
      if (showCity) city.update(t, camera, (path.height(t - 0.02) - path.height(t + 0.02)) / 0.04);
      const line = under ? (above ? Math.max(1e-4, smooth(ramp(t, DIVE, UNDER))) : 1) : 0; // how far up the picture the water is
      renderer.setRenderTarget(picture);
      renderer.clear();
      picture.scissorTest = under && above;
      if (picture.scissorTest) picture.scissor.set(0, Math.floor(line * h), w, h);
      renderer.setRenderTarget(picture);
      if (showCity) renderer.render(city.scene, camera);
      if (storm.visible(t)) renderer.render(storm.scene, camera);
      if (under) {
        place(camera, t, true);
        ocean.update(t, camera);
        picture.scissor.set(0, 0, w, Math.ceil(line * h));
        renderer.setRenderTarget(picture);
        renderer.render(ocean.scene, camera);
        picture.scissorTest = false;
      }

      if (u.finish.value > 0) {
        blurInto(soft[0], picture, 1, 0);
        blurInto(soft[1], soft[0], 0, 1);
        blurInto(glow[0], soft[1], 0.6, 0, 0.2); // only what is bright, then wider and wider
        blurInto(glow[1], glow[0], 0, 0.8);
        for (const r of [1, 1.3]) { blurInto(glow[0], glow[1], r, 0); blurInto(glow[1], glow[0], 0, r); }
      }

      // Near the street the camera's focus tightens on the droplet, then on the crown.
      // At the very end it settles on the name, and the candles behind it go soft.
      const near = u.finish.value * (above ? smooth(ramp(t, 4.7, 5.15)) : 0.85 * smooth(ramp(t, TIMES.READY - 0.3, TIMES.READY + 0.5)));
      if (above) u.focus.value.set(path.east(t) + 2.5, path.east(t) + 16, near);
      else u.focus.value.set(ocean.distance + 5, ocean.distance + 40, near);
      u.close.value.set(lerp(70, 26, smooth(ramp(t, 3.4, 4.3))), 0.85 * u.finish.value * smooth(ramp(t, 3.1, 3.7)) * (1 - smooth(ramp(t, 4.6, 4.9)))); // walls rushing past on the dive
      u.line.value = line;
      if (near > 0 || u.close.value.y > 0) for (const r of [1.5, 2.2]) { blurInto(soft[0], soft[1], r, 0); blurInto(soft[1], soft[0], 0, r); }

      // The droplet wobbles as it forms, then stretches a little as it falls.
      const born = Math.max(0, t - 0.1), wobble = Math.exp(-born * 2.1);
      u.drop.value.set(drop.x(t) * w, drop.y(t) * h, drop.size(t) * Math.min(w, h) * (0.6 + 0.4 * expoOut(ramp(t, 0.05, 0.7))));
      u.shape.value.set(0.16 * wobble * Math.cos(born * 13) - 0.035 * smooth(ramp(t, 1.0, 1.7)), 0.07 * wobble * Math.sin(born * 17), 0.05 * smooth(ramp(t, 1.0, 1.6)));
      // Its last moment: it drops onto the exact spot on the street where the crown rises.
      if (t > 4.6 && !under) {
        const k = ramp(t, 4.6, HIT), spot = new THREE.Vector3(0, 0.3 + 1.6 * (1 - k * k), 0).project(camera), fall = smooth(k);
        u.drop.value.x = lerp(u.drop.value.x, (spot.x * 0.5 + 0.5) * w, fall);
        u.drop.value.y = lerp(u.drop.value.y, (spot.y * 0.5 + 0.5) * h, fall);
        u.drop.value.z = t > HIT + 0.02 ? 0 : lerp(u.drop.value.z, 0.5 * h * camera.projectionMatrix.elements[5] / 2 / camera.position.length(), k ** 4);
      }
      u.t.value = t;
      u.flash.value = lightning(t);
      u.rush.value = u.finish.value * smooth(ramp(t, 3.0, 4.1)) * (1 - smooth(ramp(t, 4.65, 5)));
      if (under) u.drop.value.z = 0;
      u.dim.value = 1 - smooth(ramp(t, 0, 0.75)) + 0.3 * smooth(ramp(t, TIMES.TITLE, TIMES.READY));
      renderer.setRenderTarget(null);
      renderer.render(finalScene, camera);
    },
    async dispose() {
      stage.gone = true;
      canvas.removeEventListener("webglcontextlost", lost);
      await preparing; // Three.js trips over materials that vanish while it is still preparing them
      storm.dispose();
      city.dispose();
      ocean.dispose();
      for (const x of [picture, picture.depthTexture, ...soft, ...glow, blur.material, final.material]) x.dispose();
      renderer.dispose();
      renderer.forceContextLoss(); // hand the graphics memory back right away
    },
  };
  const lost = () => { stage.failed = true; };
  canvas.addEventListener("webglcontextlost", lost);

  await Promise.all([storm.marchScene, storm.scene, blurScene, finalScene].map((s) => renderer.compileAsync(s, camera)));
  if (!forced && speedTest() > TOO_SLOW) {
    stage.dispose();
    return null;
  }
  // The city prepares while the storm plays, so nobody waits for it on a blank cover.
  preparing = renderer.compileAsync(city.scene, camera).then(rehearse).catch(() => { stage.failed = true; });
  return stage;

  // Draws the city's two kinds of view once, unseen (the next frame wipes it), so the
  // graphics chip has everything ready and its first real frame doesn't stutter.
  async function rehearse() {
    const eye = camera.clone();
    // While the cover is still up there is no need to spread the work over many frames.
    const breathe = () => (holding ? null : new Promise(requestAnimationFrame));
    for (const t of [2, 4.6, 5.4]) {
      await breathe();
      if (stage.gone) return;
      place(eye, t);
      city.update(t, eye, 0);
      renderer.setRenderTarget(picture);
      renderer.render(city.scene, eye);
    }
    if (stage.gone) return;
    cityReady = true;
    await renderer.compileAsync(ocean.scene, camera);
    await breathe();
    if (stage.gone) return;
    // The ocean has many different things in it, so they are drawn one per frame.
    const things = ocean.scene.children;
    for (const thing of things) thing.visible = false;
    for (const thing of things) {
      await breathe();
      if (stage.gone) return;
      place(eye, 7.4, true);
      ocean.update(7.4, eye);
      thing.visible = true;
      ocean.warmName();
      renderer.setRenderTarget(picture);
      renderer.render(ocean.scene, eye);
      thing.visible = false;
    }
    for (const thing of things) thing.visible = true;
    stage.ready = true;
  }

  // Draws a heavy moment a few times and returns how fast this device can draw it, in ms.
  function speedTest() {
    const gl = renderer.getContext(), pixel = new Uint8Array(4), times = [];
    for (let i = 0; i < 5; i++) {
      const start = performance.now();
      stage.render(1.2);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // waits until the picture is really finished
      times.push(performance.now() - start);
    }
    // The second fastest: the first few are often slow only because the graphics chip is still waking up.
    return times.sort((a, b) => a - b)[1];
  }
}
