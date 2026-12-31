import { Press, time } from "./press.js";
import * as sound from "./sound.js";
import meta from "../assets/fireworks/fireworks.json";
import rocket from "../assets/fireworks/rocket.webp";
import wheel from "../assets/fireworks/wheel.webp";
import cone from "../assets/fireworks/cone.webp";
import candle from "../assets/fireworks/candle.webp";
import pack from "../assets/fireworks/pack.webp";
import shell from "../assets/fireworks/shell.webp";
import matchImg from "../assets/fireworks/match.webp";

const $ = (s) => document.querySelector(s);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const NS = "http://www.w3.org/2000/svg";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// fuse: curve from where it leaves the paper, in model units
const RACK = [
  { kind: "rocket", name: "Big Chrysanth", img: rocket, fuse: [-.02, .22, -.34, .1, -.3, .42] },
  { kind: "wheel", name: "Dizzy", img: wheel, fuse: [.02, -.2, .16, -.2, .1, -.46] },
  { kind: "cone", name: "Wet Willow", img: cone, fuse: [0, -.22, .2, -.12, .2, -.4] },
  { kind: "shell", name: "Name shell", img: shell, fuse: [-.04, -.2, .22, -.16, .2, -.44] },
  { kind: "candle", name: "Seven Sisters", img: candle, fuse: [0, -.24, -.2, -.14, -.18, -.42] },
  { kind: "pack", name: "Bad Neighbour", img: pack, fuse: [.16, -.04, .02, -.26, .2, -.42] },
];

