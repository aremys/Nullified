// NULLIFIED promo film: 2:30 at 1080p30, rendered frame by frame with the app's own graveyard renderer,
// encoded in the browser with WebCodecs and muxed to MP4. Open /promo.html (dev server only).
//   /promo.html?t=42      preview one frame at 42s
//   /promo.html?play=1    play in real time (no audio)
//   /promo.html?render=1  render the MP4 into promo/out/
import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import { demoSpec, GraveyardScene, SH, SW, tierForLoss, type SceneSpec } from "../src/scene.ts";
import { CAUSE_CODE, type Cause } from "../server/types.ts";
import { SR, synth, type Sfx } from "./audio.ts";
import wallet from "./wallet.json";

const W = 1920, H = 1080, FPS = 30, DURATION = 150;
const C = { bg: "#07070f", panel: "#0e0f1c", line: "#262844", ink: "#ebe8f5", muted: "#8a8ba8", blood: "#ff5a4e", ecto: "#7ff5e2", gold: "#ffd27a" };
const PX = "'Pixelify Sans'", TERM = "'VT323'", SANS = "Inter";

type Fate = (typeof wallet.tombstones)[number];
const st = wallet.stats;
const usd = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
const clamp = (x: number) => Math.min(1, Math.max(0, x));

/* ---------- scenes from the real renderer ---------- */

function makeScene(spec: SceneSpec, build: boolean) {
  const c = document.createElement("canvas");
  return { scene: new GraveyardScene(c, spec, { build }), canvas: c };
}
const loss = (t: Fate) => Math.max(0, -t.pnlUsd);
const realSpec: SceneSpec = {
  seed: "nullified-promo-wallet",
  graves: wallet.tombstones.map((t) => ({ id: t.id, tier: tierForLoss(loss(t)), cause: t.cause as Cause })),
  lanterns: wallet.survivors.map((s) => ({ id: s.id, flicker: s.lifeSupport })),
};
const real = makeScene(realSpec, true);
const hero = makeScene(demoSpec("nullified-2026"), true);
const montage = ["degen-1", "ape-szn", "rug-pull", "diamond-hands", "exit-liq", "moon-or-dust", "gm-gn", "ngmi"].map((s) => makeScene(demoSpec(s), true));

function blitScene(ctx: CanvasRenderingContext2D, s: { scene: GraveyardScene; canvas: HTMLCanvasElement }, t: number, x: number, y: number, w: number, h: number, alpha = 1) {
  s.scene.draw(t);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(s.canvas, 0, 0, SW, SH, x, y, w, h);
  ctx.restore();
}

/* ---------- drawing helpers ---------- */

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, o: { font?: string; size?: number; weight?: number; color?: string; align?: CanvasTextAlign; alpha?: number; base?: CanvasTextBaseline; track?: number } = {}) {
  ctx.save();
  ctx.globalAlpha = o.alpha ?? 1;
  ctx.font = `${o.weight ?? 400} ${o.size ?? 48}px ${o.font ?? SANS}`;
  ctx.fillStyle = o.color ?? C.ink;
  ctx.textAlign = o.align ?? "left";
  ctx.textBaseline = o.base ?? "alphabetic";
  if (o.track) (ctx as any).letterSpacing = `${o.track}px`;
  ctx.fillText(s, x, y);
  const w = ctx.measureText(s).width;
  ctx.restore();
  return w;
}

function wrap(ctx: CanvasRenderingContext2D, s: string, maxW: number, font: string) {
  ctx.save(); ctx.font = font;
  const words = s.split(" "), lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const tryL = cur ? cur + " " + w : w;
    if (ctx.measureText(tryL).width > maxW && cur) { lines.push(cur); cur = w; } else cur = tryL;
  }
  if (cur) lines.push(cur);
  ctx.restore();
  return lines;
}

function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = C.panel; ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = C.line; ctx.lineWidth = 6; ctx.strokeRect(x + 3, y + 3, w - 6, h - 6);
  ctx.restore();
}

