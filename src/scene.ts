/**
 * Procedural pixel-art graveyard. Every wallet builds its own scene:
 * dead coins become graves (bigger loss, bigger grave), survivors become lanterns,
 * and the moon, hills, trees and layout are seeded from the wallet address.
 */
import type { Cause } from "../server/types.ts";

export const SW = 320;
export const SH = 180;
const HORIZON = 114;

export type Tier = 0 | 1 | 2 | 3;

export interface GraveSpec {
  id: string;
  tier: Tier;
  cause: Cause | null;
}
export interface LanternSpec {
  id: string;
  flicker: boolean;
}
export interface SceneSpec {
  seed: string;
  graves: GraveSpec[];
  lanterns: LanternSpec[];
}

export function tierForLoss(lossUsd: number): Tier {
  if (lossUsd >= 5000) return 3;
  if (lossUsd >= 500) return 2;
  if (lossUsd >= 50) return 1;
  return 0;
}

/* ---------- seeded randomness + colour helpers ---------- */

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function mulberry(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const css = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16);

const FOG: RGB = hex("#2a3550");
const ECTO = "#7ff5e2"; // ghost glow
const ECTO_RGB = hex(ECTO);

/* ---------- layout ---------- */

interface Placed {
  kind: "grave" | "lantern";
  spec: GraveSpec | LanternSpec;
  x: number;
  base: number;
  s: number; // scale by depth
  row: number;
  appear: number; // seconds into the build animation
  variant: number;
  box: { x: number; y: number; w: number; h: number };
}

const ROWS = [
  { base: 124, s: 0.72, cap: 13 },
  { base: 146, s: 0.86, cap: 11 },
  { base: 171, s: 1, cap: 9 },
];

function layout(spec: SceneSpec, rnd: () => number): { items: Placed[]; hidden: number } {
  // Most important first: graves in given order (biggest loss first), lanterns woven in.
  const queue: { kind: "grave" | "lantern"; spec: GraveSpec | LanternSpec }[] = [];
  const lan = [...spec.lanterns];
  spec.graves.forEach((g, i) => {
    queue.push({ kind: "grave", spec: g });
    if (i % 3 === 2 && lan.length) queue.push({ kind: "lantern", spec: lan.shift()! });
  });
  lan.forEach((l) => queue.push({ kind: "lantern", spec: l }));

  const capacity = ROWS.reduce((s, r) => s + r.cap, 0);
  const shown = queue.slice(0, capacity);
  const hidden = queue.length - shown.length;

  // Fill front row first, then middle, then back.
  const rows: (typeof shown)[] = [[], [], []];
  let r = 2;
  for (const it of shown) {
    while (rows[r].length >= ROWS[r].cap) r--;
    rows[r].push(it);
  }

  const items: Placed[] = [];
  rows.forEach((list, ri) => {
    const row = ROWS[ri];
    const n = list.length;
    if (!n) return;
    // centre-out so the most important sit in the middle
    const slots = Array.from({ length: n }, (_, i) => i).sort(
      (a, b) => Math.abs(a - (n - 1) / 2) - Math.abs(b - (n - 1) / 2),
    );
    const span = Math.min(296, 30 + n * 26 * row.s);
    const left = (SW - span) / 2;
    list.forEach((it, i) => {
      const slot = slots[i];
      const x = Math.round(left + (n === 1 ? span / 2 : (slot / (n - 1)) * span) + (rnd() - 0.5) * 5);
      const base = row.base + Math.round((rnd() - 0.5) * 3);
      items.push({
        kind: it.kind, spec: it.spec, x, base, s: row.s, row: ri, appear: 0,
        variant: Math.floor(rnd() * 1000), box: { x: 0, y: 0, w: 0, h: 0 },
      });
    });
  });

  // Build animation order: graves rise biggest first, lanterns light last.
  const order = [...items].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "grave" ? -1 : 1;
    return queue.indexOf(queue.find((q) => q.spec === a.spec)!) - queue.indexOf(queue.find((q) => q.spec === b.spec)!);
  });
  order.forEach((it, i) => (it.appear = 0.5 + i * Math.max(0.06, Math.min(0.22, 3.2 / order.length))));
  items.sort((a, b) => a.row - b.row || a.base - b.base || a.x - b.x);
  return { items, hidden };
}

