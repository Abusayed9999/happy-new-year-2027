import * as THREE from "three";

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[(Math.random() * a.length) | 0];

// Colours real shells burn: strontium, barium, copper, sodium, magnesium, charcoal
export const SALTS = {
  red: new THREE.Color(1, .10, .05), green: new THREE.Color(.16, 1, .22), blue: new THREE.Color(.16, .30, 1),
  gold: new THREE.Color(1, .50, .13), white: new THREE.Color(1, .88, .72), violet: new THREE.Color(.62, .18, 1), ember: new THREE.Color(1, .36, .07),
};
const MAIN = [SALTS.red, SALTS.green, SALTS.blue, SALTS.gold, SALTS.white, SALTS.violet];

/** A ring buffer of instances whose whole flight is worked out on the GPU. */
class Pool {
  constructor(cap, stride, birth) {
    this.cap = cap; this.stride = stride; this.head = 0; this.dirty = 0;
    this.data = new Float32Array(cap * stride);
    for (let i = 0; i < cap; i++) this.data[i * stride + birth] = -1e4;
    this.ib = new THREE.InstancedInterleavedBuffer(this.data, stride).setUsage(THREE.DynamicDrawUsage);
  }
  push(...v) { this.data.set(v, this.head * this.stride); this.head = (this.head + 1) % this.cap; this.dirty++; }
  flush() {
    if (!this.dirty) return;
    const n = Math.min(this.dirty, this.cap), s = (this.head - n + this.cap) % this.cap, k = this.stride;
    this.ib.clearUpdateRanges();
    if (s + n <= this.cap) this.ib.addUpdateRange(s * k, n * k);
    else { this.ib.addUpdateRange(s * k, (this.cap - s) * k); this.ib.addUpdateRange(0, (s + n - this.cap) * k); }
    this.ib.needsUpdate = true;
    this.dirty = 0;
  }
}

const FLIGHT = /* glsl */ `
  attribute vec3 aO, aV; attribute vec4 aC, aT; attribute vec3 aK;
  uniform float uTime; uniform vec2 uRes;
  // aC: rgb, strobe   aT: birth, life, width, drag   aK: gravity, trail seconds, seed
  vec3 fly(float t) {
    float e = (1. - exp(-aT.w * t)) / aT.w;
    vec3 p = aO + aV * e;
    p.y -= aK.x * (t - e) / aT.w;                    // falls, but the air limits how fast
    p.x += .10 * max(0., t - .5) * max(0., t - .5);  // light wind
    return p;
  }`;
const FLIGHT_LAYOUT = [["aO", 3], ["aV", 3], ["aC", 4], ["aT", 4], ["aK", 3]];

