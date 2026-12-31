import { createScene } from "./scene.js";
import * as sound from "./sound.js";

const $ = (s) => document.querySelector(s);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const YEAR = 2027;

/* ---------- The world ---------- */
const CITIES = [
  ["Kiritimati", "Pacific/Kiritimati", "Happy New Year"], ["Auckland", "Pacific/Auckland", "Ngā mihi o te tau hou"],
  ["Sydney", "Australia/Sydney", "Happy New Year"], ["Tokyo", "Asia/Tokyo", "あけましておめでとう"],
  ["Seoul", "Asia/Seoul", "새해 복 많이 받으세요"], ["Manila", "Asia/Manila", "Manigong Bagong Taon"],
  ["Jakarta", "Asia/Jakarta", "Selamat Tahun Baru"], ["Dhaka", "Asia/Dhaka", "শুভ নববর্ষ"],
  ["Kathmandu", "Asia/Kathmandu", "नयाँ वर्षको शुभकामना"], ["Delhi", "Asia/Kolkata", "नया साल मुबारक"],
  ["Karachi", "Asia/Karachi", "نیا سال مبارک"], ["Dubai", "Asia/Dubai", "سنة جديدة سعيدة"],
  ["Nairobi", "Africa/Nairobi", "Heri ya Mwaka Mpya"], ["Istanbul", "Europe/Istanbul", "Mutlu Yıllar"],
  ["Athens", "Europe/Athens", "Καλή Χρονιά"], ["Berlin", "Europe/Berlin", "Frohes neues Jahr"],
  ["Paris", "Europe/Paris", "Bonne année"], ["Lagos", "Africa/Lagos", "Happy New Year"],
  ["London", "Europe/London", "Happy New Year"], ["São Paulo", "America/Sao_Paulo", "Feliz Ano Novo"],
  ["Santiago", "America/Santiago", "Feliz Año Nuevo"], ["New York", "America/New_York", "Happy New Year"],
  ["Mexico City", "America/Mexico_City", "Feliz Año Nuevo"], ["Los Angeles", "America/Los_Angeles", "Happy New Year"],
  ["Honolulu", "Pacific/Honolulu", "Hauʻoli Makahiki Hou"],
].map(([name, tz, hi]) => ({
  name, tz, hi,
  clock: new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }),
  parts: new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23" }),
}));

