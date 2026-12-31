import * as THREE from "three";

const CAP = 90000;
const STRIDE = 14; // origin3 velocity3 color3 | birth life size drag | gravity
const rand = (a, b) => a + Math.random() * (b - a);

export const PALETTE = ["#ff3d78", "#ffb01f", "#23d6c8", "#a98bff", "#ff7a3d", "#fff0c9", "#5aa8ff"].map((c) => new THREE.Color(c));
const pick = (a) => a[(Math.random() * a.length) | 0];

/** Every spark's path is solved in the vertex shader from its launch values, so the CPU only writes new sparks. */
export class Fireworks {
  constructor(onBurst) {
    this.onBurst = onBurst;
    this.time = 0;
    this.head = 0;
    this.pending = [];
    this.data = new Float32Array(CAP * STRIDE);
    for (let i = 0; i < CAP; i++) this.data[i * STRIDE + 9] = -1e4;
    this.ib = new THREE.InterleavedBuffer(this.data, STRIDE).setUsage(THREE.DynamicDrawUsage);
    const g = new THREE.BufferGeometry();
    const at = (n, size, off) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.ib, size, off));
    at("position", 3, 0);
    at("aV", 3, 3);
    at("aC", 3, 6);
    at("aT", 4, 9);
    at("aG", 1, 13);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uH: { value: 800 } },
      vertexShader: /* glsl */ `
        attribute vec3 aV, aC; attribute vec4 aT; attribute float aG;
        uniform float uTime, uH; varying vec3 vC;
        void main() {
          float t = uTime - aT.x;
          if (t < 0. || t > aT.y) { gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 0.; vC = vec3(0.); return; }
          float k = aT.w, e = (1. - exp(-k * t)) / k;
          vec3 p = position + aV * e;
          p.y -= aG * t * t;
          vec4 mv = modelViewMatrix * vec4(p, 1.);
          gl_Position = projectionMatrix * mv;
          float f = t / aT.y;
          float tw = .7 + .3 * sin(uTime * 38. + position.x * 91. + aV.x * 57. + aV.y * 31.);
          float fade = (1. - f * f) * mix(1., tw, smoothstep(.35, .8, f));
          float px = aT.z * projectionMatrix[1][1] * uH * .5 / max(.1, -mv.z);
          gl_PointSize = max(px, 1.5);
          vC = aC * fade * min(1., px / 1.5) + vec3(1.6) * exp(-t * 9.);
          vC *= fade;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vC;
        void main() {
          float d = length(gl_PointCoord - .5) * 2.;
          gl_FragColor = vec4(vC * pow(max(0., 1. - d), 1.6), 1.);
        }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    // The same sparks are drawn to the screen, the water mirror and the foil's reflection map, all different sizes.
    this.points.onBeforeRender = (r) => {
      const rt = r.getRenderTarget();
      this.mat.uniforms.uH.value = rt ? rt.height : r.domElement.height;
      this.mat.uniformsNeedUpdate = true;
    };
  }

  spark(o, vx, vy, vz, c, gain, birth, life, size, drag, grav) {
    const i = this.head * STRIDE, d = this.data;
    d[i] = o.x; d[i + 1] = o.y; d[i + 2] = o.z;
    d[i + 3] = vx; d[i + 4] = vy; d[i + 5] = vz;
    d[i + 6] = c.r * gain; d[i + 7] = c.g * gain; d[i + 8] = c.b * gain;
    d[i + 9] = birth; d[i + 10] = life; d[i + 11] = size; d[i + 12] = drag; d[i + 13] = grav;
    this.head = (this.head + 1) % CAP;
    this.dirty = (this.dirty || 0) + 1;
  }

  /** Send a shell from the water to `to`, then open it as `kind`. */
  launch(to, { kind, color, points, delay = 0, power = 1 } = {}) {
    const T = 0.95, k = 1.3, born = this.time + delay;
    const from = new THREE.Vector3(to.x + rand(-1.5, 1.5), 0.1, to.z);
    const s = k / (1 - Math.exp(-k * T));
    const v = to.clone().sub(from).multiplyScalar(s);
    const gold = PALETTE[5];
    for (let i = 0; i < 34; i++)
      this.spark(from, v.x + rand(-.12, .12), v.y, v.z, gold, 1.5 * (1 - i / 34), born + i * 0.014, T - i * 0.014, 0.2, k, 0);
    this.pending.push({ at: born + T, to: to.clone(), kind, color, points, power });
  }

  burst({ to, kind, color, points, power }) {
    const c = color || pick(PALETTE), c2 = pick(PALETTE), now = this.time;
    kind = kind || pick(["peony", "peony", "willow", "ring", "palm", "double"]);
    const star = (x, y, z, col, life, size, drag, grav, trail, gap = 0.028) => {
      for (let j = 0; j < trail; j++)
        this.spark(to, x, y, z, col, 2.6 * Math.pow(1 - j / trail, 1.4), now + j * gap, life, size * (1 - 0.5 * j / trail), drag, grav);
    };
    const dir = () => {
      const y = rand(-1, 1), a = rand(0, 6.2832), r = Math.sqrt(1 - y * y);
      return [r * Math.cos(a), y, r * Math.sin(a)];
    };
    if (kind === "text") {
      const k = 3.2, size = Math.max(.09, .0165 * Math.max(...points.map((p) => p[0])));
      for (const [x, y, u] of points) {
        const col = c.clone().lerp(c2, u);
        for (let j = 0; j < 2; j++)
          this.spark(to, x * k, y * k, rand(-.2, .2), col, j ? .5 : 2.3, now + j * .06, rand(4.2, 5.4), size, k, 0.012);
      }
    } else if (kind === "ring") {
      const tilt = new THREE.Euler(rand(-.9, .9), rand(-.6, .6), 0), v = new THREE.Vector3();
      for (let i = 0; i < 80; i++) {
        const a = (i / 80) * 6.2832;
        v.set(Math.cos(a), Math.sin(a), 0).applyEuler(tilt).multiplyScalar(9 * power);
        star(v.x, v.y, v.z, c, 2, .3, 1.7, .22, 10);
      }
      for (let i = 0; i < 50; i++) { const d = dir(), s = 3.6 * power; star(d[0] * s, d[1] * s, d[2] * s, c2, 1.7, .26, 1.7, .22, 6); }
    } else if (kind === "willow") {
      for (let i = 0; i < 110; i++) { const d = dir(), s = rand(5.5, 7.5) * power; star(d[0] * s, d[1] * s + 1, d[2] * s, PALETTE[1], rand(2.8, 3.8), .2, 1.4, .42, 22, .036); }
    } else if (kind === "palm") {
      for (let i = 0; i < 22; i++) { const d = dir(), s = rand(8, 10) * power; star(d[0] * s, Math.abs(d[1]) * s * .8 + 1, d[2] * s, c, 2.6, .42, 1.5, .5, 34, .02); }
    } else {
      for (let i = 0; i < 170; i++) { const d = dir(), s = rand(9, 10) * power; star(d[0] * s, d[1] * s, d[2] * s, c, rand(1.7, 2.4), .28, 1.7, .26, 11); }
      if (kind === "double") for (let i = 0; i < 90; i++) { const d = dir(), s = 4.6 * power; star(d[0] * s, d[1] * s, d[2] * s, c2, rand(1.8, 2.5), .28, 1.7, .22, 8); }
    }
    this.onBurst?.(to, c, kind);
  }

  update(dt) {
    this.time += dt;
    for (let i = this.pending.length - 1; i >= 0; i--)
      if (this.pending[i].at <= this.time) this.burst(this.pending.splice(i, 1)[0]);
    this.mat.uniforms.uTime.value = this.time;
    if (this.dirty) {
      const n = Math.min(this.dirty, CAP), start = (this.head - n + CAP) % CAP;
      this.ib.clearUpdateRanges();
      if (start + n <= CAP) this.ib.addUpdateRange(start * STRIDE, n * STRIDE);
      else {
        this.ib.addUpdateRange(start * STRIDE, (CAP - start) * STRIDE);
        this.ib.addUpdateRange(0, (start + n - CAP) * STRIDE);
      }
      this.ib.needsUpdate = true;
      this.dirty = 0;
    }
  }
}

/** Sample any text, in any script, into spark targets that fit maxW x maxH world units. */
export function textPoints(text, maxW, maxH) {
  const c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true });
  const font = '110px "Bagel Fat One", "Nirmala UI", "Noto Sans", system-ui, sans-serif';
  x.font = font;
  c.width = Math.ceil(x.measureText(text).width) + 40;
  c.height = 190;
  x.font = font;
  x.textBaseline = "middle";
  x.fillText(text, 20, 95);
  const px = x.getImageData(0, 0, c.width, c.height).data, all = [];
  let x0 = 1e9, x1 = 0, y0 = 1e9, y1 = 0;
  for (let j = 0; j < c.height; j += 3)
    for (let i = 0; i < c.width; i += 3)
      if (px[(j * c.width + i) * 4 + 3] > 128) {
        all.push([i, j]);
        x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j);
      }
  const s = Math.min(maxW / (x1 - x0 || 1), maxH / (y1 - y0 || 1)), keep = Math.min(1, 2600 / all.length);
  return all.filter(() => Math.random() < keep)
    .map(([i, j]) => [(i - (x0 + x1) / 2) * s, ((y0 + y1) / 2 - j) * s, (i - x0) / (x1 - x0 || 1)]);
}
