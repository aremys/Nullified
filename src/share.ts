import type { Graveyard } from "../server/types.ts";
import { GraveyardScene, SH, SW, type SceneSpec } from "./scene.ts";

const W = 1200;
const H = 630;

function money(n: number) {
  const a = Math.abs(n);
  const s = a >= 1e6 ? `${(a / 1e6).toFixed(2)}M` : a >= 1e4 ? `${(a / 1e3).toFixed(1)}K` : Math.round(a).toLocaleString("en-US");
  return `$${s}`;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lh: number, maxLines: number) {
  const words = text.split(/\s+/);
  let line = "";
  let n = 0;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, y);
      y += lh;
      line = w;
      if (++n >= maxLines - 1) break;
    } else line = test;
  }
  if (line) ctx.fillText(line, x, y);
}

/** The share card is the wallet's own graveyard, with the verdict on top. */
export async function downloadShareCard(g: Graveyard, spec: SceneSpec) {
  await Promise.all([
    document.fonts.load("700 64px 'Pixelify Sans'"),
    document.fonts.load("32px VT323"),
  ]).catch(() => {});

  // Render the finished scene at native pixel size, then scale it up crisply.
  const small = document.createElement("canvas");
  const scene = new GraveyardScene(small, spec, { build: false });
  scene.draw(120);

  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  const scale = W / SW; // 3.75
  const drawH = SH * scale; // 675
  ctx.drawImage(small, 0, 0, SW, SH, 0, H - drawH, W, drawH);

  // darken the sky behind the text
  const shade = ctx.createLinearGradient(0, 0, W * 0.75, 0);
  shade.addColorStop(0, "rgba(7,7,15,0.88)");
  shade.addColorStop(0.7, "rgba(7,7,15,0.35)");
  shade.addColorStop(1, "rgba(7,7,15,0)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, 330);

  const s = g.stats;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#ebe8f5";
  ctx.font = "700 76px 'Pixelify Sans'";
  ctx.fillStyle = "#2b1a4a";
  ctx.fillText("NULLIFIED", 58, 112);
  ctx.fillStyle = "#ebe8f5";
  ctx.fillText("NULLIFIED", 52, 106);

  ctx.font = "34px VT323";
  ctx.fillStyle = "#8a8ba8";
  ctx.fillText(`MY 2026 IN DEAD COINS · VERDICT:`, 54, 152);
  ctx.font = "700 42px 'Pixelify Sans'";
  ctx.fillStyle = "#7ff5e2";
  ctx.fillText(g.persona.title, 54, 198);

  ctx.font = "32px VT323";
  ctx.fillStyle = "#d7d4ea";
  wrap(ctx, `“${g.epitaph}”`, 54, 238, 640, 32, 2);

  const stats: [string, string, string][] = [
    [String(s.deadCount), "NULLIFIED", "#ff5a4e"],
    [`${Math.round(s.survivalRate * 100)}%`, "UPTIME", "#7ff5e2"],
    [money(s.lostOnDeadUsd), "BURIED", "#ff5a4e"],
  ];
  let x = 820;
  stats.forEach(([v, l, col], i) => {
    const y = 70 + i * 82;
    ctx.fillStyle = "rgba(14,15,28,0.85)";
    ctx.fillRect(x, y - 2, 330, 70);
    ctx.fillStyle = "#262844";
    ctx.fillRect(x, y - 2, 330, 3);
    ctx.fillRect(x, y + 65, 330, 3);
    ctx.fillStyle = col;
    ctx.font = "700 44px 'Pixelify Sans'";
    ctx.fillText(v, x + 18, y + 48);
    ctx.fillStyle = "#8a8ba8";
    ctx.font = "28px VT323";
    ctx.textAlign = "right";
    ctx.fillText(l, x + 312, y + 46);
    ctx.textAlign = "left";
  });

  ctx.font = "28px VT323";
  ctx.fillStyle = "rgba(235,232,245,0.75)";
  ctx.textAlign = "right";
  ctx.fillText(location.host, W - 28, H - 20);

  const a = document.createElement("a");
  a.download = `nullified-2026-${g.address.slice(0, 6)}.png`;
  a.href = c.toDataURL("image/png");
  a.click();
}