/* ---------- static background ---------- */

function paintBackground(rnd: () => number): { canvas: HTMLCanvasElement; stars: [number, number, number][] } {
  const c = document.createElement("canvas");
  c.width = SW;
  c.height = SH;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(SW, SH);
  const d = img.data;
  const set = (x: number, y: number, col: RGB) => {
    if (x < 0 || y < 0 || x >= SW || y >= SH) return;
    const i = (y * SW + x) * 4;
    d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255;
  };

  // Sky: dithered bands.
  const sky = ["#07070f", "#0c0c1d", "#141530", "#1f1d3d", "#2d2648"].map(hex);
  for (let y = 0; y < HORIZON; y++) {
    const t = (y / HORIZON) * (sky.length - 1);
    const i = Math.floor(t);
    for (let x = 0; x < SW; x++) {
      const pick = t - i > BAYER[(y % 4) * 4 + (x % 4)] ? i + 1 : i;
      set(x, y, sky[Math.min(pick, sky.length - 1)]);
    }
  }

  // Stars.
  const stars: [number, number, number][] = [];
  for (let k = 0; k < 70; k++) {
    const x = Math.floor(rnd() * SW), y = Math.floor(rnd() * 80);
    stars.push([x, y, rnd()]);
    set(x, y, mix(hex("#2d2648"), hex("#e9e6ff"), 0.35 + rnd() * 0.5));
  }

  // Moon with craters + dithered halo.
  const mx = Math.floor(30 + rnd() * 260), my = Math.floor(20 + rnd() * 18), mr = 11;
  for (let y = -mr * 4; y <= mr * 4; y++)
    for (let x = -mr * 4; x <= mr * 4; x++) {
      const dist = Math.sqrt(x * x + y * y);
      const px = mx + x, py = my + y;
      if (py >= HORIZON || px < 0 || px >= SW || py < 0) continue;
      if (dist <= mr) {
        const shade = x * 0.04 + y * 0.03;
        set(px, py, mix(hex("#f4ecd0"), hex("#b9ae8e"), Math.max(0, Math.min(1, shade + 0.15))));
      } else if (dist <= mr * 4) {
        const glow = 1 - (dist - mr) / (mr * 3);
        if (glow * 0.55 > BAYER[(py % 4) * 4 + (px % 4)]) {
          const i = (py * SW + px) * 4;
          const base: RGB = [d[i], d[i + 1], d[i + 2]];
          set(px, py, mix(base, hex("#4b4466"), 0.55));
        }
      }
    }
  for (let k = 0; k < 4; k++) {
    const cx = mx + Math.floor((rnd() - 0.5) * 12), cy = my + Math.floor((rnd() - 0.5) * 12);
    if (Math.hypot(cx - mx, cy - my) < mr - 2) {
      set(cx, cy, hex("#c9bd98")); set(cx + 1, cy, hex("#c9bd98")); set(cx, cy + 1, hex("#d8cdaa"));
    }
  }

  // Hills: two silhouettes.
  const hill = (baseY: number, amp: number, col: RGB) => {
    const p1 = rnd() * 6, p2 = rnd() * 6, f1 = 0.012 + rnd() * 0.01, f2 = 0.03 + rnd() * 0.02;
    const tops: number[] = [];
    for (let x = 0; x < SW; x++) {
      const top = Math.round(baseY - amp * (0.6 * Math.sin(x * f1 + p1) + 0.4 * Math.sin(x * f2 + p2)) - amp);
      tops.push(top);
      for (let y = top; y < HORIZON + 2; y++) set(x, y, col);
    }
    return tops;
  };
  hill(108, 7, hex("#191734"));
  const near = hill(112, 4, hex("#121026"));

  // Dead trees.
  const line = (x0: number, y0: number, x1: number, y1: number, col: RGB) => {
    x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0;
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      set(x0, y0, col);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  };
  const treeCol = hex("#0a0915");
  const branch = (x: number, y: number, len: number, ang: number, depth: number) => {
    const x2 = x + Math.cos(ang) * len, y2 = y + Math.sin(ang) * len;
    line(x, y, x2, y2, treeCol);
    if (depth > 2) line(x + 1, y, x2 + 1, y2, treeCol);
    if (depth <= 0) return;
    const n = 2 + (rnd() < 0.3 ? 1 : 0);
    for (let k = 0; k < n; k++) branch(x2, y2, len * (0.55 + rnd() * 0.2), ang + (rnd() - 0.5) * 1.4, depth - 1);
  };
  const treeCount = 2 + Math.floor(rnd() * 2);
  for (let k = 0; k < treeCount; k++) {
    const tx = Math.floor(rnd() < 0.5 ? 8 + rnd() * 70 : 240 + rnd() * 70);
    branch(tx, near[Math.min(SW - 1, tx)] + 2, 10 + rnd() * 8, -Math.PI / 2 + (rnd() - 0.5) * 0.3, 4);
  }

  // Ground: dithered from horizon to bottom, with grass specks.
  const g = ["#141b24", "#121a1a", "#0f1714", "#0b120f"].map(hex);
  for (let y = HORIZON; y < SH; y++) {
    const t = ((y - HORIZON) / (SH - HORIZON)) * (g.length - 1);
    const i = Math.floor(t);
    for (let x = 0; x < SW; x++) {
      const pick = t - i > BAYER[(y % 4) * 4 + (x % 4)] ? i + 1 : i;
      set(x, y, g[Math.min(pick, g.length - 1)]);
    }
  }
  for (let k = 0; k < 260; k++) {
    const x = Math.floor(rnd() * SW), y = Math.floor(HORIZON + 2 + rnd() * (SH - HORIZON - 2));
    const col = rnd() < 0.5 ? hex("#1c2a22") : hex("#223326");
    set(x, y, col);
    if (rnd() < 0.4) set(x, y - 1, col);
  }

  // Broken back fence.
  const fence = hex("#1b1a2c");
  for (let x = 2; x < SW; x += 7) {
    if (rnd() < 0.15) continue;
    const h = 6 + Math.floor(rnd() * 2);
    for (let y = HORIZON - h + 4; y < HORIZON + 4; y++) set(x, y, fence);
    set(x, HORIZON - h + 3, fence);
  }
  for (let x = 0; x < SW; x++) {
    if (Math.floor(x / 23) % 5 === 3) continue;
    set(x, HORIZON - 1, fence);
    set(x, HORIZON + 2, fence);
  }

  ctx.putImageData(img, 0, 0);
  return { canvas: c, stars };
}

