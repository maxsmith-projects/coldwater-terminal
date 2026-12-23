// Scene 3: the splash, in slow motion. A crown of water rises where the droplet lands,
// its rim breaking into beads. The water is see-through: it shows the street's lights,
// bent, using the reflection picture the wet street already has.

import { THREE, COMMON } from "./shared.js";

export const HIT = 5; // the moment the droplet lands

// How the crown's size changes with time since the hit: quick out, slow at the top, then falling back.
const CROWN = /* glsl */ `
  float radiusAt(float s) { return 0.46 + 1.15 * (1.0 - exp(-s * 3.1)); }
  float heightAt(float s) { return 1.75 * (1.0 - exp(-s * 7.0)) * (1.0 - 0.62 * smoothstep(0.4, 1.0, s)); }
  // The rim is uneven: about twenty fingers of different heights.
  float finger(float a) {
    float k = a * 3.18310, id = floor(k), f = fract(k) - 0.5;
    return (0.35 + 0.65 * hash1(id + 2.0)) * exp(-f * f * 22.0);
  }
`;
const WATER = /* glsl */ `
  uniform sampler2D mirror; uniform vec2 screen; uniform vec3 eye; uniform float since;
  // What the city looks like through this bit of water, bent by the way its surface faces.
  vec3 water(vec3 n, vec3 toEye, float thick) {
    vec2 uv = gl_FragCoord.xy / screen; uv.y = 1.0 - uv.y;
    float soft = 4.0 * smoothstep(0.5, 0.82, since);                    // too close to focus on, just before the lens goes under
    vec2 off = (viewMatrix * vec4(n, 0.0)).xy;
    vec3 through = texture2D(mirror, clamp(uv + off * vec2(0.16, -0.22), 0.01, 0.99), soft).rgb;
    vec3 bounced = texture2D(mirror, clamp(vec2(0.5, 0.42) + off * vec2(0.42, -0.36), 0.01, 0.99), soft).rgb;
    float edge = pow(1.0 - abs(dot(n, toEye)), 3.0);
    vec3 c = through * (0.7 - 0.35 * thick) + bounced * (0.3 + 0.9 * edge) + (ICE * 0.5 + TEAL * 0.2) * edge;
    c += FROST * 2.4 * pow(max(0.0, dot(reflect(-toEye, n), normalize(vec3(-0.8, 0.5, 0.3)))), 60.0);   // sparkle from the floodlit church
    c += vec3(1.0, 0.72, 0.44) * 0.9 * pow(max(0.0, dot(reflect(-toEye, n), normalize(vec3(-0.6, 0.35, 0.75)))), 26.0); // and the warm hall
    return min(c * 0.72, 0.85);
  }
`;

