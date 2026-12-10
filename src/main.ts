import "./style.css";
import type { Graveyard, TokenFate } from "../server/types.ts";
import { CHAIN_LABEL } from "../server/types.ts";
import { downloadShareCard } from "./share.ts";
import { SAMPLE_WALLETS } from "./samples.ts";

const app = document.querySelector<HTMLElement>("#app")!;

/* ---------- helpers ---------- */

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const money = (n: number) => {
  const a = Math.abs(n);
  const s = a >= 1e6 ? `${(a / 1e6).toFixed(2)}M` : a >= 1e4 ? `${(a / 1e3).toFixed(1)}K` : a >= 100 ? Math.round(a).toLocaleString("en-US") : a.toFixed(2);
  return `${n < 0 ? "-" : ""}$${s}`;
};

const pct = (n: number) => `${Math.round(n * 100)}%`;
const shortAddr = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const monthName = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleString("en-US", { month: "long", timeZone: "UTC" });
const dateStr = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const safeImg = (url: string | null) => (url && /^https:\/\//.test(url) ? url : null);

const CAUSE_ICON: Record<string, string> = {
  Vanished: "👻",
  Rugged: "🧹",
  Drained: "🚰",
  "Bled out": "🩸",
  Abandoned: "🕸️",
};
const CAUSE_HELP: Record<string, string> = {
  Vanished: "No market left on any exchange",
  Rugged: "Liquidity pulled and price down 90%+",
  Drained: "Under $1K of liquidity left",
  "Bled out": "Down 90%+ from where you bought",
  Abandoned: "Down 50%+ and almost nobody trades it",
};

/* ---------- routing ---------- */

function go(address: string | null) {
  const url = new URL(location.href);
  if (address) url.searchParams.set("w", address);
  else url.searchParams.delete("w");
  history.pushState({}, "", url);
  route();
}

window.addEventListener("popstate", route);

function route() {
  const w = new URL(location.href).searchParams.get("w");
  if (w) void dig(w, false);
  else renderHome();
}

/* ---------- home ---------- */

function renderHome(error?: string) {
  document.title = "2026 in Dead Coins";
  app.innerHTML = `
    <section class="home">
      <p class="kicker">A year in review, told as a graveyard</p>
      <h1 class="title">2026 in<br/><span>Dead Coins</span></h1>
      <p class="lede">Paste any wallet. We'll dig up every coin it bought this year, check which ones are still breathing,
      and give the dead a proper send-off.</p>
      <form class="dig-form" autocomplete="off">
        <input name="address" placeholder="Solana or EVM wallet address (0x…)" spellcheck="false" aria-label="Wallet address" required />
        <button type="submit">Dig it up</button>
      </form>
      <label class="listed"><input type="checkbox" name="listed" checked /> Add this graveyard to the public leaderboard</label>
      ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}
      <p class="chains">Solana · Ethereum · Base · BNB Chain · Arbitrum</p>
      ${
        SAMPLE_WALLETS.length
          ? `<div class="samples"><span>No wallet handy? Visit a famous graveyard:</span>
              ${SAMPLE_WALLETS.map((s) => `<button class="chip" data-addr="${esc(s.address)}">${esc(s.label)}</button>`).join("")}</div>`
          : ""
      }
    </section>
    <section class="board" id="board"><p class="muted">Counting the bodies…</p></section>
    <footer class="foot">Data: Moralis (swaps) · DexScreener (markets) · Eulogies by Claude via Netlify AI Gateway · Stored in Netlify Database.<br/>For entertainment. Not financial advice.</footer>
  `;
  const form = app.querySelector<HTMLFormElement>(".dig-form")!;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const address = (form.elements.namedItem("address") as HTMLInputElement).value.trim();
    listedPref = app.querySelector<HTMLInputElement>('input[name="listed"]')!.checked;
    fromForm = true;
    go(address);
  });
  app.querySelectorAll<HTMLButtonElement>(".chip").forEach((b) => b.addEventListener("click", () => go(b.dataset.addr!)));
  void loadBoard();
}