/* ---------- sprites ---------- */

type Ctx = CanvasRenderingContext2D;
const R = (ctx: Ctx, x: number, y: number, w: number, h: number, c: string) => {
  ctx.fillStyle = c;
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
};

function stoneColors(s: number) {
  const depth = 1 - (s - 0.72) / 0.28; // 0 front, 1 back
  const f = (h: string) => css(mix(hex(h), FOG, depth * 0.45));
  return { body: f("#6d7282"), light: f("#9096a6"), dark: f("#454957"), groove: f("#3a3d49") };
}

/** Arched headstone. Returns bounding box. */
function archStone(ctx: Ctx, cx: number, base: number, w: number, h: number, s: number, engrave: "rip" | "cross") {
  const c = stoneColors(s);
  const x0 = Math.round(cx - w / 2);
  const insets = w >= 11 ? [3, 2, 1, 1] : [2, 1];
  for (let r = 0; r < h; r++) {
    const inset = insets[r] ?? 0;
    R(ctx, x0 + inset, base - h + r, w - inset * 2, 1, c.body);
    R(ctx, x0 + inset, base - h + r, 1, 1, c.light);
    R(ctx, x0 + w - inset - 1, base - h + r, 1, 1, c.dark);
  }
  R(ctx, x0, base - 1, w, 1, c.dark);
  if (engrave === "cross") {
    const mid = Math.round(cx) - 1;
    R(ctx, mid, base - h + Math.round(h * 0.22), 2, Math.round(h * 0.42), c.groove);
    R(ctx, mid - 2, base - h + Math.round(h * 0.32), 6, 1, c.groove);
  } else {
    R(ctx, x0 + 2, base - h + Math.round(h * 0.38), w - 4, 1, c.groove);
    R(ctx, x0 + 3, base - h + Math.round(h * 0.58), w - 6, 1, c.groove);
  }
  return { x: x0, y: base - h, w, h };
}

