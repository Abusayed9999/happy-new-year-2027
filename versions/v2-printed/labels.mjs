// Draws the printed paper labels that blender/fireworks.py wraps round each firework.
// Run: node blender/labels.mjs <outDir>
import puppeteer from "puppeteer-core";
import { readFileSync } from "node:fs";
const out = process.argv[2];
const font = readFileSync("node_modules/@fontsource/dela-gothic-one/files/dela-gothic-one-latin-400-normal.woff2").toString("base64");
const B = "#1b3fae", R = "#ee3124", Y = "#ffcb05", G = "#00915a", W = "#fffdf6", K = "#17130f";

const pt = (a, r) => [Math.cos(a) * r, Math.sin(a) * r];
const petal = (a, r0, r1, w, c) => {
  const d = (a * 180) / Math.PI;
  return `<path transform="rotate(${d})" fill="${c}" d="M${r0} 0 Q${(r0 + r1) / 2} ${-w * .6} ${r1 - w} ${-w} A${w} ${w} 0 0 1 ${r1 - w} ${w} Q${(r0 + r1) / 2} ${w * .6} ${r0} 0Z"/>`;
};
const burst = (n, r0, r1, w, c, off = 0) => Array.from({ length: n }, (_, i) => petal(((i + off) / n) * Math.PI * 2, r0, r1, w, c)).join("");
const star = (r, k, n, c) => `<polygon fill="${c}" points="${Array.from({ length: n * 2 }, (_, i) => pt((i / n) * Math.PI - Math.PI / 2, i % 2 ? r * k : r).map((v) => v.toFixed(1)).join()).join(" ")}"/>`;
const at = (x, y, s, r = 0) => `<g transform="translate(${x} ${y}) rotate(${r})">${s}</g>`;
const word = (t, x, y, size, c, w) => `<text x="${x}" y="${y}" font-size="${size}" fill="${c}" text-anchor="middle" ${w ? `textLength="${w}" lengthAdjust="spacingAndGlyphs"` : ""}>${t}</text>`;
const rect = (x, y, w, h, c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`;

// Wrapped labels: the middle half of the width is what faces the camera.
const L = {
  rocket: [1600, 1100, rect(0, 0, 1600, 1100, B) + rect(0, 0, 1600, 60, Y) + rect(0, 1040, 1600, 60, Y)
    + [0, 800, 1600].map((x) => at(x, 430, burst(16, 50, 230, 26, Y) + burst(16, 36, 155, 16, R, .5) + `<circle r="48" fill="${W}"/>`)).join("")
    + [0, 800, 1600].map((x) => word("Big", x, 765, 120, W, 240) + word("Chrysanth", x, 875, 96, W, 520)).join("")],
  cone: [1600, 1000, rect(0, 0, 1600, 1000, G)
    + Array.from({ length: 16 }, (_, i) => `<polygon fill="${Y}" points="${i * 100},0 ${i * 100 + 50},0 ${i * 100 + 50},620 ${i * 100},620"/>`).join("")
    + rect(0, 600, 1600, 400, W) + rect(0, 600, 1600, 26, R) + rect(0, 950, 1600, 50, R)
    + [0, 800, 1600].map((x) => word("Wet", x, 762, 130, G, 250) + word("Willow", x, 905, 140, G, 420)).join("")],
  candle: [1000, 2400, rect(0, 0, 1000, 2400, W)
    + Array.from({ length: 14 }, (_, i) => `<polygon fill="${i % 2 ? R : B}" points="0,${i * 240 - 300} 1000,${i * 240 - 800} 1000,${i * 240 - 680} 0,${i * 240 - 180}"/>`).join("")
    + rect(0, 760, 1000, 1040, Y)
    + [0, 500, 1000].map((x) => at(x, 930, star(120, .5, 7, R)) + word("Seven", x, 1190, 118, K, 330)).join("")
    + [0, 500, 1000].map((x) => word("Sisters", x, 1330, 104, K, 350)
      + [[-105, 1450], [0, 1420], [105, 1450], [-105, 1580], [0, 1550], [105, 1580], [0, 1690]].map(([dx, y]) => at(x + dx, y, star(46, .5, 7, B))).join("")).join("")],
  pack: [1400, 1000, rect(0, 0, 1400, 1000, Y) + rect(40, 40, 1320, 920, G) + rect(75, 75, 1250, 850, Y)
    + at(700, 385, star(330, .62, 17, R) + star(235, .66, 13, W)) + `<g transform="translate(700 395)"><circle r="120" fill="${K}"/><circle cx="-44" cy="-22" r="24" fill="${W}"/><circle cx="44" cy="-22" r="24" fill="${W}"/><circle cx="-38" cy="-16" r="10" fill="${K}"/><circle cx="50" cy="-16" r="10" fill="${K}"/><path d="M-84 -66L-14 -44M84 -66L14 -44" stroke="${W}" stroke-width="14"/><path d="M-60 48Q0 8 60 48" fill="none" stroke="${W}" stroke-width="14"/></g>`
    + word("Bad Neighbour", 700, 865, 150, K, 1130)],
  wheel: [1000, 1000, rect(0, 0, 1000, 1000, W) + `<circle cx="500" cy="500" r="500" fill="${R}"/><circle cx="500" cy="500" r="440" fill="${W}"/>`
    + at(500, 500, Array.from({ length: 10 }, (_, i) => `<path transform="rotate(${i * 36})" fill="${i % 2 ? Y : B}" d="M0 0Q170 -190 420 -60L420 70Q190 -40 0 0Z"/>`).join(""))
    + rect(110, 390, 780, 220, W) + word("Dizzy", 500, 558, 200, R, 700)],
  shell: [1600, 800, rect(0, 0, 1600, 800, "#c99a5f")
    + Array.from({ length: 22 }, (_, i) => `<polygon fill="${i % 2 ? "#d8ad72" : "#bd8c50"}" opacity=".7" points="${i * 80 - 60},0 ${i * 80 + 30},0 ${i * 80 + 90},800 ${i * 80 - 10},800"/>`).join("")
    + rect(0, 60, 1600, 70, R) + rect(0, 670, 1600, 70, R)
    + rect(490, 215, 620, 370, R) + rect(508, 233, 584, 334, W)],
};
const b = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
await Promise.all(Object.entries(L).map(async ([k, [w, h, body]]) => {
  const p = await b.newPage();
  await p.setViewport({ width: w, height: h });
  await p.setContent(`<style>@font-face{font-family:D;src:url(data:font/woff2;base64,${font})}body{margin:0}text{font-family:D}</style><svg width="${w}" height="${h}" style="display:block">${body}</svg>`);
  await p.evaluate(() => document.fonts.load("40px D").then(() => document.fonts.ready));
  await p.screenshot({ path: `${out}/${k}.png` });
}));
await b.close();
console.log("labels", Object.keys(L).join(" "));
