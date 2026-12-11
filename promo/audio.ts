// Original chiptune soundtrack + sound effects for the promo, synthesized from scratch (no samples, no licensed music).

export const SR = 48000;

export type Sfx = { t: number; kind: "tick" | "thud" | "glitch" | "chime" | "rise" | "boom" };

type Wave = "square" | "tri" | "sine" | "saw";

function osc(w: Wave, ph: number, duty = 0.5) {
  const p = ph - Math.floor(ph);
  switch (w) {
    case "square": return p < duty ? 1 : -1;
    case "tri": return 1 - 4 * Math.abs(p - 0.5);
    case "saw": return 2 * p - 1;
    default: return Math.sin(2 * Math.PI * p);
  }
}
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export function synth(duration: number, sfx: Sfx[]): [Float32Array, Float32Array] {
  const n = Math.ceil(duration * SR);
  const L = new Float32Array(n), R = new Float32Array(n);
  let seed = 1234567;
  const noise = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x3fffffff) - 1;

  function tone(t0: number, dur: number, f: number | ((t: number) => number), w: Wave, vol: number,
    o: { a?: number; r?: number; pan?: number; duty?: number; vib?: number } = {}) {
    const a = o.a ?? 0.005, r = o.r ?? 0.05, pan = o.pan ?? 0, duty = o.duty ?? 0.5;
    const s0 = Math.floor(t0 * SR), s1 = Math.min(n, Math.floor((t0 + dur + r) * SR));
    let ph = 0;
    const gl = vol * (1 - Math.max(0, pan)), gr = vol * (1 + Math.min(0, pan));
    for (let s = Math.max(0, s0); s < s1; s++) {
      const t = (s - s0) / SR;
      const env = t < a ? t / a : t < dur ? 1 : Math.max(0, 1 - (t - dur) / r);
      const fr = typeof f === "number" ? f * (1 + (o.vib ? 0.006 * Math.sin(t * 2 * Math.PI * o.vib) : 0)) : f(t);
      ph += fr / SR;
      const v = osc(w, ph, duty) * env;
      L[s] += v * gl; R[s] += v * gr;
    }
  }
  function hit(t0: number, dur: number, vol: number, hp = false, pan = 0) {
    const s0 = Math.floor(t0 * SR), s1 = Math.min(n, s0 + Math.floor(dur * SR));
    let prev = 0;
    for (let s = Math.max(0, s0); s < s1; s++) {
      const t = (s - s0) / SR;
      let v = noise();
      if (hp) { const x = v; v = x - prev; prev = x; }
      v *= vol * Math.exp(-t / (dur / 5));
      L[s] += v * (1 - Math.max(0, pan)); R[s] += v * (1 + Math.min(0, pan));
    }
  }
  const kick = (t: number, vol = 0.55) => tone(t, 0.12, (x) => 45 + 110 * Math.exp(-x * 30), "sine", vol, { r: 0.08 });

  // ---- music: 120 bpm, 2s bars, A minor: Am F Dm E ----
  const BAR = 2, BEAT = 0.5;
  const chords = [[57, 60, 64], [53, 57, 60], [50, 53, 57], [52, 56, 59]];
  const roots = [45, 41, 38, 40];
  const lead = [76, 72, 74, 71, 72, 69, 71, 68]; // one note per half bar, 4 bars
  const bars = Math.ceil(duration / BAR);
  const fadeOut = (t: number) => (t > duration - 8 ? Math.max(0, (duration - t) / 8) : 1);

  for (let b = 0; b < bars; b++) {
    const t = b * BAR, ci = b % 4, ch = chords[ci];
    const g = fadeOut(t);
    const intro = t < 7, drums = t >= 14 && t < 132, full = t >= 26 && t < 132, breakdown = t >= 132;

    // pad (always, softer when full)
    for (const m of ch) tone(t, BAR, mtof(m - 12), "tri", (intro ? 0.05 : 0.035) * g, { a: 0.4, r: 0.6, vib: 4 });

    if (!intro) {
      // bass: root on 1 and 3, octave on the "and" of 4
      tone(t, 0.42, mtof(roots[ci]), "tri", 0.22 * g, { r: 0.05 });
      tone(t + 1, 0.42, mtof(roots[ci]), "tri", 0.22 * g, { r: 0.05 });
      if (full) tone(t + 1.75, 0.2, mtof(roots[ci] + 12), "tri", 0.18 * g);
    }
    if (t >= 7 && !breakdown) {
      // arpeggio, 16ths
      for (let i = 0; i < 16; i++) {
        const m = ch[[0, 1, 2, 1][i % 4]] + (i >= 8 && full ? 12 : 0);
        tone(t + i * BEAT / 4, 0.09, mtof(m), "square", (full ? 0.045 : 0.03) * g, { duty: 0.25, pan: (i % 2 ? 0.3 : -0.3), r: 0.03 });
      }
    }
    if (drums) {
      for (let q = 0; q < 4; q++) {
        if (q % 2 === 0 || full) kick(t + q * BEAT, 0.5 * g);
        if (full && q % 2 === 1) hit(t + q * BEAT, 0.16, 0.22 * g);
        for (let e = 0; e < 2; e++) hit(t + q * BEAT + e * BEAT / 2, 0.04, 0.09 * g, true, e ? 0.4 : -0.4);
      }
    }
    if (full && b % 8 >= 4) {
      // lead melody on the back half of each 8-bar phrase
      const k = (b % 4) * 2;
      tone(t, 0.9, mtof(lead[k]), "square", 0.05 * g, { duty: 0.5, vib: 5, r: 0.1 });
      tone(t + 1, 0.9, mtof(lead[k + 1]), "square", 0.05 * g, { duty: 0.5, vib: 5, r: 0.1 });
    }
    if (breakdown && t < duration - 6) {
      for (let i = 0; i < 4; i++) tone(t + i * BEAT, 0.2, mtof(ch[i % 3] + 12), "sine", 0.05 * g, { r: 0.4 });
    }
  }

  // ---- sound effects ----
  for (const e of sfx) {
    switch (e.kind) {
      case "tick": tone(e.t, 0.012, 1800 + (e.t * 997) % 600, "square", 0.04, { r: 0.01, duty: 0.3 }); break;
      case "thud": kick(e.t, 0.7); hit(e.t, 0.25, 0.12); tone(e.t, 0.3, 82, "square", 0.06, { r: 0.2, duty: 0.2 }); break;
      case "glitch":
        for (let i = 0; i < 6; i++) tone(e.t + i * 0.025, 0.02, 200 + ((i * 7919) % 1400), "square", 0.05, { r: 0.01 });
        hit(e.t, 0.15, 0.08, true); break;
      case "chime": [76, 79, 84].forEach((m, i) => tone(e.t + i * 0.08, 0.25, mtof(m), "square", 0.045, { duty: 0.125, r: 0.4 })); break;
      case "rise": tone(e.t, 1.4, (x) => 120 * Math.pow(8, x / 1.4), "saw", 0.035, { a: 0.3, r: 0.05 }); hit(e.t + 0.4, 1.0, 0.03, true); break;
      case "boom": kick(e.t, 0.9); tone(e.t, 1.5, 41, "sine", 0.35, { r: 1.2 }); hit(e.t, 0.8, 0.12); break;
    }
  }

  // master: soft clip + normalize
  let peak = 0;
  for (let i = 0; i < n; i++) { L[i] = Math.tanh(L[i] * 1.2); R[i] = Math.tanh(R[i] * 1.2); peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); }
  const k = peak > 0 ? 0.89 / peak : 1;
  for (let i = 0; i < n; i++) { L[i] *= k; R[i] *= k; }
  return [L, R];
}