let listedPref = true;
let fromForm = false; // only the person typing an address decides whether it's listed

async function loadBoard() {
  const el = document.getElementById("board");
  if (!el) return;
  try {
    const res = await fetch("/api/leaderboard");
    if (!res.ok) throw new Error();
    const d = await res.json();
    if (!d.totals?.wallets) {
      el.innerHTML = `<p class="muted">The graveyard is empty. Be the first to dig.</p>`;
      return;
    }
    const row = (g: any, i: number) => `
      <li><button class="lb-row" data-addr="${esc(g.address)}">
        <span class="rank">${i + 1}</span>
        <span class="who">${esc(shortAddr(g.address))} <em>${esc(g.persona ?? "")}</em></span>
        <span class="val">${g.dead_count} dead · ${money(g.lost_usd)}</span>
      </button></li>`;
    el.innerHTML = `
      <div class="totals">
        <div><b>${d.totals.wallets.toLocaleString()}</b><span>wallets dug</span></div>
        <div><b>${d.totals.buried.toLocaleString()}</b><span>coins buried</span></div>
        <div><b>${money(d.totals.lost)}</b><span>lost to the dead</span></div>
      </div>
      <div class="boards">
        <div><h3>Biggest graveyards</h3><ol>${d.biggest.map(row).join("") || "<li class='muted'>None yet</li>"}</ol></div>
        <div><h3>Most deaths</h3><ol>${d.mostDeaths.map(row).join("") || "<li class='muted'>None yet</li>"}</ol></div>
        <div><h3>Most common graves</h3><ol>${
          d.commonGraves
            .map(
              (c: any, i: number) => `<li class="lb-static"><span class="rank">${i + 1}</span>
              <span class="who">$${esc(c.symbol)} <em>${esc(CHAIN_LABEL[c.chain as keyof typeof CHAIN_LABEL] ?? c.chain)}</em></span>
              <span class="val">in ${c.graves} graveyard${c.graves === 1 ? "" : "s"}</span></li>`,
            )
            .join("") || "<li class='muted'>None yet</li>"
        }</ol></div>
      </div>`;
    el.querySelectorAll<HTMLButtonElement>(".lb-row").forEach((b) => b.addEventListener("click", () => go(b.dataset.addr!)));
  } catch {
    el.innerHTML = "";
  }
}

/* ---------- digging ---------- */

const LOADING_LINES = [
  "Grabbing a shovel…",
  "Digging through every swap of 2026…",
  "Checking pulses on every exchange…",
  "Identifying the bodies…",
  "The undertaker is writing eulogies…",
  "Carving the headstones…",
];

let digToken = 0;

async function dig(address: string, refresh: boolean) {
  const my = ++digToken;
  app.innerHTML = `
    <section class="loading">
      <div class="shovel" aria-hidden="true">⚰️</div>
      <p class="loading-line" aria-live="polite">${LOADING_LINES[0]}</p>
      <p class="muted mono">${esc(shortAddr(address))}</p>
    </section>`;
  let i = 0;
  const timer = setInterval(() => {
    const el = app.querySelector(".loading-line");
    if (!el) return clearInterval(timer);
    i = Math.min(i + 1, LOADING_LINES.length - 1);
    el.textContent = LOADING_LINES[i];
  }, 2600);

  const explicit = fromForm;
  fromForm = false;
  try {
    let res: Response | null = null;
    if (!explicit && !refresh) {
      // Shared link: show the stored graveyard if one exists.
      const r = await fetch(`/api/graveyard?address=${encodeURIComponent(address)}`);
      if (r.ok) res = r;
    }
    res ??= await fetch("/api/graveyard", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address, refresh, ...(explicit ? { listed: listedPref } : {}) }),
    });
    const data = await res.json().catch(() => ({ error: "The graveyard returned gibberish. Try again." }));
    if (my !== digToken) return;
    if (!res.ok) throw new Error(data.error || "Something went wrong.");
    renderStory(data.graveyard as Graveyard);
  } catch (err) {
    if (my !== digToken) return;
    history.replaceState({}, "", location.pathname);
    renderHome((err as Error).message);
  } finally {
    clearInterval(timer);
  }
}