function termBar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, title: string, alpha = 1) {
  ctx.save(); ctx.globalAlpha = alpha;
  ctx.fillStyle = "#14152a"; ctx.fillRect(x, y, w, 64);
  [C.blood, C.gold, C.ecto].forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(x + 28 + i * 30, y + 24, 18, 18); });
  ctx.restore();
  text(ctx, title, x + 140, y + 44, { font: TERM, size: 34, color: C.muted, alpha });
}

function background(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  const g = ctx.createRadialGradient(W / 2, -100, 0, W / 2, -100, 1100);
  g.addColorStop(0, "#1a1838"); g.addColorStop(1, "rgba(7,7,15,0)");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}

function scanlines(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = "rgba(0,0,0,0.16)";
  for (let y = 0; y < H; y += 6) ctx.fillRect(0, y, W, 2);
  const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 1.0);
  v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,0.55)");
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
}

let rngState = 1;
const rnd = () => ((rngState = (rngState * 16807) % 2147483647) / 2147483647);

function glitchLogo(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, t: number, intensity = 1) {
  const s = "NULLIFIED";
  const jitter = intensity * (Math.sin(t * 37) > 0.92 ? 1 : 0.15);
  text(ctx, s, cx - 6 * jitter * size / 100, cy, { font: PX, size, weight: 700, color: C.blood, align: "center", alpha: 0.85 });
  text(ctx, s, cx + 6 * jitter * size / 100, cy, { font: PX, size, weight: 700, color: C.ecto, align: "center", alpha: 0.85 });
  text(ctx, s, cx, cy, { font: PX, size, weight: 700, color: C.ink, align: "center" });
  if (jitter > 0.5) {
    rngState = Math.floor(t * 30) + 7;
    for (let i = 0; i < 4; i++) {
      const y = cy - size * 0.8 + rnd() * size, hgt = 6 + rnd() * 18, dx = (rnd() - 0.5) * 60;
      ctx.drawImage(ctx.canvas, cx - size * 3, y, size * 6, hgt, cx - size * 3 + dx, y, size * 6, hgt);
    }
  }
}

function glitchCut(ctx: CanvasRenderingContext2D, amount: number, seed: number) {
  if (amount <= 0) return;
  rngState = seed + 3;
  for (let i = 0; i < 10 * amount; i++) {
    const y = rnd() * H, h = 8 + rnd() * 60, dx = (rnd() - 0.5) * 140 * amount;
    ctx.drawImage(ctx.canvas, 0, y, W, h, dx, y, W, h);
  }
  ctx.fillStyle = `rgba(255,90,78,${0.08 * amount})`; ctx.fillRect(0, 0, W, H);
}

const fadeIO = (lt: number, d: number, fin = 0.35, fout = 0.35) => Math.min(clamp(lt / fin), clamp((d - lt) / fout));

/* ---------- shots ---------- */

type Shot = { from: number; to: number; draw: (ctx: CanvasRenderingContext2D, lt: number, d: number, T: number) => void; sfx?: (from: number) => Sfx[] };
const shots: Shot[] = [];
const at = (from: number, to: number, draw: Shot["draw"], sfx?: Shot["sfx"]) => shots.push({ from, to, draw, sfx });

// 0–7 cold open: a terminal, someone types the command
const CMD = "$ nullify <your wallet>";
at(0, 7, (ctx, lt) => {
  const a = clamp(lt / 0.6);
  panel(ctx, 360, 330, 1200, 420, a);
  termBar(ctx, 360, 330, 1200, "~/2026", a);
  const typed = CMD.slice(0, Math.floor(clamp((lt - 1.2) / 2.6) * CMD.length));
  const w = text(ctx, typed, 420, 520, { font: TERM, size: 76, color: C.ecto, alpha: a });
  if (Math.floor(lt * 2.2) % 2 === 0 || (lt > 1.2 && lt < 3.8)) { ctx.fillStyle = C.ecto; ctx.globalAlpha = a; ctx.fillRect(424 + w, 466, 34, 64); ctx.globalAlpha = 1; }
  if (lt > 4.6) text(ctx, "▸ running health checks on every coin you bought this year…", 420, 610, { font: TERM, size: 40, color: C.muted, alpha: clamp((lt - 4.6) / 0.4) });
  if (lt > 5.6) text(ctx, "✗ most of them are not ok", 420, 670, { font: TERM, size: 40, color: C.blood, alpha: clamp((lt - 5.6) / 0.2) });
}, (f) => [...Array.from({ length: CMD.length }, (_, i) => ({ t: f + 1.2 + (i / CMD.length) * 2.6, kind: "tick" as const })), { t: f + 5.6, kind: "glitch" }]);

