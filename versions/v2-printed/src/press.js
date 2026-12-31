/* The printing press: every firework is a set of flat ink plates, multiplied onto the sheet.
   Everything is drawn from a seed, so the same poster can be reprinted at any size. */
export const INK = { blue: "#1b3fae", red: "#ee3124", yellow: "#ffcb05", green: "#00915a", black: "#17130f" };
const FACE = '"Dela Gothic One", "Nirmala UI", "Noto Sans", system-ui, sans-serif';
const TAU = Math.PI * 2;
const clamp = (v) => Math.max(0, Math.min(1, v));
const out = (v) => 1 - (1 - clamp(v)) ** 3;

export function rng(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Bare flecks where the ink didn't take. */
const flecks = (() => {
  const c = document.createElement("canvas"), r = rng(5);
  c.width = c.height = 320;
  const x = c.getContext("2d");
  for (let i = 0; i < 2600; i++) {
    x.globalAlpha = .25 + r() * .6;
    const s = r() < .04 ? 1.5 + r() * 1.6 : .5 + r() * .7;
    x.fillRect(r() * 320, r() * 320, s, s);
  }
  return c;
})();

export class Press {
  constructor(w, h, scale) {
    this.w = w; this.h = h; this.k = scale;
    this.u = Math.sqrt(w * h);
    const make = () => Object.assign(document.createElement("canvas"), { width: Math.round(w * scale), height: Math.round(h * scale) });
    this.print = make();
    this.tmp = make();
    this.p = this.print.getContext("2d");
    this.t = this.tmp.getContext("2d");
    this.p.fillStyle = "#fff";
    this.p.fillRect(0, 0, this.print.width, this.print.height);
  }

  plate(target, color, draw, { opaque = false, dx = 0, dy = 0 } = {}) {
    const t = this.t, k = this.k;
    t.setTransform(1, 0, 0, 1, 0, 0);
    t.globalCompositeOperation = "source-over";
    t.clearRect(0, 0, this.tmp.width, this.tmp.height);
    t.setTransform(k, 0, 0, k, dx * k, dy * k);
    t.fillStyle = t.strokeStyle = color;
    t.lineCap = "round";
    draw(t);
    if (!opaque) {
      t.setTransform(k, 0, 0, k, 0, 0);
      t.globalCompositeOperation = "destination-out";
      t.fillStyle = this.fleckPattern ||= t.createPattern(flecks, "repeat");
      t.fillRect(0, 0, this.w, this.h);
    }
    target.save();
    target.setTransform(1, 0, 0, 1, 0, 0);
    target.globalCompositeOperation = opaque ? "source-over" : "multiply";
    target.drawImage(this.tmp, 0, 0);
    target.restore();
  }

  /** Wood-type title: each line set to the full measure, the stack stretched to fill its box. */
  title(lines, box) {
    this.plate(this.p, INK.blue, (c) => {
      c.textBaseline = "alphabetic";
      c.font = `200px ${FACE}`;
      const m = lines.map((s) => {
        const b = c.measureText(s), w = b.actualBoundingBoxLeft + b.actualBoundingBoxRight;
        const f = Math.min(box.w / w, box.h * .62 / b.actualBoundingBoxAscent);
        return { s, f, sx: box.w / w, l: b.actualBoundingBoxLeft, a: b.actualBoundingBoxAscent, d: b.actualBoundingBoxDescent };
      });
      const gap = this.u * .016, natural = m.reduce((n, l) => n + (l.a + l.d) * l.f, 0);
      const v = Math.max(.6, Math.min(1.7, (box.h - gap * (lines.length - 1)) / natural));
      let y = box.y;
      for (const l of m) {
        const sy = l.f * v;
        c.save();
        c.translate(box.x, y + l.a * sy);
        c.scale(Math.min(l.sx, sy * 1.9), sy);
        c.fillText(l.s, l.l, 0);
        c.restore();
        y += (l.a + l.d) * sy + gap;
      }
    });
  }

  draw(target, e, t) { KINDS[e.kind].draw(this, target, e, t, rng(e.seed)); }
  commit(e) { this.draw(this.p, e, 1); }
}

const petal = (c, x, y, a, r0, r1, w) => {
  if (r1 - r0 < w) return;
  c.save();
  c.translate(x, y);
  c.rotate(a);
  c.beginPath();
  c.moveTo(r0, 0);
  c.quadraticCurveTo((r0 + r1) / 2, -w * .5, r1 - w, -w);
  c.arc(r1 - w, 0, w, -Math.PI / 2, Math.PI / 2);
  c.quadraticCurveTo((r0 + r1) / 2, w * .5, r0, 0);
  c.fill();
  c.restore();
};
const dot = (c, x, y, r) => { c.beginPath(); c.arc(x, y, Math.max(0, r), 0, TAU); c.fill(); };
const spiky = (c, x, y, rx, ry, n, k, a, r) => {
  c.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const q = (i % 2 ? k : 1) * (r ? .86 + r() * .28 : 1), b = a + (i / (n * 2)) * TAU;
    c.lineTo(x + Math.cos(b) * rx * q, y + Math.sin(b) * ry * q);
  }
  c.fill();
};
/** Dashed climb from the table to where it goes off. */
const climb = (P, target, e, t, x, y) => {
  const ox = e.ox * P.w, n = 13;
  P.plate(target, INK.black, (c) => {
    for (let i = 0; i < n * clamp(t); i++) {
      const f = i / n, g = f + .38 / n, X = (v) => ox + (x - ox) * v ** 1.6, Y = (v) => P.h + (y - P.h) * v;
      c.lineWidth = P.u * .0042;
      c.beginPath(); c.moveTo(X(f), Y(f)); c.lineTo(X(g), Y(g)); c.stroke();
    }
  });
};