/* ---------- story ---------- */

interface Slide {
  cls: string;
  html: string;
}

function buildSlides(g: Graveyard): Slide[] {
  const s = g.stats;
  const slides: Slide[] = [];

  if (s.tokensBought === 0) {
    slides.push({
      cls: "s-intro",
      html: `<p class="kicker">2026 · ${esc(shortAddr(g.address))}</p>
        <h2>No graves here.</h2>
        <p class="big-line">This wallet didn't buy a single coin on ${
          g.family === "solana" ? "Solana" : "Ethereum, Base, BNB Chain or Arbitrum"
        } this year.</p>
        <p class="muted">Either very wise, or very asleep.</p>`,
    });
    return slides;
  }

  slides.push({
    cls: "s-intro",
    html: `<p class="kicker">2026 · ${esc(shortAddr(g.address))}</p>
      <h2>This year, <b>${s.tokensBought}</b> coin${s.tokensBought === 1 ? "" : "s"} entered this wallet.</h2>
      <p class="big-line reveal">${
        s.deadCount ? `<b class="blood">${s.deadCount}</b> never made it out.` : `Somehow, every single one is still alive.`
      }</p>`,
  });

  slides.push({
    cls: "s-rate",
    html: `<p class="kicker">Survival rate</p>
      <div class="giant ${s.survivalRate < 0.4 ? "blood" : ""}">${pct(s.survivalRate)}</div>
      <p class="big-line">${s.aliveCount} still breathing. ${s.deadCount} in the ground.</p>
      <div class="rate-bar"><span style="width:${(s.survivalRate * 100).toFixed(1)}%"></span></div>`,
  });

  if (s.deadCount) {
    slides.push({
      cls: "s-money",
      html: `<p class="kicker">Buried with them</p>
        <div class="giant blood">${money(s.lostOnDeadUsd)}</div>
        <p class="big-line">went into the ground with your dead coins,<br/>out of ${money(s.totalSpentUsd)} spent buying coins all year.</p>`,
    });
  }

  if (g.chains.length > 1 && s.deadliestChain) {
    const max = Math.max(...s.chainBreakdown.map((c) => c.bought), 1);
    slides.push({
      cls: "s-chain",
      html: `<p class="kicker">Most dangerous chain for you</p>
        <h2>${esc(CHAIN_LABEL[s.deadliestChain.chain])}</h2>
        <p class="big-line">${s.deadliestChain.deaths} death${s.deadliestChain.deaths === 1 ? "" : "s"} recorded.</p>
        <div class="bars">${s.chainBreakdown
          .map(
            (c) => `<div class="bar-row"><span>${esc(CHAIN_LABEL[c.chain])}</span>
              <div class="bar"><i style="width:${(c.bought / max) * 100}%"></i><i class="d" style="width:${(c.dead / max) * 100}%"></i></div>
              <em>${c.dead}/${c.bought}</em></div>`,
          )
          .join("")}</div>`,
    });
  } else if (s.busiestMonth) {
    slides.push({
      cls: "s-chain",
      html: `<p class="kicker">Peak degen season</p>
        <h2>${esc(monthName(s.busiestMonth.month))}</h2>
        <p class="big-line">You picked up ${s.busiestMonth.buys} new coin${s.busiestMonth.buys === 1 ? "" : "s"} that month.</p>`,
    });
  }

  if (s.causeBreakdown.length) {
    slides.push({
      cls: "s-causes",
      html: `<p class="kicker">Official causes of death</p>
        <ul class="causes">${s.causeBreakdown
          .map(
            (c) => `<li><span class="ci">${CAUSE_ICON[c.cause]}</span>
              <span><b>${esc(c.cause)}</b><small>${esc(CAUSE_HELP[c.cause])}</small></span>
              <em>${c.count}</em></li>`,
          )
          .join("")}</ul>`,
    });
  }

  const worst = g.tombstones[0];
  if (worst) {
    slides.push({
      cls: "s-worst",
      html: `<p class="kicker">The one that hurt the most</p>
        ${tombstone(worst, true)}`,
    });
  }

  slides.push({
    cls: "s-persona",
    html: `<p class="kicker">The undertaker's verdict</p>
      <h2 class="persona">${esc(g.persona.title)}</h2>
      <p class="big-line">${esc(g.persona.description)}</p>
      <p class="verdict">${esc(g.verdict)}</p>`,
  });

  return slides;
}