export function createSplash(small, shared) {
  const since = { value: 0 }, uniforms = { since, ...shared };
  const group = new THREE.Group(), trash = [];
  const add = (geometry, vertexShader, fragmentShader, options) => {
    const material = new THREE.ShaderMaterial({ uniforms, vertexShader: COMMON + CROWN + vertexShader, fragmentShader: COMMON + WATER + fragmentShader, ...options });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 8;
    trash.push(geometry, material);
    group.add(mesh);
  };

  // The crown: a sheet wrapped around in a circle. x of the plane is the angle, y the height.
  add(new THREE.PlaneGeometry(1, 1, small ? 280 : 400, small ? 14 : 26), /* glsl */ `
    uniform float since; varying vec3 vWorld, vNormal; varying vec2 vAt;
    vec3 sheet(float a, float v) {
      float wobble = 0.06 * sin(a * 5.0 + 1.0) + 0.035 * sin(a * 11.0 - since * 3.0), f = finger(a);
      float h = heightAt(since) * (0.68 + wobble) * v + heightAt(since) * 0.62 * f * pow(v, 5.0);
      float r = radiusAt(since) * (1.0 + (0.1 + 0.32 * since) * v * v + 0.05 * wobble) + 0.12 * exp(-v * 9.0) + 0.05 * f * pow(v, 4.0);
      return vec3(cos(a) * r, h, sin(a) * r);
    }
    void main() {
      float a = uv.x * 6.283185, v = uv.y;
      vec3 p = sheet(a, v), da = sheet(a + 0.012, v) - p, dv = sheet(a, v + 0.02) - p;
      vWorld = p; vNormal = normalize(cross(dv, da)); vAt = vec2(a, v);
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    }`, /* glsl */ `
    varying vec3 vWorld, vNormal; varying vec2 vAt;
    void main() {
      vec3 toEye = normalize(eye - vWorld), n = normalize(vNormal);
      n = normalize(n + 0.35 * vec3(noise2(vAt * vec2(9.0, 3.0)) - 0.5, 0.0, noise2(vAt * vec2(9.0, 3.0) + 20.0) - 0.5)); // streaks of flowing water
      if (dot(n, toEye) < 0.0) n = -n;
      float lip = smoothstep(0.86, 1.0, vAt.y), foot = exp(-vAt.y * 12.0);
      vec3 c = water(n, toEye, 0.4 + 0.6 * lip) + (ICE * 0.5 + FROST * 0.15) * (lip * 0.55 + foot * 0.3);
      float edge = pow(1.0 - abs(dot(n, toEye)), 2.0);
      gl_FragColor = vec4(c, clamp(0.72 + 0.4 * edge + 0.4 * lip + 0.3 * foot, 0.0, 1.0) * smoothstep(0.0, 0.03, since) * smoothstep(0.2, 1.0, distance(eye, vWorld))); // thins out as the lens passes through
    }`, { transparent: true, side: THREE.DoubleSide, forceSinglePass: false }); // far side first, then the near side

  // The beads: perfect little spheres of water thrown from the rim, drawn as flat discs shaded to look round.
  const count = small ? 50 : 190, beads = new THREE.InstancedBufferGeometry(), plane = new THREE.PlaneGeometry(2, 2);
  beads.setAttribute("position", plane.getAttribute("position"));
  beads.setIndex(plane.index);
  beads.setAttribute("seed", new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, (_, i) => Math.abs(Math.sin(i * 78.233 + 4.1) * 43758.5) % 1), 4));
  beads.instanceCount = count;
  trash.push(plane);
  add(beads, /* glsl */ `
    uniform float since; attribute vec4 seed; varying vec2 vAt; varying vec3 vWorld; varying float show;
    void main() {
      // Most beads leave from the tip of a finger; the rest are finer spray.
      float a = (floor(seed.x * 20.0) + 0.5) / 3.18310 + (seed.y - 0.5) * 0.12, born = 0.03 + 0.42 * seed.z, age = since - born;
      float r = radiusAt(born) * 1.18, out1 = 0.9 + 1.5 * seed.w, up = 2.2 + 3.4 * seed.y * (1.0 - 0.5 * seed.z);
      vec3 p = vec3(cos(a), 0.0, sin(a)) * (r + out1 * max(age, 0.0)) + vec3(0.0, heightAt(born) * 0.95 + up * age - 4.4 * age * age, 0.0);
      float size = 0.018 + 0.085 * pow(fract(seed.w * 7.31), 4.0) + 0.02 * seed.y;
      size *= smoothstep(0.0, 0.09, age) * smoothstep(0.0, 0.12, p.y); // each one swells out of the rim
      show = step(0.0, age) * step(0.0, p.y);
      vAt = position.xy; vWorld = p;
      vec4 v = viewMatrix * vec4(p, 1.0); v.xy += position.xy * size * show;
      gl_Position = projectionMatrix * v;
    }`, /* glsl */ `
    varying vec2 vAt; varying vec3 vWorld; varying float show;
    void main() {
      float d = dot(vAt, vAt), aa = fwidth(d);
      if (show < 0.5 || d > 1.0) discard;
      vec3 n = (vec4(vAt, sqrt(1.0 - d), 0.0) * viewMatrix).xyz; // from the disc back to world directions
      gl_FragColor = vec4(water(normalize(n), normalize(eye - vWorld), 0.3) * 1.25 + ICE * 0.05, 1.0 - smoothstep(1.0 - aa * 1.5, 1.0, d));
    }`, { transparent: true });

  return {
    group,
    update(t) { since.value = t - HIT; group.visible = t > HIT; },
    dispose() { for (const x of trash) x.dispose(); },
  };
}