// 7–14 title
at(7, 14, (ctx, lt, d, T) => {
  const a = fadeIO(lt, d, 0.2, 0.4);
  blitScene(ctx, hero, 60 + lt, 0, 0, W, H, 0.35 * a);
  ctx.save(); ctx.globalAlpha = a;
  glitchLogo(ctx, W / 2, 560, 230, T, lt < 0.6 ? 1 : 0.4);
  ctx.restore();
  text(ctx, "your 2026 coins, nullified.", W / 2, 680, { font: TERM, size: 64, color: C.gold, align: "center", alpha: a * clamp((lt - 1) / 0.6) });
}, (f) => [{ t: f, kind: "boom" }, { t: f + 1, kind: "chime" }]);

// 14–26 the setup
const beats: [number, string, string][] = [
  [0, "2026.", C.ink], [1.2, "You bought coins.", C.ink], [3.6, "Lots of coins.", C.muted],
  [6.2, "Most of them died.", C.blood], [9, "Nobody held a funeral.", C.muted],
];
at(14, 26, (ctx, lt, d) => {
  const a = fadeIO(lt, d, 0.3, 0.4);
  beats.forEach(([t0, s, col], i) => {
    const k = ease((lt - t0) / 0.5);
    if (k <= 0) return;
    text(ctx, s, 240, 300 + i * 140 + (1 - k) * 30, { font: PX, size: i === 3 ? 120 : 96, weight: 700, color: col, alpha: a * k });
  });
}, (f) => beats.map(([t0]) => ({ t: f + t0, kind: "tick" } as Sfx)).concat([{ t: f + 6.2, kind: "thud" }]));

// 26–30 "until now."
at(26, 30, (ctx, lt, d, T) => {
  const a = fadeIO(lt, d, 0.2, 0.3);
  text(ctx, "Until now.", W / 2, 580, { font: PX, size: 160, weight: 700, color: C.ink, align: "center", alpha: a });
  if (lt > 3.2) glitchCut(ctx, (lt - 3.2) * 1.4, Math.floor(T * 30));
}, (f) => [{ t: f, kind: "boom" }, { t: f + 2.6, kind: "rise" }]);

// 30–40 deploy log
const LOG: [string, string][] = [
  ["Cloning wallet", "ok"], ["Fetching 2026 swaps on Solana", "ok"], ["Running health checks on every coin", "ok"],
  ["Assigning status codes", "ok"], ["Writing eulogies via Netlify AI Gateway", "ok"], ["Carving headstones", "ok"],
  [`Deploy failed: ${st.deadCount} of ${st.tokensBought} coins nullified`, "fail"],
];
at(30, 40, (ctx, lt, d) => {
  const a = fadeIO(lt, d, 0.3, 0.4);
  panel(ctx, 260, 170, 1400, 740, a);
  termBar(ctx, 260, 170, 1400, "deploy · nullify a real Solana wallet", a);
  LOG.forEach(([s, kind], i) => {
    const t0 = 0.6 + i * 1.15;
    if (lt < t0) return;
    const y = 320 + i * 82, k = clamp((lt - t0) / 0.25);
    text(ctx, `00:${String(Math.floor(t0 * 1.7)).padStart(2, "0")}.${Math.floor((t0 * 17) % 10)}`, 320, y, { font: TERM, size: 44, color: "#4a4c70", alpha: a * k });
    text(ctx, kind === "ok" ? "✓" : "✗", 520, y, { font: TERM, size: 52, color: kind === "ok" ? C.ecto : C.blood, alpha: a * k });
    const typed = s.slice(0, Math.floor(clamp((lt - t0) / 0.5) * s.length));
    text(ctx, typed, 580, y, { font: TERM, size: 52, color: kind === "ok" ? C.ink : C.blood, alpha: a * k });
  });
}, (f) => LOG.map((_, i) => ({ t: f + 0.6 + i * 1.15, kind: (i === LOG.length - 1 ? "thud" : "tick") as Sfx["kind"] })));

