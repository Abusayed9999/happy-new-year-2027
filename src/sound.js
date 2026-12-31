let ctx, out, noise;
export let on = false;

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

function puff(at, dur, type, f0, f1, gain, pan) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner();
  s.buffer = noise;
  f.type = type;
  f.frequency.setValueAtTime(f0, at);
  f.frequency.exponentialRampToValueAtTime(f1, at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  p.pan.value = pan;
  s.connect(f).connect(g).connect(p).connect(out);
  s.start(at, Math.random());
  s.stop(at + dur + 0.05);
}

export function boom(pan, crackle) {
  if (!on) return;
  const t = ctx.currentTime + 0.09; // light arrives before sound
  puff(t, 1.3, "lowpass", 900, 50, 0.9, pan);
  puff(t, 0.12, "bandpass", 1800, 500, 0.35, pan);
  if (crackle) for (let i = 0; i < 26; i++) puff(t + 0.5 + Math.random() * 1.5, 0.03, "highpass", 3500, 2500, 0.07, pan + (Math.random() - 0.5) * 0.4);
}

/** Poked foil: a short hollow squeak. */
export function boop(i) {
  if (!on) return;
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime, f = [262, 330, 392, 523][i];
  o.type = "triangle";
  o.frequency.setValueAtTime(f * 1.5, t);
  o.frequency.exponentialRampToValueAtTime(f, t + 0.08);
  g.gain.setValueAtTime(0.25, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + 0.5);
}