/* ---------- Links ---------- */
const enc = (s) => encodeURIComponent(s.trim()).replace(/-/g, "%2D").replace(/%20/g, "-");
const dec = (s) => decodeURIComponent(s.replace(/-/g, "%20"));
const guest = (() => {
  const m = location.hash.match(/^#to-(.+?)(?:--from-(.+))?$/);
  try { return m && dec(m[1]).slice(0, 16); } catch { return null; }
})();
const linkable = /^https?:$/.test(location.protocol) && self === top;

/* ---------- The rack ---------- */
const rack = $("#rack");
RACK.forEach((f) => {
  const m = meta.items[f.kind], li = document.createElement("li");
  li.style.setProperty("--w", m.w);
  li.className = f.kind;
  const b = document.createElement("button");
  b.type = "button";
  b.setAttribute("aria-label", `Light ${f.name}`);
  const img = new Image();
  img.src = f.img; img.alt = ""; img.draggable = false;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${m.w} ${meta.height}`);
  const x = m.fx * m.w, y = m.fy * meta.height, q = f.fuse;
  svg.innerHTML = `<path class="cord" pathLength="1" d="M${x} ${y}c${q.join(" ")}"/><g class="spark"><path d="${Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * 6.283, r = i % 2 ? .16 : .1; return `M${Math.cos(a) * .045} ${Math.sin(a) * .045}L${Math.cos(a) * r} ${Math.sin(a) * r}`; }).join("")}"/></g>`;
  b.append(img, svg);
  li.append(b);
  const cap = document.createElement("span");
  cap.textContent = f.name;
  li.append(cap);
  if (f.kind === "shell") li.append($("#label"));
  rack.append(li);
  f.li = li; f.btn = b; f.cord = svg.querySelector(".cord"); f.spark = svg.querySelector(".spark");
  b.addEventListener("click", (e) => light(f, e));
});
const input = $("#who");

/* ---------- The sheet ---------- */
const canvas = $("#sheet"), view = canvas.getContext("2d");
let press, prints = [], live = [], size = {};
const narrow = () => size.w / size.h < 1.05;

function setTitle(P, top, bottom, side) {
  const g = guest?.toUpperCase();
  const lines = g ? (P.w / P.h < 1.05 ? ["HAPPY", "NEW YEAR", g] : ["HAPPY NEW YEAR", g]) : P.w / P.h < 1.05 ? ["HAPPY", "NEW", "YEAR", "2027"] : ["HAPPY NEW", "YEAR 2027"];
  P.title(lines, { x: side, y: top, w: P.w - side * 2, h: P.h - top - bottom });
}
function layout() {
  const w = innerWidth, h = Math.round($("#table").getBoundingClientRect().top);
  if (w === size.w && h === size.h) return;
  size = { w, h };
  const k = Math.min(devicePixelRatio || 1, 2);
  press = new Press(w, h, k);
  canvas.width = press.print.width; canvas.height = press.print.height;
  canvas.style.height = h + "px";
  const head = $("header").getBoundingClientRect().bottom, unit = rack.querySelector("li").offsetHeight / meta.height;
  setTitle(press, head + (narrow() ? 5 : 10), Math.max(18, unit * (narrow() ? 1.75 : 1.45)), parseFloat(getComputedStyle($("header")).paddingLeft));
  prints.forEach((e) => press.commit(e));
  show();
}
function show() {
  view.drawImage(press.print, 0, 0);
  const now = performance.now();
  live.forEach((e) => press.draw(view, e, Math.min(1, (now - e.start) / 1000 / time(e.kind))));
}
// Drawn on twos, like stop-motion.
let ticking = false;
function run() {
  if (ticking) return;
  ticking = true;
  let last = 0;
  requestAnimationFrame(function step(now) {
    if (now - last > 80) {
      last = now;
      live = live.filter((e) => {
        if ((performance.now() - e.start) / 1000 < time(e.kind)) return true;
        press.commit(e);
        prints.push(e);
        return false;
      });
      show();
    }
    if (live.length) requestAnimationFrame(step);
    else { ticking = false; $("#keep").hidden = $("#fresh").hidden = false; }
  });
}
let lastX = .5;
function fire(f, text) {
  const r = f.btn.getBoundingClientRect(), R = Math.random;
  let x = .5;
  for (let i = 0; i < 8; i++) { x = .14 + R() * .72; if (Math.abs(x - lastX) > .25) break; }
  lastX = x;
  const e = { kind: f.kind, text, seed: (R() * 1e9) | 0, s: .85 + R() * .4, ox: Math.max(.03, Math.min(.97, (r.left + r.width * meta.items[f.kind].fx) / innerWidth)), x, y: .24 + R() * .42, start: performance.now() };
  if (f.kind === "shell") { e.x = .5; e.x = .3 + R() * .4; e.y = R() < .5 ? .2 : .78; }
  if (reduced) e.start = -1e6;
  sound.play(f.kind, e.x * 1.4 - .7);
  live.push(e);
  run();
}

/* ---------- Match and fuse ---------- */
const match = $("#match");
match.querySelector("img").src = matchImg;
const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
let held = false;
const hold = (x, y, show) => { match.style.translate = `${x}px ${y}px`; match.classList.toggle("on", show); };
if (fine) {
  document.documentElement.classList.add("fine");
  rack.addEventListener("pointermove", (e) => { if (!held) hold(e.clientX, e.clientY, !e.target.closest("#label") && !!e.target.closest("li")); });
  rack.addEventListener("pointerleave", () => { if (!held) match.classList.remove("on"); });
}
async function light(f, ev) {
  if (f.busy) return;
  let text;
  if (f.kind === "shell") {
    text = input.value.trim();
    if (!text) {
      say("Write a name on the paper label first.");
      input.focus();
      return;
    }
  }
  f.busy = true;
  const L = f.cord.getTotalLength(), box = f.btn.getBoundingClientRect(), u = box.height / meta.height;
  const end = f.cord.getPointAtLength(L);
  held = true;
  match.classList.add("move");
  hold(box.left + end.x * u, box.top + end.y * u, true);
  await wait(reduced ? 0 : 170);
  const D = reduced ? 1 : 750, t0 = performance.now();
  sound.fuse(D / 1000);
  f.li.classList.add("lit");
  setTimeout(() => { held = false; match.classList.remove("move"); if (!fine || !ev?.detail) match.classList.remove("on"); else if (ev) hold(ev.clientX, ev.clientY, true); }, 260);
  await new Promise((done) => requestAnimationFrame(function burn(now) {
    const p = Math.min(1, (now - t0) / D), q = Math.round(p * 9) / 9;
    f.cord.style.strokeDashoffset = q;
    const at = f.cord.getPointAtLength(L * (1 - q));
    f.spark.setAttribute("transform", `translate(${at.x} ${at.y}) rotate(${q * 400}) scale(${.8 + (q * 9 % 2) * .4})`);
    p < 1 ? requestAnimationFrame(burn) : done();
  }));
  f.li.classList.remove("lit");
  f.li.classList.add("kick");
  fire(f, text);
  if (text) offerLink(text);
  await wait(reduced ? 200 : 900);
  f.li.classList.remove("kick");
  f.cord.style.strokeDashoffset = 0;
  f.busy = false;
}

/* ---------- Words and buttons ---------- */
const note = $("#note"), say = (t) => (note.textContent = t);
let who = "";
function offerLink(name) {
  who = name;
  $("#send").hidden = !linkable;
}
$("#send").addEventListener("click", async () => {
  const url = `${location.origin}${location.pathname}#to-${enc(who)}`;
  try { await navigator.clipboard.writeText(url); say(`Link copied, with ${who} on the poster.`); } catch { say(url); }
});
$("#label").addEventListener("submit", (e) => { e.preventDefault(); input.blur(); light(RACK[3], null); });
input.addEventListener("input", () => { input.style.fontSize = `calc(var(--u) * ${Math.min(.27, 1.42 / Math.max(1, input.value.length))})`; });
$("#sound").addEventListener("click", (e) => { e.currentTarget.textContent = sound.toggle() ? "Sound off" : "Sound on"; });
$("#fresh").addEventListener("click", () => {
  prints = []; live = []; size = {};
  $("#keep").hidden = $("#fresh").hidden = true;
  $("#send").hidden = true;
  layout();
  say("Clean sheet. Pick a firework and light it.");
});
$("#keep").addEventListener("click", () => {
  const W = 1600, k = W / size.w, foot = 34, P = new Press(size.w, size.h, k);
  const m = parseFloat(getComputedStyle($("header")).paddingLeft);
  setTitle(P, m, m + foot, m);
  prints.forEach((e) => P.commit(e));
  const c = P.p;
  c.setTransform(k, 0, 0, k, 0, 0);
  c.fillStyle = "#fff";
  c.fillRect(0, size.h - foot, size.w, foot + 4);
  c.fillStyle = "#17130f";
  c.font = '500 13px "Familjen Grotesk Variable", sans-serif';
  c.fillText(`Printed with ${prints.length} firework${prints.length === 1 ? "" : "s"}, ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`, m, size.h - 13);
  const url = P.print.toDataURL("image/png");
  $("#poster img").src = url;
  $("#download").href = url;
  $("#download").hidden = self !== top;
  $("#poster").showModal();
});
$("#close").addEventListener("click", () => $("#poster").close());

/* ---------- Go ---------- */
addEventListener("resize", () => press && layout()); // never before the type has loaded
(async () => {
  await Promise.all([document.fonts.load('40px "Dela Gothic One"', "HAPPY"), document.fonts.load('16px "Familjen Grotesk Variable"')]).catch(() => {});
  layout();
  document.body.classList.add("ready");
  if (guest) {
    document.title = `Happy New Year, ${guest}`;
    $("h1").textContent = document.title;
    input.value = guest;
    input.dispatchEvent(new Event("input"));
    say(`This sheet is for ${guest}. Light the rest.`);
  }
  await wait(900);
  if (!prints.length && !live.length) light(RACK[guest ? 2 : 0], null); // the first one's on us
})();
