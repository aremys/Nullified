import type { Graveyard } from "../server/types.ts";

const W = 1200;
const H = 630;

function money(n: number) {
  const a = Math.abs(n);
  const s = a >= 1e6 ? `${(a / 1e6).toFixed(2)}M` : a >= 1e4 ? `${(a / 1e3).toFixed(1)}K` : Math.round(a).toLocaleString("en-US");
  return `$${s}`;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lh: number, maxLines = 3) {
  const words = text.split(/\s+/);
  let line = "";
  let lines = 0;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, y);
      y += lh;
      line = w;
      if (++lines >= maxLines - 1) break;
    } else line = test;
  }
  if (line) ctx.fillText(line, x, y);
}

function stone(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, label: string) {
  ctx.save();
  ctx.fillStyle = "#2a2d36";
  ctx.strokeStyle = "#454a57";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + w / 2);
  ctx.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#9aa0ad";
  ctx.font = "600 15px 'IBM Plex Mono', monospace";
  ctx.textAlign = "center";
  ctx.fillText("RIP", x + w / 2, y + w / 2 + 6);
  ctx.fillStyle = "#e8e3d6";
  ctx.font = "700 17px 'IBM Plex Mono', monospace";
  ctx.fillText(label.slice(0, 9), x + w / 2, y + w / 2 + 34);
  ctx.restore();
}

export async function downloadShareCard(g: Graveyard) {
  await document.fonts.ready;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#0d0f14");
  bg.addColorStop(1, "#171a22");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // moon
  const moon = ctx.createRadialGradient(1050, 110, 10, 1050, 110, 120);
  moon.addColorStop(0, "rgba(240,233,210,0.9)");
  moon.addColorStop(0.4, "rgba(240,233,210,0.25)");
  moon.addColorStop(1, "rgba(240,233,210,0)");
  ctx.fillStyle = moon;
  ctx.fillRect(900, 0, 300, 260);

  const s = g.stats;
  ctx.fillStyle = "#8b8f9a";
  ctx.font = "500 22px 'IBM Plex Mono', monospace";
  ctx.fillText("2026 IN DEAD COINS", 64, 78);

  ctx.fillStyle = "#f1ece0";
  ctx.font = "700 64px 'Cormorant Garamond', serif";
  ctx.fillText(g.persona.title, 64, 160);

  ctx.fillStyle = "#c9c3b4";
  ctx.font = "italic 500 30px 'Cormorant Garamond', serif";
  wrap(ctx, `“${g.epitaph}”`, 64, 212, 760, 38, 2);

  const stats: [string, string, boolean][] = [
    [String(s.tokensBought), "coins bought", false],
    [String(s.deadCount), "buried", true],
    [`${Math.round(s.survivalRate * 100)}%`, "survived", false],
    [money(s.lostOnDeadUsd), "lost to the dead", true],
  ];
  stats.forEach(([v, l, red], i) => {
    const x = 64 + i * 205;
    ctx.fillStyle = red ? "#e0574f" : "#f1ece0";
    ctx.font = "600 46px 'IBM Plex Mono', monospace";
    ctx.fillText(v, x, 340);
    ctx.fillStyle = "#8b8f9a";
    ctx.font = "500 18px Inter, sans-serif";
    ctx.fillText(l, x, 372);
  });

  // ground + row of headstones
  ctx.fillStyle = "#0a0b0f";
  ctx.fillRect(0, 560, W, 70);
  const graves = g.tombstones.slice(0, 9);
  graves.forEach((t, i) => stone(ctx, 64 + i * 122, 432 + (i % 2) * 10, 100, 130 - (i % 2) * 10, `$${t.symbol}`));
  if (!graves.length) {
    ctx.fillStyle = "#8b8f9a";
    ctx.font = "italic 500 28px 'Cormorant Garamond', serif";
    ctx.fillText("No graves. Suspiciously clean.", 64, 500);
  }

  ctx.fillStyle = "#6c7080";
  ctx.font = "500 18px 'IBM Plex Mono', monospace";
  ctx.textAlign = "right";
  ctx.fillText(location.host, W - 48, H - 26);

  const a = document.createElement("a");
  a.download = `dead-coins-2026-${g.address.slice(0, 6)}.png`;
  a.href = c.toDataURL("image/png");
  a.click();
}