function tombstone(t: TokenFate, featured = false) {
  const logo = safeImg(t.logo);
  const loss = Math.max(0, -t.pnlUsd);
  return `<article class="stone ${featured ? "featured" : ""}" tabindex="0">
    <div class="stone-top">
      ${logo ? `<img src="${esc(logo)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()" />` : `<div class="rip">RIP</div>`}
    </div>
    <h4>$${esc(t.symbol)}</h4>
    <p class="name">${esc(t.name)}</p>
    <p class="dates">Bought ${esc(dateStr(t.firstBuy))} · ${t.buys} buy${t.buys === 1 ? "" : "s"}</p>
    <p class="cause">${CAUSE_ICON[t.cause ?? "Vanished"]} ${esc(t.cause)} · ${esc(CHAIN_LABEL[t.chain])}</p>
    <p class="loss">${loss > 0 ? `-${money(loss)}` : "broke even, somehow"}</p>
    ${t.eulogy ? `<blockquote>${esc(t.eulogy)}</blockquote>` : ""}
    ${t.dexUrl ? `<a class="exhume" href="${esc(t.dexUrl)}" target="_blank" rel="noopener noreferrer">view the body ↗</a>` : ""}
  </article>`;
}

function renderStory(g: Graveyard) {
  document.title = `${g.persona.title} · 2026 in Dead Coins`;
  const slides = buildSlides(g);
  let idx = 0;

  app.innerHTML = `
    <section class="story" aria-roledescription="carousel">
      <div class="progress">${slides.map(() => `<span><i></i></span>`).join("")}</div>
      <div class="slides">${slides
        .map((sl, i) => `<div class="slide ${sl.cls}" aria-hidden="${i !== 0}">${sl.html}</div>`)
        .join("")}</div>
      <div class="story-nav">
        <button class="prev" aria-label="Previous">‹</button>
        <button class="skip">Skip to the graveyard</button>
        <button class="next" aria-label="Next">›</button>
      </div>
    </section>`;

  const slideEls = [...app.querySelectorAll<HTMLElement>(".slide")];
  const bars = [...app.querySelectorAll<HTMLElement>(".progress i")];

  const show = (n: number) => {
    if (n >= slides.length) return renderGraveyard(g);
    idx = Math.max(0, n);
    slideEls.forEach((el, i) => {
      el.classList.toggle("active", i === idx);
      el.setAttribute("aria-hidden", String(i !== idx));
    });
    bars.forEach((b, i) => (b.style.width = i < idx ? "100%" : i === idx ? "100%" : "0%"));
    bars.forEach((b, i) => b.classList.toggle("now", i === idx));
  };

  app.querySelector(".next")!.addEventListener("click", () => show(idx + 1));
  app.querySelector(".prev")!.addEventListener("click", () => show(idx - 1));
  app.querySelector(".skip")!.addEventListener("click", () => renderGraveyard(g));
  app.querySelector(".slides")!.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest("a")) return;
    const x = (e as MouseEvent).clientX / window.innerWidth;
    show(x < 0.3 ? idx - 1 : idx + 1);
  });
  const onKey = (e: KeyboardEvent) => {
    if (!document.body.contains(slideEls[0])) return document.removeEventListener("keydown", onKey);
    if (e.key === "ArrowRight" || e.key === " ") show(idx + 1);
    if (e.key === "ArrowLeft") show(idx - 1);
    if (e.key === "Escape") renderGraveyard(g);
  };
  document.addEventListener("keydown", onKey);
  requestAnimationFrame(() => show(0));
}

