// Scene 1: the storm. Clouds are ray-marched (the shader steps through a 3D noise field
// and adds up light and shadow), drawn small, then enlarged. Clouds
// are soft, so the enlarging doesn't show.

import { THREE, COMMON, screenPass } from "./shared.js";
import { random, ramp, smooth as ease } from "../intro.js";

const BASE = 1000, TOP = 2000; // height of the cloud layer

// Two soft flickers and a faint third: [time, strength]. For people sensitive to flashing, never
// more than two in any second, and each is a single pulse. The first one has the bolt.
export const FLASHES = [[0.62, 1], [1.12, 0.6], [1.72, 0.32]];
// Each flash is quick to rise and slow to die.
export function lightning(t) {
  return FLASHES.reduce((sum, [at, power]) => {
    const d = t - at;
    if (d < 0) return sum;
    return sum + power * ease(Math.min(1, d / 0.13)) * Math.exp(-d * 5);
  }, 0);
}

export function createStorm(renderer, W, H, dpr, small) {
  // A small block of random values that repeats in every direction.
  const N = 32, values = Uint8Array.from({ length: N ** 3 }, () => random() * 256);
  const noise = new THREE.Data3DTexture(values, N, N, N);
  noise.format = THREE.RedFormat;
  noise.minFilter = noise.magFilter = THREE.LinearFilter;
  noise.wrapS = noise.wrapT = noise.wrapR = THREE.RepeatWrapping;
  noise.unpackAlignment = 1;
  noise.needsUpdate = true;

  const scale = small ? dpr / 2.4 : Math.sqrt(2.6e5 / (W * H));
  const target = new THREE.WebGLRenderTarget(Math.ceil(W * scale), Math.ceil(H * scale), { type: THREE.HalfFloatType, depthBuffer: false });

  const uniforms = {
    noiseTex: { value: noise }, eye: { value: new THREE.Vector3() }, unproject: { value: new THREE.Matrix4() },
    t: { value: 0 }, flash: { value: 0 }, bolt: { value: new THREE.Vector3(-330, 1480, 640) }, below: { value: 0 }, mist: { value: 0 },
  };
  const march = screenPass(/* glsl */ `
    uniform sampler3D noiseTex; uniform vec3 eye, bolt; uniform mat4 unproject; uniform float t, flash, below, mist;
    const vec3 MOON = vec3(0.12, 0.66, 0.74); // toward the moon: high, to the left
    const float BASE = ${BASE.toFixed(1)}, TOP = ${TOP.toFixed(1)};
    float n(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return texture(noiseTex, (i + f + 0.5) / ${N}.0).r; }
    float cloud(vec3 p, bool fine, float away) {
      float h = (p.y - BASE) / (TOP - BASE);
      if (h < 0.0 || h > 1.0) return 0.0;
      vec3 q = p * 0.0052 + vec3(t * 0.06, -t * 0.05, 0.0);
      float big = smoothstep(0.34, 0.72, n(vec3(p.xz * 0.00155, 3.7).xzy)); // where the towers stand
      float f = 0.5 * n(q) + 0.28 * n(q * 2.13 + 3.1);
      float detail = 0.15 * n(q * 4.7) + (fine ? 0.085 * n(q * 10.3) : 0.042);
      float top = mix(0.34, 0.98, big);
      float cover = smoothstep(0.0, 0.26, h) * (1.0 - smoothstep(top - 0.3, top, h));
      // Keep the air around the droplet clear, so it hangs in a gap between the towers.
      cover *= mix(1.0, smoothstep(140.0, 430.0, distance(p.xz, vec2(330.0, 190.0))), smoothstep(1330.0, 1480.0, p.y));
      return clamp((f + detail - mix(0.95, 0.42, cover)) * mix(7.5, 2.6, away), 0.0, 1.0); // far clouds are softer
    }
    void main() {
      vec4 far = unproject * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
      vec3 dir = normalize(far.xyz / far.w - eye);
      // Night sky above the storm: almost black, with a cold band at the horizon.
      vec3 sky = mix(TEAL * 0.42 + NAVY * 0.5, BG * 0.4, smoothstep(-0.02, 0.42, dir.y));
      // The part of the ray that is inside the cloud layer.
      float a = (BASE - eye.y) / dir.y, b = (TOP - eye.y) / dir.y;
      float from = max(0.0, min(a, b)), to = min(max(a, b), 3000.0);
      if (abs(dir.y) < 1e-4) { from = 0.0; to = eye.y > BASE && eye.y < TOP ? 3000.0 : -1.0; }
      vec3 light = vec3(0.0); float clear = 1.0;
      float jitter = hash2(gl_FragCoord.xy + fract(t * 7.3) * 91.0); // turns banding into fine grain
      float stepSize = (${small ? "18.0" : "13.0"}), d = from + stepSize * jitter;
      for (int i = 0; i < ${small ? 38 : 54}; i++) {
        if (d > to || clear < 0.02) break;
        vec3 p = eye + dir * d;
        float away = min(1.0, d / 1900.0), amount = cloud(p, d < 900.0, away) * smoothstep(0.0, 140.0, d); // nothing right against the lens
        amount += mist * smoothstep(0.25, 0.75, n(p * 0.012) * 0.65 + n(p * 0.031) * 0.35) * smoothstep(0.0, 120.0, d);
        if (amount > 0.002) {
          float h = (p.y - BASE) / (TOP - BASE);
          // How much cloud stands between this point and the moon.
          float shade = cloud(p + MOON * 38.0, false, away) + 1.6 * cloud(p + MOON * 120.0, false, away);
          float moon = exp(-shade * 2.1);
          vec3 c = mix(NAVY * 0.08, NAVY * 0.35 + TEAL * 0.12, h) + (ICE * 0.66 + TEAL * 0.15) * moon * (0.12 + 0.88 * h) * mix(1.0, 0.45, below);
          c += ICE * 0.5 * moon * moon * (1.0 - amount);                                // silver lining on thin edges
          c += (TEAL * 0.5 + ICE * 0.05) * pow(1.0 - h, 6.0) * below;                   // the city's glow from underneath
          vec3 gap = (p - bolt) * vec3(1.0, 0.7, 1.0);
          float glow = 1.0 / (1.0 + dot(gap, gap) / 60000.0);
          c += vec3(0.3, 0.72, 1.0) * flash * 4.2 * glow * glow * exp(-shade * 0.5); // lightning, from inside
          c = mix(c, TEAL * 0.34 + NAVY * 0.3, 1.0 - exp(-d / 2100.0));                  // distance haze
          float opacity = 1.0 - exp(-amount * stepSize * 0.03);
          light += clear * opacity * c;
          clear *= 1.0 - opacity;
        }
        d += stepSize; stepSize *= ${small ? "1.058" : "1.042"};
      }
      float above = smoothstep(BASE - 60.0, BASE + 260.0, eye.y); // under the clouds, the city's own sky takes over
      gl_FragColor = vec4(light + clear * sky * above, 1.0 - clear * (1.0 - above));
    }`, uniforms);

  // Puts the enlarged clouds over the scene. Four nearby samples smooth out the grain.
  const layer = screenPass(/* glsl */ `
    uniform sampler2D map; uniform vec2 px;
    void main() {
      gl_FragColor = 0.25 * (texture2D(map, vUv + px * vec2(0.6, 1.4)) + texture2D(map, vUv + px * vec2(-1.4, 0.6))
        + texture2D(map, vUv + px * vec2(-0.6, -1.4)) + texture2D(map, vUv + px * vec2(1.4, -0.6)));
    }`, { map: { value: target.texture }, px: { value: new THREE.Vector2(1 / target.width, 1 / target.height) } }, {
    transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  layer.renderOrder = 10;

  const bolt = makeBolt(uniforms.bolt.value);
  const marchScene = new THREE.Scene(), scene = new THREE.Scene();
  marchScene.add(march);
  scene.add(layer);
  scene.add(bolt);

  return {
    scene, marchScene,
    visible: (t) => t < 2.75,
    update(t, camera) {
      uniforms.t.value = t;
      uniforms.flash.value = lightning(t);
      uniforms.below.value = ramp(t, 1.1, 1.9);
      // A soft bank of mist on the way down: it gathers, hides the change to the city, and thins out again.
      uniforms.mist.value = 0.045 * ease(ramp(t, 1.1, 1.65)) * (1 - ease(ramp(t, 1.65, 2.3)));
      uniforms.eye.value.copy(camera.position);
      uniforms.unproject.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      // The bolt strikes down, holds long enough to be seen, then dies away.
      const d = t - FLASHES[0][0];
      bolt.visible = d > 0 && d < 0.8;
      bolt.material.uniforms.power.value = ease(Math.min(1, d / 0.08)) * (1 - ease(ramp(d, 0.22, 0.8))) * 0.8;
      bolt.material.uniforms.reach.value = ramp(d, 0, 0.1);
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(marchScene, camera);
    },
    dispose() {
      for (const x of [noise, target, march.material, layer.material, bolt.material, bolt.geometry]) x.dispose();
    },
  };
}

// One thin, branching lightning bolt: a jagged line that splits as it falls, drawn as
// narrow ribbons that always face the camera.
function makeBolt(center) {
  const corners = [], other = [], info = [], index = [];
  const branch = (from, heading, length, width, start) => {
    const p = from.clone(), steps = Math.max(3, Math.round(length / 17));
    for (let i = 0; i < steps; i++) {
      const next = p.clone().addScaledVector(heading, length / steps)
        .add(new THREE.Vector3(random() - 0.5, (random() - 0.5) * 0.5, random() - 0.5).multiplyScalar(length / steps * 1.15));
      const k = i / steps, at = start + (1 - start) * k, w = width * (1 - 0.75 * k), first = corners.length / 3;
      // At the far end the ribbon's direction is reversed, so the offset is too (last value).
      for (const [a, b, side, offset] of [[p, next, -1, -1], [p, next, 1, 1], [next, p, -1, 1], [next, p, 1, -1]]) {
        corners.push(a.x, a.y, a.z); other.push(b.x, b.y, b.z); info.push(side, w * offset, at);
      }
      index.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
      if (width > 0.7 && i > 1 && random() < 0.3) {
        const side = heading.clone().add(new THREE.Vector3((random() - 0.5) * 2.2, random() * 0.25, (random() - 0.5) * 2.2)).normalize();
        branch(next, side, length * (1 - k) * (0.3 + 0.35 * random()), w * 0.42, at);
      }
      p.copy(next);
    }
  };
  branch(center.clone().add(new THREE.Vector3(-40, 620, -30)), new THREE.Vector3(0.12, -1, 0.1).normalize(), 1050, 2.6, 0);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(corners, 3));
  geometry.setAttribute("other", new THREE.Float32BufferAttribute(other, 3));
  geometry.setAttribute("info", new THREE.Float32BufferAttribute(info, 3));
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: { power: { value: 0 }, reach: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec3 other, info; varying float side, at;
      void main() {
        vec4 a = modelViewMatrix * vec4(position, 1.0), b = modelViewMatrix * vec4(other, 1.0);
        vec2 along = normalize(b.xy - a.xy + 1e-5);
        float wide = sign(info.y) * max(abs(info.y) * 2.6, -a.z * 0.0012); // never thinner than a pixel, or twigs break into dots
        a.xy += vec2(-along.y, along.x) * wide;
        side = info.x; at = info.z;
        gl_Position = projectionMatrix * a;
      }`,
    fragmentShader: COMMON + /* glsl */ `
      uniform float power, reach; varying float side, at;
      void main() {
        float core = exp(-side * side * 9.0);
        gl_FragColor = vec4(mix(ICE, FROST, core) * core * power * 5.0 * step(at, reach) * (1.0 - 0.6 * at), 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 11;
  return mesh;
}
