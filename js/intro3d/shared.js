// Colors, camera helpers and shader snippets used by every scene of the 3D intro.
// All light is worked out in linear color (how light really adds up) and turned
// into screen color once, at the very end, in stage.js.

import * as THREE from "three";
import { formatChange, displaySymbol } from "../format.js";

export { THREE };

// "#22C55E" → linear RGB
export function linear(hex) {
  return [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
}
const glsl = (hex) => `vec3(${linear(hex).map((v) => v.toFixed(5)).join(", ")})`;

export const UP = linear("#22C55E"), DOWN = linear("#EF4444"); // the site's exact colors, only ever for data

// The ending, in seconds. The name starts to sharpen at FOCUS and is fully sharp from READY until EXIT.
export const TIMES = { TITLE: 8.1, FOCUS: 8.85, READY: 9.3, EXIT: 11.35, END: 12.4 };

// Friendlier names for a few symbols people wouldn't recognize.
const NAMES = { "^GSPC": "S&P 500", "^DJI": "Dow", "^IXIC": "Nasdaq", "^RUT": "Russell", "^IRX": "3M", DGS2: "2Y", "^FVX": "5Y", "^TNX": "10Y", "^TYX": "30Y", T10Y2Y: "2s10s", HOUST: "Starts", PERMIT: "Permits" };
export const labelOf = (symbol) => NAMES[symbol] ?? displaySymbol(symbol);
export const signOf = (t) => ({ up: 1, down: -1 })[formatChange(t).dir] ?? 0; // the same up/down the site's cards show

// Put at the top of every shader.
export const COMMON = /* glsl */ `
  const vec3 BG = ${glsl("#0B0E14")};
  const vec3 NAVY = ${glsl("#0A1A2F")};
  const vec3 TEAL = ${glsl("#12384A")};
  const vec3 ICE = ${glsl("#84C8DE")};
  const vec3 FROST = ${glsl("#E8F2F7")};
  float hash1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  float hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float noise2(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
  }
`;

// A smooth curve through [time, value] keys: speed never jumps, so nothing jerks.
export function curve(keys) {
  const slope = keys.map(([t, v], i) => {
    const a = keys[i - 1], b = keys[i + 1];
    return a && b ? (b[1] - a[1]) / (b[0] - a[0]) : 0; // start and end at rest
  });
  return (t) => {
    if (t <= keys[0][0]) return keys[0][1];
    let i = keys.findIndex(([at]) => at > t);
    if (i < 0) return keys.at(-1)[1];
    const [t0, v0] = keys[i - 1], [t1, v1] = keys[i], d = t1 - t0, u = (t - t0) / d, u2 = u * u, u3 = u2 * u;
    return v0 * (2 * u3 - 3 * u2 + 1) + slope[i - 1] * d * (u3 - 2 * u2 + u) + v1 * (3 * u2 - 2 * u3) + slope[i] * d * (u3 - u2);
  };
}

// The same curve for the camera, averaged over a short moment (`soft` seconds each way). That rounds
// off every key, so not only the speed but also the push and the braking change gradually.
const WEIGHTS = Array.from({ length: 11 }, (_, i) => [(i - 5) / 5, Math.exp(-(((i - 5) / 2.6) ** 2))]);
const TOTAL = WEIGHTS.reduce((sum, [, weight]) => sum + weight, 0);
export function fluid(keys, soft = 0.3) {
  const at = curve(keys);
  return (t) => WEIGHTS.reduce((sum, [off, weight]) => sum + at(t + off * soft) * weight, 0) / TOTAL;
}

// One triangle that covers the whole screen, for effects that only need a fragment shader.
const triangle = new THREE.BufferGeometry();
triangle.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
export function screenPass(fragmentShader, uniforms, options = {}) {
  const mesh = new THREE.Mesh(triangle, new THREE.ShaderMaterial({
    vertexShader: "varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: COMMON + "varying vec2 vUv;\n" + fragmentShader,
    uniforms, depthTest: false, depthWrite: false, ...options,
  }));
  mesh.frustumCulled = false;
  return mesh;
}