function drawGrave(ctx: Ctx, it: Placed, t: number, rise: number) {
  const g = it.spec as GraveSpec;
  const s = it.s;
  const cx = it.x;
  const base = it.base + Math.round((1 - rise) * 30);
  let box: Placed["box"];

  switch (g.tier) {
    case 0: {
      const h = Math.round(11 * s), w = Math.round(7 * s);
      const wood = css(mix(hex("#7a5b3c"), FOG, (1 - s) * 1.4)), woodD = css(mix(hex("#4f3a26"), FOG, (1 - s) * 1.4));
      R(ctx, cx - 1, base - h, 2, h, wood);
      R(ctx, cx, base - h, 1, h, woodD);
      R(ctx, cx - Math.floor(w / 2), base - h + 2, w, 2, wood);
      R(ctx, cx - Math.floor(w / 2), base - h + 3, w, 1, woodD);
      box = { x: cx - w / 2, y: base - h, w, h };
      break;
    }
    case 1:
      box = archStone(ctx, cx, base, Math.round(10 * s), Math.round(12 * s), s, "rip");
      break;
    case 2:
      box = archStone(ctx, cx, base, Math.round(12 * s), Math.round(18 * s), s, "cross");
      break;
    default: {
      const c = stoneColors(s);
      if (it.variant % 2 === 0) {
        // obelisk
        const h = Math.round(30 * s), bw = Math.round(14 * s);
        R(ctx, cx - bw / 2, base - 4, bw, 4, c.dark);
        R(ctx, cx - bw / 2, base - 5, bw, 1, c.light);
        const top = base - h;
        for (let y = top + 3; y < base - 5; y++) {
          const k = (y - top) / h;
          const w = Math.round((4 + k * 4) * s * 1.2);
          R(ctx, cx - w / 2, y, w, 1, c.body);
          R(ctx, cx - w / 2, y, 1, 1, c.light);
        }
        R(ctx, cx - 1, top, 2, 1, c.light);
        R(ctx, cx - 2, top + 1, 4, 1, c.body);
        R(ctx, cx - 3, top + 2, 6, 1, c.body);
        box = { x: cx - bw / 2, y: top, w: bw, h };
      } else {
        // mausoleum
        const w = Math.round(26 * s), h = Math.round(16 * s), roof = Math.round(7 * s);
        const x0 = cx - w / 2;
        R(ctx, x0, base - h, w, h, c.body);
        R(ctx, x0, base - h, 2, h, c.light);
        R(ctx, x0 + w - 2, base - h, 2, h, c.dark);
        for (let r = 0; r < roof; r++) {
          const inset = Math.round(((roof - r) / roof) * (w / 2 + 2)) - 2;
          R(ctx, x0 - 2 + inset, base - h - roof + r, w + 4 - inset * 2, 1, r === roof - 1 ? c.dark : c.light);
        }
        R(ctx, x0 + 4 * s, base - h + 2, 2, h - 3, c.light);
        R(ctx, x0 + w - 6 * s, base - h + 2, 2, h - 3, c.light);
        const dw = Math.round(8 * s), dh = Math.round(10 * s);
        R(ctx, cx - dw / 2, base - dh, dw, dh, "#07070c");
        const pulse = 0.25 + 0.15 * Math.sin(t * 2 + it.variant);
        R(ctx, cx - dw / 2 + 1, base - dh + 1, dw - 2, dh - 1, css(ECTO_RGB, pulse));
        box = { x: x0 - 2, y: base - h - roof, w: w + 4, h: h + roof };
      }
    }
  }

  // Cause-of-death details (only once fully risen).
  if (rise >= 1) decorate(ctx, it, g, box, t);
  it.box = { x: box.x - 2, y: box.y - (g.cause === "Vanished" ? 14 : 2), w: box.w + 4, h: box.h + (g.cause === "Vanished" ? 16 : 4) };
}