// 40–52 the graveyard builds
at(40, 52, (ctx, lt, d) => {
  const a = fadeIO(lt, d, 0.3, 0.4);
  const bt = Math.min(lt * 0.9, 60);
  blitScene(ctx, real, bt, 0, 0, W, H, a);
  ctx.fillStyle = `rgba(7,7,15,${0.55 * a})`; ctx.fillRect(0, H - 190, W, 190);
  text(ctx, "Every dead coin gets a grave. The bigger the loss, the bigger the stone.", W / 2, H - 110, { font: PX, size: 46, weight: 600, color: C.ink, align: "center", alpha: a * clamp((lt - 1) / 0.5) });
  text(ctx, "Every wallet gets its own graveyard, generated from its trades.", W / 2, H - 50, { font: TERM, size: 42, color: C.gold, align: "center", alpha: a * clamp((lt - 5) / 0.5) });
}, (f) => [{ t: f + 1, kind: "chime" }]);

// 52–78 how coins die: status codes
const CAUSES: Cause[] = ["Vanished", "Rugged", "Bled out", "Drained", "Abandoned"];
const CARD = 4.6;
at(52, 78, (ctx, lt, d, T) => {
  const a = fadeIO(lt, d, 0.3, 0.4);
  blitScene(ctx, hero, 60 + T, 0, 0, W, H, 0.22 * a);
  text(ctx, "HOW COINS DIE HERE", W / 2, 150, { font: TERM, size: 48, color: C.muted, align: "center", alpha: a, track: 8 });
  const i = Math.floor(lt / CARD);
  if (i < CAUSES.length) {
    const c = CAUSE_CODE[CAUSES[i]], k = ease((lt - i * CARD) / 0.4), out = clamp((i * CARD + CARD - lt) / 0.3);
    const al = a * Math.min(k, out);
    text(ctx, String(c.code), W / 2, 560 - (1 - k) * 40, { font: PX, size: 330, weight: 700, color: C.blood, align: "center", alpha: al });
    text(ctx, c.label, W / 2, 700, { font: PX, size: 90, weight: 600, color: C.ink, align: "center", alpha: al });
    text(ctx, `${c.help}.`, W / 2, 790, { font: TERM, size: 56, color: C.gold, align: "center", alpha: al });
    text(ctx, `cause of death: ${CAUSES[i].toLowerCase()}`, W / 2, 870, { font: TERM, size: 40, color: C.muted, align: "center", alpha: al });
  } else {
    const k = ease((lt - CAUSES.length * CARD) / 0.4);
    text(ctx, "200", W / 2, 560, { font: PX, size: 330, weight: 700, color: C.ecto, align: "center", alpha: a * k });
    text(ctx, "OK", W / 2, 700, { font: PX, size: 90, weight: 600, color: C.ink, align: "center", alpha: a * k });
    text(ctx, "Survivors get a lantern. Flickering ones are on life support.", W / 2, 790, { font: TERM, size: 52, color: C.gold, align: "center", alpha: a * k });
  }
}, (f) => [...CAUSES.map((_, i) => ({ t: f + i * CARD, kind: "thud" as const })), { t: f + CAUSES.length * CARD, kind: "chime" }]);