const KINDS = {
  rocket: { time: 1.5, draw(P, T, e, t, r) {
    const x = e.x * P.w, y = e.y * P.h, S = P.u * .3 * e.s, a = r() * TAU, N = 22;
    climb(P, T, e, t / .3, x, y);
    const g = out((t - .28) / .6);
    if (g <= 0) return;
    P.plate(T, INK.yellow, (c) => { for (let i = 0; i < N; i++) petal(c, x, y, a + (i / N) * TAU, S * .16, S * g, S * .06); dot(c, x, y, S * .1); });
    P.plate(T, INK.red, (c) => {
      for (let i = 0; i < N; i++) {
        const b = a + ((i + .5) / N) * TAU;
        petal(c, x, y, b, S * .14, S * .7 * g, S * .042);
        if (g > .75) dot(c, x + Math.cos(b) * S * 1.02, y + Math.sin(b) * S * 1.02, S * .034 * (g - .75) * 4);
      }
    }, { dx: 3, dy: -2 });
  } },
  wheel: { time: 2.2, draw(P, T, e, t, r) {
    const x = e.x * P.w, y = e.y * P.h, S = P.u * .27 * e.s, a = r() * TAU + out(t) * TAU * 1.5, J = 17;
    climb(P, T, e, t / .2, x, y);
    const n = J * clamp((t - .15) / .7);
    const arms = (c, off, w) => {
      for (let k = 0; k < 6; k++) for (let j = 0; j < n; j++) {
        const b = a + (k / 6) * TAU + off + j * .17, d = S * (.1 + j * .055);
        petal(c, x + Math.cos(b) * d, y + Math.sin(b) * d, b + 1.15, 0, S * (.09 + j * .012), S * w * (.6 + j * .05));
      }
    };
    P.plate(T, INK.yellow, (c) => arms(c, .26, .034));
    P.plate(T, INK.green, (c) => { arms(c, 0, .03); dot(c, x, y, S * .09); }, { dx: -2, dy: 2 });
  } },
  cone: { time: 1.9, draw(P, T, e, t, r) {
    const x = e.ox * P.w, y = P.h + P.u * .02, N = 34;
    const arcs = Array.from({ length: N }, (_, i) => ({ vx: ((i / (N - 1)) * 2 - 1 + (r() - .5) * .08) * P.u * .36 * e.s, top: P.h * (.5 + r() * .4), end: .82 + r() * .5, w: P.u * (.0045 + r() * .004), g: i % 2 }));
    const plate = (g) => (c) => arcs.forEach((q) => {
      if (q.g !== g) return;
      const at = (v) => [x + q.vx * v, y - q.top * (1 - (v - .55) ** 2 / .3025)];
      const end = q.end * out(t * 1.05);
      for (let v = .05; v < end; v += .05) {
        c.lineWidth = q.w * (.5 + v);
        c.beginPath(); c.moveTo(...at(v)); c.lineTo(...at(Math.min(end, v + .03))); c.stroke();
      }
      dot(c, ...at(end), q.w * 2.3);
    });
    P.plate(T, INK.green, plate(0));
    P.plate(T, INK.yellow, plate(1), { dx: 2, dy: 2 });
  } },
  candle: { time: 2.6, draw(P, T, e, t, r) {
    const dir = e.ox > .5 ? -1 : 1, x0 = e.ox * P.w;
    const stars = Array.from({ length: 7 }, (_, i) => ({ i, x: x0 + dir * P.w * (.02 + i * .085) * e.s + (r() - .5) * P.u * .04, y: P.h * (.82 - Math.sin((i + .6) / 7 * 2.5) * .66) + (r() - .5) * P.u * .05, s: P.u * (.055 + r() * .03), a: r() * TAU }));
    const plate = (list, k, n) => (c) => list.forEach((s) => { const g = out((t * 7.6 - s.i) / 1.1); if (g > 0) spiky(c, s.x, s.y, s.s * k * g, s.s * k * g, n, .5, s.a + (1 - g) * 2); });
    P.plate(T, INK.red, plate(stars.filter((s) => s.i % 2 === 0), 1.15, 7));
    P.plate(T, INK.blue, plate(stars.filter((s) => s.i % 2), 1.15, 7));
    P.plate(T, INK.yellow, plate(stars, .75, 7), { dx: 4, dy: 3, opaque: true });
  } },
  pack: { time: 2, draw(P, T, e, t, r) {
    const N = 30, b = Array.from({ length: N }, () => ({ at: r() * .8, x: clamp(e.ox + (r() + r() - 1) * .62) * P.w, y: P.h * (1 - r() ** 1.5 * .62), s: P.u * (.02 + r() * .05), a: r() * TAU, n: 8 + (r() * 5 | 0) }));
    const on = (q) => out((t - q.at) / .09);
    const bits = Array.from({ length: 90 }, () => ({ at: r() * .85, x: clamp(e.ox + (r() + r() - 1) * .8) * P.w, y: P.h * (1 - r() ** 1.3 * .8), a: r() * TAU, w: P.u * (.004 + r() * .009), h: P.u * (.003 + r() * .005) }));
    P.plate(T, INK.yellow, (c) => b.forEach((q) => spiky(c, q.x, q.y, q.s * 1.35 * on(q), q.s * 1.35 * on(q), q.n, .58, q.a)));
    P.plate(T, INK.red, (c) => {
      b.forEach((q) => spiky(c, q.x, q.y, q.s * .85 * on(q), q.s * .85 * on(q), q.n, .5, q.a + .2));
      bits.forEach((q) => { if (t < q.at) return; c.save(); c.translate(q.x, q.y); c.rotate(q.a); c.fillRect(-q.w, -q.h, q.w * 2, q.h * 2); c.restore(); });
    }, { dx: 3, dy: 2 });
  } },
  shell: { time: 1.7, draw(P, T, e, t, r) {
    const { pts, w, h } = letters(e.text, P.w * (P.w / P.h < 1.05 ? .66 : .42), P.u * .13);
    const rx = w / 2 + P.u * .07, ry = h / 2 + P.u * .065;
    const x = Math.max(rx * .98, Math.min(P.w - rx * .98, e.x * P.w)), y = Math.max(ry, Math.min(P.h - ry, e.y * P.h));
    climb(P, T, e, t / .25, x, y);
    const g = out((t - .22) / .5), a = r() * TAU;
    if (g <= 0) return;
    // A blank is struck first so the name always reads, whatever is printed below it.
    P.plate(T, "#fff", (c) => spiky(c, x, y, rx * 1.09 * g, ry * 1.16 * g, 38, .84, a, rng(e.seed)), { opaque: true });
    P.plate(T, INK.yellow, (c) => spiky(c, x, y, rx * g, ry * g, 38, .82, a, rng(e.seed)));
    P.plate(T, INK.red, (c) => pts.forEach(([px, py, d]) => { const q = out((t - .3) / .55); dot(c, x + px * q, y + py * q, d * .53 * Math.min(1, q * 1.4)); }));
  } },
};
export const time = (kind) => KINDS[kind].time;

const cache = new Map();
/** Text broken into printer's dots. */
function letters(text, maxW, maxH) {
  const key = [text, maxW | 0, maxH | 0].join();
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true });
  x.font = `160px ${FACE}`;
  const m = x.measureText(text), w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  c.width = Math.ceil(w) + 4; c.height = Math.ceil(h) + 4;
  x.font = `160px ${FACE}`;
  x.fillText(text, m.actualBoundingBoxLeft + 2, m.actualBoundingBoxAscent + 2);
  const d = x.getImageData(0, 0, c.width, c.height).data, s = Math.min(maxW / w, maxH / h), step = 8.5, pts = [];
  for (let j = 0, row = 0; j < c.height; j += step * .87, row++)
    for (let i = (row % 2) * step / 2; i < c.width; i += step)
      if (d[((j | 0) * c.width + (i | 0)) * 4 + 3] > 110) pts.push([(i - c.width / 2) * s, (j - c.height / 2) * s, step * s]);
  const v = { pts, w: w * s, h: h * s };
  cache.set(key, v);
  return v;
}