export class Fireworks {
  constructor(onBurst, smokeTexture) {
    this.onBurst = onBurst;
    this.time = 0;
    this.pending = [];
    this.group = new THREE.Group();
    this.uniforms = { uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } };
    const add = (geo, mat, order) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      // The same sparks go to the screen, the water and the foil's reflection map, all different sizes.
      mesh.onBeforeRender = (r) => {
        const rt = r.getRenderTarget();
        rt ? this.uniforms.uRes.value.set(rt.width, rt.height) : r.getDrawingBufferSize(this.uniforms.uRes.value);
        mat.uniformsNeedUpdate = true;
      };
      this.group.add(mesh);
    };
    const instanced = (base, pool, layout) => {
      const g = new THREE.InstancedBufferGeometry();
      g.setIndex(base.index);
      g.setAttribute("position", base.attributes.position);
      if (base.attributes.uv) g.setAttribute("uv", base.attributes.uv);
      let o = 0;
      for (const [n, s] of layout) { g.setAttribute(n, new THREE.InterleavedBufferAttribute(pool.ib, s, o)); o += s; }
      g.instanceCount = pool.cap;
      return g;
    };

    /* Stars: one continuous burning streak each, bent by drag and gravity */
    const SEG = 14, pos = [], idx = [];
    for (let i = 0; i <= SEG; i++) pos.push(i / SEG, -1, 0, i / SEG, 1, 0);
    for (let i = 0; i < SEG; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    const strip = new THREE.BufferGeometry();
    strip.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    strip.setIndex(idx);
    this.stars = new Pool(5200, 17, 10);
    add(instanced(strip, this.stars, FLIGHT_LAYOUT), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: this.uniforms,
      vertexShader: FLIGHT + /* glsl */ `
        varying vec3 vC; varying float vS, vA, vHead;
        void main() {
          float t = uTime - aT.x, s = position.x, dead = max(0., t - aT.y);
          vC = aC.rgb; vS = position.y; vA = vHead = 0.;
          if (t < 0. || dead > aK.y) { gl_Position = vec4(2., 2., 2., 1.); return; }
          float q = max(0., t - s * aK.y);                    // how old this bit of trail is
          vec4 a = projectionMatrix * viewMatrix * vec4(fly(q), 1.);
          vec4 b = projectionMatrix * viewMatrix * vec4(fly(q + .02), 1.);
          vec2 dir = (b.xy / b.w - a.xy / a.w) * uRes;
          dir = length(dir) > 1e-4 ? normalize(dir) : vec2(0., 1.);
          float px = aT.z * projectionMatrix[1][1] * uRes.y * .5 / a.w;
          float w = max(px * (1. - s * .55), 1.1);
          a.xy += vec2(-dir.y, dir.x) * position.y * w * 2. / uRes * a.w;
          gl_Position = a;
          float f = clamp(t / aT.y, 0., 1.);
          float r = fract(sin(floor(uTime * 24.) * 12.9 + aK.z * 78.) * 43758.5);
          float strobe = mix(1., step(.55, r) * 2.4, smoothstep(.45, .7, f) * aC.w);
          float burn = (1. - smoothstep(.72, 1., q / aT.y)) * step(q, aT.y);
          vHead = exp(-s * 16.) * strobe * burn * step(dead, 0.);
          vA = pow(1. - s, 1.7) * burn * min(1., px / 1.1) * mix(1., .75, f);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vC; varying float vS, vA, vHead;
        void main() {
          float d = max(0., 1. - abs(vS)), core = pow(d, 5.);
          vec3 c = vC * (vA * 1.5 + vHead * 5.) * d * d + mix(vC, vec3(1.), .75) * core * (vA * .55 + vHead * 6.);
          gl_FragColor = vec4(c, 1.);
        }`,
    }), 6);

    /* Embers: tiny sparks shed along the way, flickering out */
    const quad = new THREE.PlaneGeometry(2, 2);
    this.embers = new Pool(26000, 17, 10);
    add(instanced(quad, this.embers, FLIGHT_LAYOUT), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: this.uniforms,
      vertexShader: FLIGHT + /* glsl */ `
        varying vec3 vC; varying vec2 vP;
        void main() {
          float t = uTime - aT.x, f = t / aT.y;
          vC = vec3(0.); vP = position.xy;
          if (f < 0. || f > 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
          vec3 p = fly(t) + .05 * t * vec3(sin(t * 3. + aK.z * 40.), sin(t * 2.3 + aK.z * 70.), 0.) * aK.y;
          vec4 a = projectionMatrix * viewMatrix * vec4(p, 1.);
          float px = aT.z * projectionMatrix[1][1] * uRes.y * .5 / a.w, w = max(px, 1.2);
          a.xy += position.xy * w * 2. / uRes * a.w;
          gl_Position = a;
          float n = fract(sin(floor(uTime * 30.) * 7.7 + aK.z * 311.) * 43758.5);
          vC = aC.rgb * mix(1., n * n * 2.6, aC.w) * pow(1. - f, 1.4) * min(1., px * px / 1.44);
        }`,
      fragmentShader: "varying vec3 vC; varying vec2 vP; void main() { float d = max(0., 1. - length(vP)); gl_FragColor = vec4(vC * d * d * 2.4, 1.); }",
    }), 5);

    /* Smoke: a volume puff rendered in Blender, lit by whatever is burning near it */
    this.smoke = new Pool(260, 16, 9);
    this.air = { value: new THREE.Color() };
    add(instanced(quad, this.smoke, [["aO", 3], ["aV", 3], ["aC", 3], ["aT", 4], ["aK", 3]]), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uTime: this.uniforms.uTime, uMap: { value: smokeTexture }, uAir: this.air },
      vertexShader: /* glsl */ `
        attribute vec3 aO, aV, aC, aK; attribute vec4 aT; uniform float uTime; varying vec2 vUv; varying vec3 vC; varying float vA;
        void main() {
          float t = uTime - aT.x, f = t / aT.y;
          vUv = uv; vC = vec3(0.); vA = 0.;
          if (f < 0. || f > 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
          vec3 p = aO + aV * (1. - exp(-1.6 * t)) / 1.6 + vec3(.34, -.05, 0.) * t;
          float r = aK.x * (.35 + 1.1 * (1. - exp(-t * .9)) + t * .10), a = aK.y + t * aK.z;
          vec4 v = viewMatrix * vec4(p, 1.);
          v.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy * r;
          gl_Position = projectionMatrix * v;
          vC = aC * (exp(-t * 2.2) * 1.1 + exp(-t * .8) * .16);
          vA = aT.z * smoothstep(0., .12, f) * pow(1. - f, 1.5);
        }`,
      fragmentShader: "uniform sampler2D uMap; uniform vec3 uAir; varying vec2 vUv; varying vec3 vC; varying float vA; void main() { vec4 s = texture2D(uMap, vUv); gl_FragColor = vec4((uAir + vC) * (.45 + .75 * s.r), s.a * vA); }",
    }), 4);
  }

  star(o, x, y, z, c, { gain = 1, strobe = 0, at = 0, life = 2, w = .035, drag = 1.5, g = 1.6, trail = .5 } = {}) {
    this.stars.push(o.x, o.y, o.z, x, y, z, c.r * gain, c.g * gain, c.b * gain, strobe, this.time + at, life, w, drag, g, trail, Math.random());
  }
  ember(o, x, y, z, c, { gain = 1, flick = 1, at = 0, life = 1, w = .03, drag = 2.2, g = 1.4, drift = 1 } = {}) {
    this.embers.push(o.x, o.y, o.z, x, y, z, c.r * gain, c.g * gain, c.b * gain, flick, this.time + at, life, w, drag, g, drift, Math.random());
  }
  puff(o, x, y, z, c, { at = 0, life = 7, alpha = .3, r = 1.5 } = {}) {
    this.smoke.push(o.x, o.y, o.z, x, y, z, c.r, c.g, c.b, this.time + at, life, alpha, 0, r, Math.random() * 6.28, rand(-.12, .12));
  }
  /** Where a star thrown at v ends up t seconds later; used to shed embers along its path. */
  along(o, x, y, z, drag, g, t) {
    const e = (1 - Math.exp(-drag * t)) / drag;
    return new THREE.Vector3(o.x + x * e, o.y + y * e - g * (t - e) / drag, o.z + z * e);
  }

  launch(to, { kind, color, points, delay = 0, power = 1 } = {}) {
    const T = 1.15, k = .9, from = new THREE.Vector3(to.x + rand(-1.2, 1.2), .05, to.z);
    const v = to.clone().sub(from).multiplyScalar(k / (1 - Math.exp(-k * T)));
    this.star(from, v.x, v.y, v.z, SALTS.ember, { gain: .55, at: delay, life: T, w: .03, drag: k, g: 0, trail: .3 });
    for (let i = 0; i < 46; i++) {
      const t = (i / 46) * T * .95, p = this.along(from, v.x, v.y, v.z, k, 0, t);
      this.ember(p, rand(-.25, .25), rand(-.7, .1), rand(-.2, .2), SALTS.ember, { gain: .8, at: delay + t, life: rand(.2, .65), w: .022 });
    }
    this.pending.push({ at: this.time + delay + T, to: to.clone(), kind, color, points, power });
  }

  burst({ to, kind, color, points, power: P }) {
    const c = color || pick(MAIN);
    let c2 = pick(MAIN);
    if (c2 === c) c2 = SALTS.gold;
    kind = kind || pick(["peony", "chrysanthemum", "willow", "brocade", "palm", "ring", "strobe"]);
    const dir = () => { const y = rand(-1, 1), a = rand(0, 6.2832), r = Math.sqrt(1 - y * y); return [r * Math.cos(a), y, r * Math.sin(a)]; };
    const shell = (n, speed, spread, col, o, shed = 0, shedCol = SALTS.ember) => {
      for (let i = 0; i < n; i++) {
        const d = dir(), s = speed * P * rand(1 - spread, 1), life = o.life * rand(.82, 1.12);
        this.star(to, d[0] * s, d[1] * s, d[2] * s, col, { ...o, life });
        for (let j = 0; j < shed; j++) {
          const t = rand(.25, life * .97), p = this.along(to, d[0] * s, d[1] * s, d[2] * s, o.drag, o.g, t);
          this.ember(p, rand(-.2, .2), rand(-.5, .1), rand(-.2, .2), shedCol, { gain: 1.1, at: t, life: rand(.3, 1.3), w: .022 });
        }
      }
    };
    // the white-hot instant it opens
    this.ember(to, 0, 0, 0, SALTS.white, { gain: 9, flick: 0, life: .16, w: 1.5 * P, g: 0, drift: 0 });

    if (kind === "text") {
      const k = 3;
      for (const [x, y, u] of points) {
        const col = c.clone().lerp(c2, u);
        this.ember(to, x * k, y * k, rand(-.1, .1), col, { gain: 1.5, flick: .5, life: rand(4.6, 6), w: points.size, drag: k, g: .06, drift: .3 });
        if (Math.random() < .3) this.ember(new THREE.Vector3(to.x + x, to.y + y, to.z), 0, -.2, 0, col, { at: rand(1, 3.4), life: rand(.5, 1.4), w: .02 });
      }
    } else if (kind === "willow") shell(120, 6.4, .3, SALTS.gold, { gain: .62, life: 3.9, w: .024, drag: 1.05, g: 1.9, trail: 1.5 }, 26);
    else if (kind === "brocade") shell(150, 8, .16, SALTS.gold, { gain: .8, life: 3, w: .026, drag: 1.5, g: 1.7, trail: 1.1, strobe: .8 }, 20, SALTS.white);
    else if (kind === "palm") {
      shell(20, 9, .2, SALTS.gold, { gain: 1.25, life: 2.7, w: .06, drag: 1.3, g: 2.3, trail: 1.2 }, 90);
      shell(40, 3, .4, c, { life: 1.4, w: .034, drag: 1.8, g: 1.2, trail: .3 });
    } else if (kind === "ring") {
      const e = new THREE.Euler(rand(-1.1, 1.1), rand(-.7, .7), 0), v = new THREE.Vector3();
      for (let i = 0; i < 64; i++) {
        const a = (i / 64) * 6.2832;
        v.set(Math.cos(a), Math.sin(a), 0).applyEuler(e).multiplyScalar(8.4 * P * rand(.97, 1));
        this.star(to, v.x, v.y, v.z, c, { life: 1.9, w: .04, drag: 1.6, g: 1.5, trail: .3 });
      }
      shell(70, 4, .3, c2, { life: 1.8, w: .032, drag: 1.7, g: 1.4, trail: .35 });
    } else if (kind === "strobe") shell(130, 7.6, .35, SALTS.white, { gain: .8, life: 3, w: .036, drag: 1.7, g: 1.2, trail: .12, strobe: 1 });
    else if (kind === "peony") {
      shell(190, 9.4, .1, c, { life: 1.9, w: .04, drag: 1.75, g: 1.5, trail: .26 });
      shell(80, 4.6, .2, c2, { life: 1.7, w: .036, drag: 1.75, g: 1.4, trail: .24 });
    } else {
      shell(200, 9.6, .1, c, { gain: .9, life: 2.5, w: .032, drag: 1.5, g: 1.6, trail: .85 }, 5, SALTS.gold);
      shell(50, 3.6, .3, SALTS.white, { life: 1.3, w: .03, drag: 1.8, g: 1.2, trail: .2, strobe: 1 });
    }

    const tone = kind === "willow" || kind === "brocade" || kind === "palm" ? SALTS.gold : c;
    for (let i = 0; i < (kind === "text" ? 6 : 13); i++) {
      const d = dir(), s = rand(.8, 3.4) * P;
      this.puff(to, d[0] * s, d[1] * s, d[2] * s - 1, tone, { at: rand(0, .25), life: rand(5, 9), alpha: rand(.14, .3), r: rand(1.3, 2.4) * P });
    }
    this.onBurst?.(to, tone, kind);
  }

  update(dt) {
    this.time += dt;
    for (let i = this.pending.length - 1; i >= 0; i--) if (this.pending[i].at <= this.time) this.burst(this.pending.splice(i, 1)[0]);
    this.uniforms.uTime.value = this.time;
    this.stars.flush(); this.embers.flush(); this.smoke.flush();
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
  for (let j = 0; j < c.height; j += 2)
    for (let i = 0; i < c.width; i += 2)
      if (px[(j * c.width + i) * 4 + 3] > 128) {
        all.push([i + rand(-1, 1), j + rand(-1, 1)]);
        x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j);
      }
  const s = Math.min(maxW / (x1 - x0 || 1), maxH / (y1 - y0 || 1)), keep = Math.min(1, 3400 / all.length);
  const pts = all.filter(() => Math.random() < keep).map(([i, j]) => [(i - (x0 + x1) / 2) * s, ((y0 + y1) / 2 - j) * s, (i - x0) / (x1 - x0 || 1)]);
  pts.size = Math.max(.03, (x1 - x0) * s * .0052);
  return pts;
}