// 78–118 one real wallet's year, in story beats
const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const worst = wallet.tombstones.find((t) => t.id === st.biggestLoss?.id) ?? wallet.tombstones[0];
const uptime = Math.round(st.survivalRate * 100);
const STORY = 6.6;
at(78, 118, (ctx, lt, d, T) => {
  const a = fadeIO(lt, d, 0.3, 0.4);
  const i = Math.min(5, Math.floor(lt / STORY)), lt2 = lt - i * STORY;
  const k = ease(lt2 / 0.5), out = i === 5 ? 1 : clamp((STORY - lt2) / 0.3), al = a * Math.min(k, out);
  blitScene(ctx, real, 60 + T, 0, 0, W, H, 0.18 * a);
  text(ctx, "ONE REAL SOLANA WALLET · 2026", 160, 150, { font: TERM, size: 44, color: C.muted, alpha: a, track: 6 });
  const L = 160;
  if (i === 0) {
    text(ctx, String(Math.round(st.tokensBought * clamp(lt2 / 1.5))), L, 520, { font: PX, size: 300, weight: 700, color: C.gold, alpha: al });
    text(ctx, "coins entered this wallet.", L, 640, { font: PX, size: 96, weight: 600, alpha: al });
  } else if (i === 1) {
    text(ctx, "UPTIME", L, 330, { font: TERM, size: 56, color: C.muted, alpha: al, track: 6 });
    const p = 1 - (1 - st.survivalRate) * ease((lt2 - 0.4) / 2);
    text(ctx, `${Math.round(p * 100)}%`, L, 600, { font: PX, size: 300, weight: 700, color: p < 0.3 ? C.blood : C.ecto, alpha: al });
    ctx.globalAlpha = al; ctx.fillStyle = "#1c1d33"; ctx.fillRect(L, 660, 1400, 60);
    ctx.fillStyle = p < 0.3 ? C.blood : C.ecto;
    for (let x = 0; x < 1400 * p - 8; x += 28) ctx.fillRect(L + 8 + x, 668, 20, 44);
    ctx.globalAlpha = 1;
    text(ctx, `${st.aliveCount} coins still breathing. ${st.deadCount} in the ground.`, L, 800, { font: TERM, size: 56, color: C.ink, alpha: al });
  } else if (i === 2) {
    text(ctx, "BURIED WITH THEM", L, 330, { font: TERM, size: 56, color: C.muted, alpha: al, track: 6 });
    text(ctx, usd(st.lostOnDeadUsd * ease(lt2 / 2)), L, 600, { font: PX, size: 280, weight: 700, color: C.blood, alpha: al });
    text(ctx, `went down with the dead coins, out of ${usd(st.totalSpentUsd)} spent all year.`, L, 720, { font: TERM, size: 56, alpha: al });
  } else if (i === 3) {
    const m = st.busiestMonth ? months[Number(st.busiestMonth.month.slice(5)) - 1] : "December";
    text(ctx, "PEAK DEGEN SEASON", L, 330, { font: TERM, size: 56, color: C.muted, alpha: al, track: 6 });
    text(ctx, m, L, 560, { font: PX, size: 240, weight: 700, color: C.gold, alpha: al });
    text(ctx, `${st.busiestMonth?.buys ?? 0} new coins picked up that month alone.`, L, 680, { font: TERM, size: 56, alpha: al });
  } else if (i === 4) {
    text(ctx, "ERROR REPORT", L, 250, { font: TERM, size: 56, color: C.muted, alpha: al, track: 6 });
    const max = Math.max(...st.causeBreakdown.map((c: { count: number }) => c.count));
    st.causeBreakdown.forEach((c: { cause: string; count: number }, j: number) => {
      const cc = CAUSE_CODE[c.cause as Cause], y = 360 + j * 150, kk = ease((lt2 - 0.3 - j * 0.35) / 0.6);
      text(ctx, String(cc.code), L, y + 60, { font: PX, size: 96, weight: 700, color: C.blood, alpha: al * kk });
      text(ctx, cc.label, L + 260, y + 20, { font: PX, size: 48, weight: 600, alpha: al * kk });
      ctx.globalAlpha = al * kk; ctx.fillStyle = C.blood; ctx.fillRect(L + 260, y + 45, 1100 * (c.count / max) * kk, 26); ctx.globalAlpha = 1;
      text(ctx, `×${Math.round(c.count * kk)}`, L + 260 + 1100 * (c.count / max) * kk + 24, y + 72, { font: TERM, size: 52, color: C.gold, alpha: al * kk });
    });
  } else {
    const cc = CAUSE_CODE[worst.cause as Cause];
    text(ctx, "THE ONE THAT HURT THE MOST", L, 300, { font: TERM, size: 56, color: C.muted, alpha: al, track: 6 });
    text(ctx, String(cc.code), L, 540, { font: PX, size: 240, weight: 700, color: C.blood, alpha: al });
    text(ctx, `$${worst.symbol}`, L + 560, 520, { font: PX, size: 130, weight: 700, alpha: al });
    text(ctx, `${cc.label} · -${usd(loss(worst))}`, L + 566, 590, { font: TERM, size: 56, color: C.gold, alpha: al });
    const eul = worst.eulogy ?? `${cc.code}. The pool ran dry and nobody came back to refill it.`;
    wrap(ctx, `“${eul}”`, 1500, `400 56px ${TERM}`).forEach((ln, j) => text(ctx, ln, L, 720 + j * 66, { font: TERM, size: 56, color: C.ink, alpha: al * clamp((lt2 - 0.8) / 0.5) }));
  }
}, (f) => Array.from({ length: 6 }, (_, i) => ({ t: f + i * STORY, kind: (i === 5 ? "thud" : "tick") as Sfx["kind"] })));