function decorate(ctx: Ctx, it: Placed, g: GraveSpec, b: Placed["box"], t: number) {
  const s = it.s;
  switch (g.cause) {
    case "Rugged": {
      // open grave + dirt pile + shovel
      const hw = Math.round(14 * s);
      R(ctx, b.x + b.w / 2 - hw / 2, b.y + b.h + 1, hw, Math.max(2, Math.round(3 * s)), "#050507");
      R(ctx, b.x + b.w / 2 - hw / 2, b.y + b.h + 1, hw, 1, "#2a2018");
      const px = b.x + b.w + 2;
      for (let r = 0; r < 4; r++) R(ctx, px + r, b.y + b.h - 3 + r, 8 - r * 2, 1, r % 2 ? "#3b2a1c" : "#4a3524");
      R(ctx, px + 5, b.y + b.h - 11, 1, 8, "#6b5238");
      R(ctx, px + 4, b.y + b.h - 4, 3, 3, "#8d93a0");
      break;
    }
    case "Vanished": {
      const bob = Math.sin(t * 2 + it.variant) * 2;
      drawGhost(ctx, b.x + b.w / 2, b.y - 11 + bob, 0.85, t + it.variant);
      break;
    }
    case "Bled out": {
      for (let k = 0; k < 3; k++) {
        const dx = b.x + 2 + ((it.variant + k * 5) % Math.max(1, b.w - 4));
        const len = 2 + ((it.variant >> k) % 4);
        R(ctx, dx, b.y + 3, 1, len, "#b02a25");
        const fall = ((t * 6 + k * 3 + it.variant) % 10);
        if (fall < 6) R(ctx, dx, b.y + 3 + len + fall, 1, 1, "#e0574f");
      }
      break;
    }
    case "Drained": {
      let x = b.x + Math.round(b.w * 0.55), y = b.y + 2;
      for (let k = 0; k < Math.round(b.h * 0.6); k++) {
        R(ctx, x, y + k, 1, 1, "#22242c");
        if (k % 3 === 2) x += k % 2 ? 1 : -1;
      }
      break;
    }
    case "Abandoned": {
      for (let k = 0; k < b.h - 2; k++) if ((k + it.variant) % 3) R(ctx, b.x + (k % 2), b.y + b.h - 1 - k, 1, 1, k % 4 ? "#3f6b3a" : "#5f8f52");
      R(ctx, b.x + b.w - 4, b.y + 1, 3, 1, "rgba(200,205,215,0.55)");
      R(ctx, b.x + b.w - 2, b.y + 1, 1, 3, "rgba(200,205,215,0.55)");
      R(ctx, b.x + b.w - 3, b.y + 2, 1, 1, "rgba(200,205,215,0.4)");
      break;
    }
  }
}

const GHOST = ["..###..", ".#####.", "##.#.##", "#######", "#######", "#######", "#######", "#.#.#.#"];
function drawGhost(ctx: Ctx, cx: number, top: number, alpha: number, t: number) {
  const x0 = Math.round(cx - 3), y0 = Math.round(top);
  const glow = ctx.createRadialGradient(x0 + 3.5, y0 + 4, 0, x0 + 3.5, y0 + 4, 9);
  glow.addColorStop(0, css(ECTO_RGB, 0.22 * alpha));
  glow.addColorStop(1, css(ECTO_RGB, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(x0 - 6, y0 - 5, 19, 19);
  GHOST.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      if (ch !== "#") return;
      if (y === 7 && (x + Math.floor(t * 4)) % 2) return; // wavy hem
      ctx.fillStyle = y === 2 && (x === 2 || x === 4) ? "#0b0b14" : css(mix(hex("#e9fffb"), ECTO_RGB, y / 9), alpha);
      ctx.fillRect(x0 + x, y0 + y, 1, 1);
    });
  });
  // eyes
  ctx.fillStyle = "#0b0b14";
  ctx.fillRect(x0 + 2, y0 + 2, 1, 1);
  ctx.fillRect(x0 + 4, y0 + 2, 1, 1);
}