/* ---------- full graveyard ---------- */

function renderGraveyard(g: Graveyard) {
  const s = g.stats;
  const shareUrl = `${location.origin}/?w=${encodeURIComponent(g.address)}`;
  const tweet = `My 2026 in dead coins: ${s.deadCount} of ${s.tokensBought} didn't survive (${pct(s.survivalRate)} survival rate). I'm "${g.persona.title}".\n\nDig up yours 🪦`;
  app.innerHTML = `
    <section class="yard">
      <header class="yard-head">
        <button class="back" aria-label="Back home">← Dig another</button>
        <p class="kicker">2026 · ${esc(shortAddr(g.address))} · ${esc(g.chains.map((c) => CHAIN_LABEL[c]).join(", "))}</p>
        <h2>${esc(g.persona.title)}</h2>
        <p class="epitaph">“${esc(g.epitaph)}”</p>
        <div class="yard-stats">
          <div><b>${s.tokensBought}</b><span>coins bought</span></div>
          <div><b class="blood">${s.deadCount}</b><span>buried</span></div>
          <div><b>${pct(s.survivalRate)}</b><span>survival</span></div>
          <div><b class="blood">${money(s.lostOnDeadUsd)}</b><span>lost to the dead</span></div>
        </div>
        <div class="actions">
          <button class="replay">Replay the story</button>
          <button class="card">Download share card</button>
          <a class="x" target="_blank" rel="noopener noreferrer"
             href="https://x.com/intent/post?text=${encodeURIComponent(tweet)}&url=${encodeURIComponent(shareUrl)}">Post on X</a>
          <button class="copy">Copy link</button>
        </div>
        ${g.truncated ? `<p class="muted small">Very busy wallet: this covers its most recent swaps of 2026.</p>` : ""}
      </header>

      ${
        g.tombstones.length
          ? `<h3 class="section">The graveyard <span>${g.tombstones.length}</span></h3>
             <div class="stones">${g.tombstones.map((t) => tombstone(t)).join("")}</div>`
          : `<p class="big-line center">No graves. Every coin this wallet bought is still alive.</p>`
      }

      ${
        g.survivors.length
          ? `<h3 class="section">Still breathing <span>${g.survivors.length}</span></h3>
             <ul class="survivors">${g.survivors
               .map(
                 (t) => `<li class="${t.lifeSupport ? "ls" : ""}">
                   <b>$${esc(t.symbol)}</b><em>${esc(CHAIN_LABEL[t.chain])}</em>
                   <span class="${t.pnlUsd >= 0 ? "up" : "down"}">${t.pnlUsd >= 0 ? "+" : ""}${money(t.pnlUsd)}</span>
                   ${t.lifeSupport ? `<small>on life support</small>` : ""}
                 </li>`,
               )
               .join("")}</ul>`
          : ""
      }
      <footer class="foot">Estimates from on-chain swaps and current DEX markets. Losses include coins you still hold at today's price.
      ${g.aiModel ? `Eulogies written by ${esc(g.aiModel)} via Netlify AI Gateway.` : ""} Not financial advice.</footer>
    </section>`;

  app.querySelector(".back")!.addEventListener("click", () => go(null));
  app.querySelector(".replay")!.addEventListener("click", () => renderStory(g));
  app.querySelector(".card")!.addEventListener("click", () => downloadShareCard(g));
  app.querySelector(".copy")!.addEventListener("click", async (e) => {
    const b = e.currentTarget as HTMLButtonElement;
    await navigator.clipboard.writeText(shareUrl).catch(() => {});
    b.textContent = "Copied";
    setTimeout(() => (b.textContent = "Copy link"), 1500);
  });
  window.scrollTo(0, 0);
}

route();