// 118–124 the verdict
at(118, 124, (ctx, lt, d, T) => {
  const a = fadeIO(lt, d, 0.3, 0.4);
  blitScene(ctx, real, 60 + T, 0, 0, W, H, 0.3 * a);
  text(ctx, "THE UNDERTAKER'S VERDICT", W / 2, 360, { font: TERM, size: 52, color: C.muted, align: "center", alpha: a, track: 6 });
  const tl = wrap(ctx, wallet.persona.title, 1600, `700 120px ${PX}`);
  tl.forEach((ln, j) => text(ctx, ln, W / 2, 520 + j * 130, { font: PX, size: 120, weight: 700, color: C.gold, align: "center", alpha: a * ease(lt / 0.6) }));
  wrap(ctx, wallet.persona.description, 1500, `400 52px ${TERM}`).forEach((ln, j) => text(ctx, ln, W / 2, 520 + tl.length * 130 + 30 + j * 60, { font: TERM, size: 52, align: "center", alpha: a * clamp((lt - 1.2) / 0.5) }));
}, (f) => [{ t: f, kind: "boom" }]);

// 124–136 built on Netlify: AI Gateway + Database, share card
at(124, 136, (ctx, lt, d, T) => {
  const a = fadeIO(lt, d, 0.3, 0.4);
  text(ctx, "BUILT ON NETLIFY", 160, 170, { font: TERM, size: 48, color: C.muted, alpha: a, track: 6 });
  const items: [string, string][] = [
    ["Netlify AI Gateway", "Claude writes every coin's eulogy and the wallet's verdict."],
    ["Netlify Database", "Every graveyard is kept, and the worst ones go in the Hall of the Nullified."],
    ["Netlify Functions", "Reads a year of Solana trades and checks each coin's pulse, live."],
  ];
  items.forEach(([h, s], i) => {
    const k = ease((lt - 0.4 - i * 0.7) / 0.5);
    text(ctx, h, 160, 320 + i * 190, { font: PX, size: 72, weight: 700, color: [C.ecto, C.gold, C.ink][i], alpha: a * k });
    wrap(ctx, s, 880, `400 42px ${TERM}`).forEach((ln, j) => text(ctx, ln, 160, 376 + j * 46 + i * 190, { font: TERM, size: 42, color: C.muted, alpha: a * k }));
  });
  // share card preview
  const k = ease((lt - 3) / 0.6), cx = 1160, cy = 260, cw = 640, ch = 360;
  ctx.save(); ctx.globalAlpha = a * k; ctx.translate(0, (1 - k) * 40);
  panel(ctx, cx - 12, cy - 12, cw + 24, ch + 220);
  ctx.restore();
  blitScene(ctx, real, 60 + T, cx, cy + (1 - k) * 40, cw, ch, a * k);
  text(ctx, "NULLIFIED", cx + 24, cy + 70 + (1 - k) * 40, { font: PX, size: 44, weight: 700, alpha: a * k });
  text(ctx, wallet.persona.title, cx, cy + ch + 70 + (1 - k) * 40, { font: PX, size: 40, weight: 700, color: C.gold, alpha: a * k });
  text(ctx, `${st.deadCount} buried · ${uptime}% uptime · ${usd(st.lostOnDeadUsd)} lost`, cx, cy + ch + 130 + (1 - k) * 40, { font: TERM, size: 40, alpha: a * k });
  text(ctx, "↓ share card · post on X · copy link", cx, cy + ch + 180 + (1 - k) * 40, { font: TERM, size: 36, color: C.ecto, alpha: a * k });
}, (f) => [0, 1, 2].map((i) => ({ t: f + 0.4 + i * 0.7, kind: "tick" } as Sfx)).concat([{ t: f + 3, kind: "chime" }]));