/** Milliseconds since that city's own midnight on 1 January; negative while it is still waiting. */
function since(city, now = Date.now()) {
  const p = Object.fromEntries(city.parts.formatToParts(now).map((x) => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Date.UTC(YEAR, 0, 1);
}
const span = (ms) => {
  const m = (ms < 0 ? Math.ceil(-ms / 6e4) : Math.floor(ms / 6e4)), h = Math.floor(m / 60);
  return h ? `${h} hr ${m % 60} min` : `${m} min`;
};
const list = $("#cities");
CITIES.forEach((c) => {
  c.el = document.createElement("button");
  c.el.type = "button";
  c.el.textContent = c.name;
  c.el.addEventListener("click", () => {
    CITIES.forEach((o) => o.el.setAttribute("aria-pressed", o === c));
    const s = since(c), day = 864e5;
    $("#city-note").textContent = s < 0
      ? `${c.name} is still in ${YEAR - 1}. Midnight arrives in ${span(s)}.`
      : `${c.name}: ${c.hi}. It’s ${c.clock.format(Date.now())} there${s < day ? `, ${span(s)} into ${YEAR}` : ""}.`;
    if (s >= 0) write(c.hi);
  });
  list.append(c.el, " ");
});
function tickWorld() {
  let n = 0;
  CITIES.forEach((c) => { const y = since(c) >= 0; n += y; c.el.classList.toggle("waiting", !y); });
  $("#reach").textContent = n === CITIES.length
    ? `All ${n} of these cities have crossed into ${YEAR}. Pick one to hear from it.`
    : `${n} of these ${CITIES.length} cities have crossed into ${YEAR}. The faded ones are still waiting. Pick one to hear from it.`;
}
tickWorld();
setInterval(tickWorld, 15000);

/* ---------- Mornings left ---------- */
{
  const d = new Date(), today = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const left = Math.round((Date.UTC(YEAR, 11, 31) - today) / 864e5);
  $("#left").textContent = left >= 365 ? `${YEAR} has 365 mornings. None of them are used yet.`
    : left > 0 ? `There are ${left} more mornings like this one in ${YEAR}.`
    : `Every morning from here is a new one.`;
}

/* ---------- Names and links ---------- */
const enc = (s) => encodeURIComponent(s.trim()).replace(/-/g, "%2D").replace(/%20/g, "-");
const dec = (s) => decodeURIComponent(s.replace(/-/g, "%20"));
/** #from-Rafi, or #to-Amina--from-Rafi when it was made for one person. */
function readLink() {
  const h = location.hash.slice(1), m = h.match(/^to-(.+?)(?:--from-(.+))?$/), f = h.match(/^from-(.+)$/);
  try { return { to: m ? dec(m[1]).slice(0, 24) : "", from: dec((m ? m[2] : f?.[1]) || "").slice(0, 24) }; } catch { return { to: "", from: "" }; }
}
const invite = readLink();
let visitor = "";

/* The door: everyone writes their own name before the site opens. */
const door = $("#door"), doorName = $("#me");
doorName.value = invite.to;
if (invite.from) $("#door-note").textContent = `${invite.from} sent you a New Year sky.`;
door.addEventListener("submit", (e) => {
  e.preventDefault();
  const name = doorName.value.trim();
  if (!name) {
    $("#door-note").textContent = "Type your name to open it.";
    doorName.focus();
    return;
  }
  visitor = name;
  doorName.blur();
  $("#title").textContent = `Happy New Year, ${name}`;
  $("#title").classList.toggle("long", name.length > 7);
  if (invite.from) $("#lead").textContent = `${invite.from} sent you this sky. Tap anywhere to light it up, then scroll to daylight.`;
  document.title = `Happy New Year, ${name}`;
  $("#from").value = name;
  document.body.classList.remove("closed");
  $("main").inert = false;
  door.hidden = true;
  scrollTo(0, 0);
  welcome();
});

// A link only works for someone else when this page is on the web and not inside another page.
// SITE is the public address, set in build.mjs, so links work even when copied from a local copy.
const base = SITE || (/^https?:$/.test(location.protocol) && self === top ? location.origin + location.pathname : "");
const linkable = !!base;
const share = $("#share");
share.hidden = !linkable;
share.addEventListener("click", async () => {
  const url = `${base}#from-${enc(visitor)}`;
  try {
    await navigator.clipboard.writeText(url);
    share.textContent = "Link copied";
    setTimeout(() => (share.textContent = "Copy link"), 2500);
  } catch { $("#lead").textContent = url; }
});
let wish = null;
const copy = $("#copy");
copy.textContent = linkable ? "Copy their link" : "Copy the greeting";
$("#wish-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const to = $("#to").value.trim(), from = $("#from").value.trim();
  if (!to) {
    $("#wish-note").textContent = "Type a name first, then light it up.";
    $("#to").focus();
    return;
  }
  wish = { to, from };
  document.activeElement?.blur?.();
  write(to);
  copy.hidden = false;
  $("#wish-note").textContent = linkable
    ? `That one’s for ${to}. Send them the link and it opens with their name on it.`
    : `That one’s for ${to}.`;
});
copy.addEventListener("click", async () => {
  const text = linkable
    ? `${base}#to-${enc(wish.to)}${wish.from ? `--from-${enc(wish.from)}` : ""}`
    : `Happy New Year, ${wish.to}! May ${YEAR} be your best one yet.${wish.from ? ` From ${wish.from}` : ""}`;
  try {
    await navigator.clipboard.writeText(text);
    $("#wish-note").textContent = "Copied. Paste it into a message.";
  } catch {
    $("#wish-note").textContent = text;
  }
});

/* ---------- Page and scene ---------- */
const sections = [...document.querySelectorAll("main > section")];
function position() {
  const y = scrollY, tops = sections.map((s) => s.offsetTop + s.offsetHeight - innerHeight);
  if (y <= tops[0]) return 0;
  for (let i = 1; i < tops.length; i++) if (y < tops[i]) return i - 1 + (y - tops[i - 1]) / (tops[i] - tops[i - 1]);
  return tops.length - 1;
}
const clock = $("#clock"), HOURS = [0, 330, 405, 615];
function tickClock(s) {
  const i = Math.min(2, Math.floor(s)), m = Math.round(HOURS[i] + (HOURS[i + 1] - HOURS[i]) * (s - i));
  const t = `${Math.floor(m / 60) || 12}:${String(m % 60).padStart(2, "0")} am`;
  if (clock.textContent !== t) clock.textContent = t;
}

$("#sound").addEventListener("click", (e) => {
  const on = sound.toggle();
  e.currentTarget.setAttribute("aria-pressed", on);
  e.currentTarget.textContent = on ? "Turn sound off" : "Turn sound on";
});
$("#again").addEventListener("click", () => scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" }));

let world = null, next = 1;
/** Spell something, and hold the random fireworks until it has been read. */
function write(text) {
  if (!world) return;
  world.write(text);
  next = world.fw.time + 6.5;
}
const r = (a, b) => a + Math.random() * (b - a);
function volley() {
  const kinds = ["willow", "chrysanthemum", "brocade", "peony", "strobe", "palm", "willow"];
  kinds.forEach((kind, i) => world.launchAt(-.78 + i * .26, r(.45, .85), { kind, delay: i * .16 + r(0, .1) }));
}
$("#launch").addEventListener("click", () => world && volley());

addEventListener("click", (e) => {
  if (!world || !visitor || e.target.closest("button, a, input, label, form")) return;
  const x = (e.clientX / innerWidth) * 2 - 1, y = 1 - (e.clientY / innerHeight) * 2;
  if (!world.poke(x, y)) world.launchAt(x, Math.max(y, .1));
});
addEventListener("pointermove", (e) => {
  if (!world || reduced || e.pointerType === "touch") return;
  mouse.x = (e.clientX / innerWidth) * 2 - 1;
  mouse.y = 1 - (e.clientY / innerHeight) * 2;
});
const mouse = { x: 0, y: 0 };

/** Opening salvo, then the visitor's own name. Runs once both the door and the scene are open. */
function welcome() {
  if (!world) return;
  if (!reduced) [[-.62, .62, "willow", .1], [.6, .7, "chrysanthemum", .5], [-.2, .84, "ring", 1.1], [.3, .8, "brocade", 1.6]]
    .forEach(([x, y, kind, delay]) => world.launchAt(x, y, { kind, delay }));
  next = world.fw.time + 9;
  setTimeout(() => write(visitor), reduced ? 300 : 3200);
}

async function start() {
  await document.fonts.load('110px "Bagel Fat One"').catch(() => {});
  try {
    world = await createScene($("#sky"), { reduced });
  } catch (err) {
    console.error(err);
    document.body.classList.add("flat");
    return;
  }
  document.body.classList.add("ready");
  let last = performance.now();
  if (visitor) welcome();
  (function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(.05, Math.max(0, (now - last) / 1000));
    last = now;
    const s = position();
    world.view.px += (mouse.x - world.view.px) * Math.min(1, dt * 2.5);
    world.view.py += (mouse.y - world.view.py) * Math.min(1, dt * 2.5);
    world.update(dt, s);
    tickClock(world.view.s);
    if (!reduced && world.fw.time > next) {
      const quiet = s > .5;
      if (s < 1.6) world.launchAt(quiet ? r(.0, .95) : r(-.9, .9), r(.5, .9), { power: quiet ? .7 : 1 });
      next = world.fw.time + (quiet ? r(3.5, 6) : r(1.1, 2.6));
    }
  })(last);
}
start();
