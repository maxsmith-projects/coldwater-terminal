// The 3D intro's stage: the renderer, the camera's path, the speed test and the final
// image pass. js/intro.js runs the clock and calls render(t). Every picture is worked
// out from `t` alone, so any moment can be frozen with ?intro=3d&at=4.2.

import { THREE, screenPass } from "./shared.js";

const TOO_SLOW = 11; // ms per frame in the speed test; 60fps allows 16.7
const TIMES = { TITLE: 0.6, READY: 1.4, EXIT: 3.4, END: 4.2 };

export async function createStage({ W, H, forced }) {
  const small = W < 640;
  const canvas = document.createElement("canvas");
  // failIfMajorPerformanceCaveat: refuse to run on a computer without real graphics hardware.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", failIfMajorPerformanceCaveat: true });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the final pass converts to screen color itself
  renderer.autoClear = false;
  // Sharpness: phones up to 1.5x, others up to 2x, with a limit on total pixels.
  const dpr = Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2, Math.sqrt(3.6e6 / (W * H)));
  renderer.setPixelRatio(dpr);
  renderer.setSize(W, H, false);

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, W / H, 0.1, 6000);
  const plain = screenPass(`uniform float t; void main() {
    gl_FragColor = vec4(pow(mix(BG, mix(TEAL, ICE, 0.2), smoothstep(1.0, 0.0, distance(vUv, vec2(0.5 + 0.2 * sin(t), 0.4)))), vec3(1.0 / 2.2)), 1.0);
  }`, { t: { value: 0 } });
  scene.add(plain);

  const stage = {
    canvas, times: TIMES, ready: true, failed: false,
    pace: () => 1,
    setData() {},
    setQuality() {},
    render(t) {
      plain.material.uniforms.t.value = t;
      renderer.render(scene, camera);
    },
    dispose() {
      canvas.removeEventListener("webglcontextlost", lost);
      plain.material.dispose();
      renderer.dispose();
      renderer.forceContextLoss(); // hand the graphics memory back right away
    },
  };
  const lost = () => { stage.failed = true; };
  canvas.addEventListener("webglcontextlost", lost);

  await renderer.compileAsync(scene, camera);
  if (!forced && speedTest() > TOO_SLOW) {
    stage.dispose();
    return null;
  }
  return stage;

  // Draws a heavy moment a few times and returns the typical time, in ms.
  function speedTest() {
    const gl = renderer.getContext(), pixel = new Uint8Array(4), times = [];
    for (let i = 0; i < 5; i++) {
      const start = performance.now();
      stage.render(1.2);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // waits until the picture is really finished
      times.push(performance.now() - start);
    }
    return times.sort((a, b) => a - b)[2];
  }
}