// 136–143 montage: no two graveyards alike
at(136, 143, (ctx, lt, d, T) => {
  const a = fadeIO(lt, d, 0.3, 0.4);
  const gw = 900, gh = 506, pad = 40, ox = (W - gw * 2 - pad) / 2, oy = 40;
  for (let i = 0; i < 4; i++) {
    const s = montage[(i + Math.floor(lt / 1.75) * 4) % montage.length];
    const x = ox + (i % 2) * (gw + pad), y = oy + Math.floor(i / 2) * (gh + pad);
    blitScene(ctx, s, (lt % 1.75) * 4 + 0.2, x, y, gw, gh, a);
  }
  ctx.fillStyle = `rgba(7,7,15,${0.7 * a})`; ctx.fillRect(0, H / 2 - 70, W, 140);
  text(ctx, "No two graveyards are the same.", W / 2, H / 2 + 24, { font: PX, size: 80, weight: 700, align: "center", alpha: a });
}, (f) => [0, 1.75, 3.5, 5.25].map((t) => ({ t: f + t, kind: "glitch" as const })));

// 143–150 call to action
at(143, 150, (ctx, lt, d, T) => {
  const a = Math.min(clamp(lt / 0.4), clamp((d - lt) / 1.2));
  blitScene(ctx, hero, 60 + T, 0, 0, W, H, 0.4 * a);
  ctx.save(); ctx.globalAlpha = a; glitchLogo(ctx, W / 2, 470, 200, T, lt < 0.5 ? 1 : 0.3); ctx.restore();
  text(ctx, "Paste a Solana wallet. Find out what you buried.", W / 2, 590, { font: PX, size: 64, weight: 600, align: "center", alpha: a });
  text(ctx, "nullified-2026.netlify.app", W / 2, 720, { font: TERM, size: 96, color: C.ecto, align: "center", alpha: a * clamp((lt - 0.6) / 0.4) });
  text(ctx, "A 2026 year in review · built for Netlify Unwrapped", W / 2, 820, { font: TERM, size: 44, color: C.muted, align: "center", alpha: a * clamp((lt - 1.2) / 0.4) });
}, (f) => [{ t: f, kind: "boom" }, { t: f + 0.6, kind: "chime" }]);

/* ---------- frame + render ---------- */

function frame(ctx: CanvasRenderingContext2D, T: number) {
  background(ctx);
  for (const s of shots) if (T >= s.from && T < s.to) s.draw(ctx, T - s.from, s.to - s.from, T);
  // glitch at every hard cut
  for (const s of shots) { const dt = T - s.from; if (s.from > 0 && dt >= 0 && dt < 0.12) glitchCut(ctx, 1 - dt / 0.12, Math.floor(T * 30)); }
  scanlines(ctx);
}