function drawLantern(ctx: Ctx, it: Placed, t: number, lit: number) {
  const l = it.spec as LanternSpec;
  const s = it.s;
  const h = Math.round(16 * s);
  const x = it.x, base = it.base;
  R(ctx, x, base - h, 1, h, css(mix(hex("#3a2c20"), FOG, (1 - s))));
  R(ctx, x, base - h, 4, 1, css(mix(hex("#3a2c20"), FOG, (1 - s))));
  let glow = lit;
  if (l.flicker) glow *= Math.sin(t * 13 + it.variant) > -0.2 ? 1 : 0.25;
  else glow *= 0.85 + 0.15 * Math.sin(t * 3 + it.variant);
  const lx = x + 2, ly = base - h + 1;
  const grad = ctx.createRadialGradient(lx + 1, ly + 3, 0, lx + 1, ly + 3, 16 * s);
  grad.addColorStop(0, `rgba(255,196,90,${0.45 * glow})`);
  grad.addColorStop(1, "rgba(255,196,90,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(lx - 16, ly - 14, 34, 34);
  R(ctx, lx, ly, 3, 1, "#2a2118");
  R(ctx, lx, ly + 1, 3, 4, css(mix(hex("#3b2d1c"), hex("#ffd27a"), glow)));
  R(ctx, lx + 1, ly + 2, 1, 2, css(mix(hex("#3b2d1c"), hex("#fff3c8"), glow)));
  it.box = { x: x - 3, y: base - h - 2, w: 10, h: h + 3 };
}

/* ---------- the scene ---------- */

export interface SceneOptions {
  build?: boolean; // play the rise-from-the-ground animation
  onHover?: (id: string | null, kind: "grave" | "lantern" | null, clientX: number, clientY: number) => void;
  onClick?: (id: string) => void;
}

export class GraveyardScene {
  readonly hidden: number;
  private items: Placed[];
  private bg: HTMLCanvasElement;
  private stars: [number, number, number][];
  private ctx: Ctx;
  private start = performance.now();
  private raf = 0;
  private hover: Placed | null = null;
  private wanderers: { y: number; speed: number; phase: number }[];

  constructor(private canvas: HTMLCanvasElement, spec: SceneSpec, private opts: SceneOptions = {}) {
    canvas.width = SW;
    canvas.height = SH;
    this.ctx = canvas.getContext("2d")!;
    this.ctx.imageSmoothingEnabled = false;
    const rnd = mulberry(hash(spec.seed));
    const bg = paintBackground(rnd);
    this.bg = bg.canvas;
    this.stars = bg.stars;
    const l = layout(spec, rnd);
    this.items = l.items;
    this.hidden = l.hidden;
    const deadCount = spec.graves.length;
    this.wanderers = Array.from({ length: deadCount ? Math.min(3, 1 + Math.floor(deadCount / 8)) : 0 }, () => ({
      y: 30 + rnd() * 50, speed: 4 + rnd() * 6, phase: rnd() * 400,
    }));
    if (!opts.build) this.start -= 60_000;

    if (opts.onHover || opts.onClick) {
      canvas.addEventListener("mousemove", this.onMove);
      canvas.addEventListener("mouseleave", () => this.setHover(null, 0, 0));
      canvas.addEventListener("click", (e) => {
        this.onMove(e);
        if (this.hover && opts.onClick) opts.onClick((this.hover.spec as GraveSpec).id);
      });
    }
  }

  get buildDuration() {
    return Math.max(0, ...this.items.map((i) => i.appear)) + 0.6;
  }

  private onMove = (e: MouseEvent) => {
    const r = this.canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * SW, y = ((e.clientY - r.top) / r.height) * SH;
    let hit: Placed | null = null;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const b = this.items[i].box;
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) { hit = this.items[i]; break; }
    }
    this.setHover(hit, e.clientX, e.clientY);
  };

  private setHover(p: Placed | null, cx: number, cy: number) {
    this.hover = p;
    this.canvas.style.cursor = p?.kind === "grave" ? "pointer" : "default";
    this.opts.onHover?.(p ? (p.spec as GraveSpec).id : null, p?.kind ?? null, cx, cy);
  }

  play() {
    const loop = () => {
      if (!this.canvas.isConnected) return this.stop();
      this.draw((performance.now() - this.start) / 1000);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
    return this;
  }

  stop() {
    cancelAnimationFrame(this.raf);
  }

  /** Render one frame. Pass a large t to get the finished scene. */
  draw(t: number, ctx: Ctx = this.ctx) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.bg, 0, 0);

    // twinkle
    for (const [x, y, p] of this.stars) {
      const tw = Math.sin(t * (1 + p * 2) + p * 40);
      if (tw > 0.92) R(ctx, x, y, 1, 1, "#ffffff");
      else if (tw < -0.9) R(ctx, x, y, 1, 1, "#1b1a33");
    }

    // drifting ghosts in the sky
    for (const w of this.wanderers) {
      const x = ((t * w.speed + w.phase) % (SW + 40)) - 20;
      drawGhost(ctx, x, w.y + Math.sin(t * 1.3 + w.phase) * 3, 0.45, t);
    }

    let lastRow = -1;
    for (const it of this.items) {
      if (it.row !== lastRow) {
        if (lastRow >= 0) this.fog(ctx, t, lastRow);
        lastRow = it.row;
      }
      const p = Math.max(0, Math.min(1, (t - it.appear) / 0.55));
      if (p <= 0) continue;
      if (it.kind === "lantern") {
        drawLantern(ctx, it, t, p);
        continue;
      }
      const eased = 1 - Math.pow(1 - p, 3);
      if (p < 1) {
        // still rising: hide whatever is below ground
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, SW, it.base + 1);
        ctx.clip();
        drawGrave(ctx, it, t, eased);
        ctx.restore();
      } else drawGrave(ctx, it, t, 1);
      if (p < 1) {
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI + it.variant;
          const r = p * 9 * it.s;
          R(ctx, it.x + Math.cos(a) * r, it.base - Math.abs(Math.sin(a)) * r * 0.8, 1, 1, k % 2 ? "#4a3524" : "#5c4630");
        }
      }
      if (this.hover === it) {
        const b = it.box;
        ctx.strokeStyle = ECTO;
        ctx.lineWidth = 1;
        ctx.strokeRect(Math.round(b.x) + 0.5, Math.round(b.y) + 0.5, Math.round(b.w), Math.round(b.h));
      }
    }
    this.fog(ctx, t, 3);
  }

  private fog(ctx: Ctx, t: number, layer: number) {
    const y0 = layer === 3 ? 162 : ROWS[layer].base - 4;
    const speed = 3 + layer * 2;
    for (let x = -8; x < SW + 8; x += 4) {
      const n = Math.sin((x + t * speed) * 0.05 + layer * 7) + Math.sin((x - t * speed * 0.6) * 0.11 + layer);
      const h = Math.round(3 + n * 2.5);
      if (h <= 0) continue;
      ctx.fillStyle = `rgba(150,170,200,${layer === 3 ? 0.07 : 0.05})`;
      ctx.fillRect(x, y0 - h, 4, h * 2);
    }
  }
}

/** A decorative scene for the landing page: no wallet, just atmosphere. */
export function demoSpec(seed: string): SceneSpec {
  const rnd = mulberry(hash(seed));
  const causes: Cause[] = ["Vanished", "Rugged", "Drained", "Bled out", "Abandoned"];
  const graves: GraveSpec[] = Array.from({ length: 18 }, (_, i) => ({
    id: `demo-${i}`,
    tier: (i < 2 ? 3 : i < 6 ? 2 : rnd() < 0.5 ? 1 : 0) as Tier,
    cause: causes[Math.floor(rnd() * causes.length)],
  }));
  return { seed, graves, lanterns: Array.from({ length: 5 }, (_, i) => ({ id: `l-${i}`, flicker: rnd() < 0.4 })) };
}
