let ctx, out, noise;
let on = false;

export function toggle() {
  if (!ctx) {
    ctx = new AudioContext();
    out = ctx.createDynamicsCompressor();
    out.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  on = !on;
  on ? ctx.resume() : ctx.suspend();
  return on;
}

function puff(at, dur, type, f0, f1, gain, pan = 0) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner();
  s.buffer = noise;
  s.loop = true;
  f.type = type;
  f.frequency.setValueAtTime(f0, at);
  f.frequency.exponentialRampToValueAtTime(f1, at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  p.pan.value = Math.max(-1, Math.min(1, pan));
  s.connect(f).connect(g).connect(p).connect(out);
  s.start(at, Math.random());
  s.stop(at + dur + 0.05);
}
const boom = (t, pan, g = .9) => { puff(t, 1.1, "lowpass", 900, 50, g, pan); puff(t, .1, "bandpass", 1800, 500, g * .4, pan); };

export function fuse(dur) {
  if (!on) return;
  const t = ctx.currentTime;
  puff(t, .18, "bandpass", 2500, 5200, .3);
  for (let i = 0; i < dur * 40; i++) puff(t + Math.random() * dur, .05, "highpass", 4200, 3000, .05);
}

export function play(kind, pan) {
  if (!on) return;
  const t = ctx.currentTime, R = Math.random;
  if (kind === "rocket" || kind === "shell") { puff(t, .42, "bandpass", 700, 3400, .16, pan); boom(t + .42, pan); }
  if (kind === "rocket") for (let i = 0; i < 24; i++) puff(t + .8 + R() * .9, .03, "highpass", 3500, 2500, .07, pan);
  if (kind === "wheel") for (let i = 0; i < 26; i++) puff(t + .3 + i * .068, .09, "bandpass", 1500 + i * 60, 3200, .16, pan + Math.sin(i) * .5);
  if (kind === "cone") puff(t, 2, "highpass", 1800, 3600, .16, pan);
  if (kind === "candle") for (let i = 0; i < 7; i++) boom(t + i * .34, pan, .4);
  if (kind === "pack") for (let i = 0; i < 42; i++) puff(t + R() * 1.7, .07, "bandpass", 1400 + R() * 1500, 500, .3 + R() * .4, pan + R() - .5);
}