const allSfx = (): Sfx[] => shots.flatMap((s) => s.sfx?.(s.from) ?? []);

async function loadFonts() {
  await Promise.all([`700 100px ${PX}`, `600 100px ${PX}`, `400 100px ${TERM}`, `400 40px ${SANS}`].map((f) => document.fonts.load(f, "NULLIFIED 0123 ✓✗")));
  await document.fonts.ready;
}

const status = document.getElementById("status")!;
const canvas = document.getElementById("c") as HTMLCanvasElement;
canvas.width = W; canvas.height = H;
const ctx = canvas.getContext("2d", { alpha: false })!;

async function render() {
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target, fastStart: "in-memory",
    video: { codec: "avc", width: W, height: H, frameRate: FPS },
    audio: { codec: "aac", sampleRate: SR, numberOfChannels: 2 },
  });
  let err: unknown = null;
  const venc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => (err = e) });
  venc.configure({ codec: "avc1.640028", width: W, height: H, bitrate: 12_000_000, framerate: FPS, avc: { format: "avc" } });
  const aenc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (e) => (err = e) });
  aenc.configure({ codec: "mp4a.40.2", sampleRate: SR, numberOfChannels: 2, bitrate: 192_000 });

  status.textContent = "synthesizing audio…";
  const [L, R] = synth(DURATION, allSfx());
  const N = 1024;
  for (let i = 0; i < L.length; i += N) {
    const n = Math.min(N, L.length - i), buf = new Float32Array(n * 2);
    buf.set(L.subarray(i, i + n), 0); buf.set(R.subarray(i, i + n), n);
    const ad = new AudioData({ format: "f32-planar", sampleRate: SR, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i / SR) * 1e6), data: buf });
    aenc.encode(ad); ad.close();
    if (aenc.encodeQueueSize > 32) await new Promise((r) => aenc.addEventListener("dequeue", r, { once: true }));
  }
  await aenc.flush();

  const total = DURATION * FPS, t0 = performance.now();
  for (let f = 0; f < total; f++) {
    if (err) throw err;
    frame(ctx, f / FPS);
    const vf = new VideoFrame(canvas, { timestamp: Math.round((f * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
    venc.encode(vf, { keyFrame: f % (FPS * 2) === 0 });
    vf.close();
    if (venc.encodeQueueSize > 6) await new Promise((r) => venc.addEventListener("dequeue", r, { once: true }));
    if (f % 30 === 0) status.textContent = `rendering ${Math.round((f / total) * 100)}% · ${((performance.now() - t0) / 1000).toFixed(0)}s`;
  }
  await venc.flush();
  muxer.finalize();
  if (err) throw err;
  status.textContent = "saving…";
  const res = await fetch("/__promo/save?name=nullified-promo.mp4", { method: "POST", body: target.buffer });
  status.textContent = res.ok ? `done · ${(target.buffer.byteLength / 1e6).toFixed(1)} MB · promo/out/nullified-promo.mp4` : `save failed ${res.status}`;
  (window as any).promoDone = status.textContent;
}

(async () => {
  await loadFonts();
  const p = new URL(location.href).searchParams;
  (window as any).promoFrame = (t: number) => frame(ctx, t);
  if (p.has("render")) {
    try { await render(); } catch (e) { status.textContent = "error: " + e; (window as any).promoDone = status.textContent; }
  } else if (p.has("play")) {
    const start = performance.now() - Number(p.get("play") || 0) * 1000;
    const loop = () => { frame(ctx, ((performance.now() - start) / 1000) % DURATION); requestAnimationFrame(loop); };
    loop();
  } else {
    frame(ctx, Number(p.get("t") ?? 9));
    status.textContent = "preview · ?t=seconds, ?play=1, ?render=1";
  }
})();
