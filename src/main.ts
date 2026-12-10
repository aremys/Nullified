import "./style.css";
import type { Graveyard, TokenFate } from "../server/types.ts";
import { CAUSE_CODE, CHAIN_LABEL } from "../server/types.ts";
import { downloadShareCard } from "./share.ts";
import { SAMPLE_WALLETS } from "./samples.ts";
import { demoSpec, GraveyardScene, tierForLoss, type SceneSpec } from "./scene.ts";

const app = document.querySelector<HTMLElement>("#app")!;

/* ---------- helpers ---------- */

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const money = (n: number) => {
  const a = Math.abs(n);
  const s =
    a >= 1e6 ? `${(a / 1e6).toFixed(2)}M` : a >= 1e4 ? `${(a / 1e3).toFixed(1)}K` : a >= 100 ? Math.round(a).toLocaleString("en-US") : a.toFixed(2);
  return `${n < 0 ? "-" : ""}$${s}`;
};
const pct = (n: number) => `${Math.round(n * 100)}%`;
const shortAddr = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleString("en-US", { month: "long", timeZone: "UTC" });
const dateStr = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const safeImg = (url: string | null) => (url && /^https:\/\//.test(url) ? url : null);
const loss = (t: TokenFate) => Math.max(0, -t.pnlUsd);
const code = (t: TokenFate) => (t.cause ? CAUSE_CODE[t.cause] : { code: 200, label: "OK", help: "" });

function sceneSpec(g: Graveyard): SceneSpec {
  return {
    seed: g.address,
    graves: g.tombstones.map((t) => ({ id: t.id, tier: tierForLoss(loss(t)), cause: t.cause })),
    lanterns: g.survivors.map((s) => ({ id: s.id, flicker: s.lifeSupport })),
  };
}

/* ---------- routing ---------- */

let listedPref = true;
let evmOn = false; // learned from /api/leaderboard
let fromForm = false; // only the person typing an address decides whether it's listed

function go(address: string | null) {
  const url = new URL(location.href);
  if (address) url.searchParams.set("w", address);
  else url.searchParams.delete("w");
  history.pushState({}, "", url);
  route();
}
window.addEventListener("popstate", route);

function route() {
  const params = new URL(location.href).searchParams;
  if (import.meta.env.DEV && params.has("fixture")) {
    void import("./dev-fixture.ts").then((m) =>
      params.get("fixture") === "yard" ? renderGraveyard(m.fixtureGraveyard()) : renderStory(m.fixtureGraveyard()),
    );
    return;
  }
  const w = params.get("w");
  if (w) void dig(w, false);
  else renderHome();
}

/* ---------- home ---------- */

function renderHome(error?: string) {
  document.title = "NULLIFIED: your 2026 coins, nullified";
  app.innerHTML = `
    <section class="hero">
      <canvas class="scene hero-scene" aria-hidden="true"></canvas>
      <div class="hero-shade"></div>
      <div class="hero-copy">
        <p class="kicker">A 2026 year in review · told as a graveyard</p>
        <h1 class="logo" data-text="NULLIFIED">NULLIFIED</h1>
        <p class="tagline">Every coin your wallet bought this year. The ones that died get a grave.</p>
      </div>
    </section>

    <section class="console">
      <form class="term" autocomplete="off">
        <label for="addr" class="prompt">$ nullify</label>
        <input id="addr" name="address" placeholder="paste a Solana or EVM wallet…" spellcheck="false" required />
        <button type="submit">RUN ▸</button>
      </form>
      <div class="console-meta">
        <label class="listed"><input type="checkbox" name="listed" checked /> list my graveyard in the Hall of the Nullified</label>
        <span class="chains">SOLANA · <span class="evm">EVM coming soon</span></span>
      </div>
      ${error ? `<p class="error" role="alert"><b>✗ Build failed</b> ${esc(error)}</p>` : ""}
      ${
        SAMPLE_WALLETS.length
          ? `<div class="samples"><span>or visit a famous graveyard:</span>
              ${SAMPLE_WALLETS.map((s) => `<button class="chip" data-addr="${esc(s.address)}">${esc(s.label)}</button>`).join("")}</div>`
          : ""
      }
    </section>

    <section class="codes">
      <h2 class="px-h">How coins die here</h2>
      <div class="code-grid">
        ${Object.values(CAUSE_CODE)
          .sort((a, b) => a.code - b.code)
          .map((c) => `<div class="code-card"><b>${c.code}</b><span>${esc(c.label)}</span><small>${esc(c.help)}</small></div>`)
          .join("")}
      </div>
    </section>

    <section class="board" id="board"><p class="muted center">counting the bodies…</p></section>

    <footer class="foot">
      Swaps: Helius · Markets: DexScreener · Eulogies: Claude via <b>Netlify AI Gateway</b> · Graves kept in <b>Netlify Database</b><br/>
      Built for Netlify Unwrapped 2026 · For entertainment, not financial advice.
    </footer>`;

  new GraveyardScene(app.querySelector<HTMLCanvasElement>(".hero-scene")!, demoSpec("nullified-2026"), { build: true }).play();

  const form = app.querySelector<HTMLFormElement>(".term")!;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const address = (form.elements.namedItem("address") as HTMLInputElement).value.trim();
    if (/^0x/i.test(address) && !evmOn) {
      renderHome("EVM wallets aren't supported yet. Paste a Solana wallet for now.");
      return;
    }
    listedPref = app.querySelector<HTMLInputElement>('input[name="listed"]')!.checked;
    fromForm = true;
    go(address);
  });
  app.querySelectorAll<HTMLButtonElement>(".chip").forEach((b) => b.addEventListener("click", () => go(b.dataset.addr!)));
  void loadBoard();
}

async function loadBoard() {
  const el = document.getElementById("board");
  if (!el) return;
  try {
    const res = await fetch("/api/leaderboard");
    if (!res.ok) throw new Error();
    const d = await res.json();
    evmOn = Array.isArray(d.supported) && d.supported.includes("evm");
    const evmEl = document.querySelector(".chains .evm");
    if (evmEl && evmOn) evmEl.textContent = "ETH · BASE · BNB · ARB";
    if (!d.totals?.wallets) {
      el.innerHTML = `<p class="muted center">The Hall of the Nullified is empty. Dig the first grave.</p>`;
      return;
    }
    const row = (g: any, i: number) => `
      <li><button class="lb-row" data-addr="${esc(g.address)}">
        <span class="rank">${String(i + 1).padStart(2, "0")}</span>
        <span class="who">${esc(shortAddr(g.address))}<em>${esc(g.persona ?? "")}</em></span>
        <span class="val">${g.dead_count}✝ ${money(g.lost_usd)}</span>
      </button></li>`;
    el.innerHTML = `
      <h2 class="px-h">Hall of the Nullified</h2>
      <div class="totals">
        <div><b>${d.totals.wallets.toLocaleString()}</b><span>wallets dug</span></div>
        <div><b class="blood">${d.totals.buried.toLocaleString()}</b><span>coins nullified</span></div>
        <div><b class="blood">${money(d.totals.lost)}</b><span>buried with them</span></div>
      </div>
      <div class="boards">
        <div class="panel"><h3>Biggest graveyards</h3><ol>${d.biggest.map(row).join("") || "<li class='muted'>none yet</li>"}</ol></div>
        <div class="panel"><h3>Most deaths</h3><ol>${d.mostDeaths.map(row).join("") || "<li class='muted'>none yet</li>"}</ol></div>
        <div class="panel"><h3>Most common graves</h3><ol>${
          d.commonGraves
            .map(
              (c: any, i: number) => `<li class="lb-static"><span class="rank">${String(i + 1).padStart(2, "0")}</span>
              <span class="who">$${esc(c.symbol)}<em>${esc(CHAIN_LABEL[c.chain as keyof typeof CHAIN_LABEL] ?? c.chain)}</em></span>
              <span class="val">${c.graves} grave${c.graves === 1 ? "" : "s"}</span></li>`,
            )
            .join("") || "<li class='muted'>none yet</li>"
        }</ol></div>
      </div>`;
    el.querySelectorAll<HTMLButtonElement>(".lb-row").forEach((b) => b.addEventListener("click", () => go(b.dataset.addr!)));
  } catch {
    el.innerHTML = "";
  }
}

/* ---------- loading: a deploy log ---------- */

let digToken = 0;

async function dig(address: string, refresh: boolean) {
  const my = ++digToken;
  const family = address.startsWith("0x") ? "evm" : "solana";
  const steps = [
    `Cloning wallet ${shortAddr(address)}`,
    family === "evm" ? "Fetching 2026 swaps on Ethereum, Base, BNB Chain, Arbitrum" : "Fetching 2026 swaps on Solana",
    "Running health checks on every coin",
    "Assigning status codes",
    "Writing eulogies via Netlify AI Gateway",
    "Carving headstones",
    "Saving to Netlify Database",
  ];
  const t0 = Date.now();
  const stamp = () => {
    const s = (Date.now() - t0) / 1000;
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${(s % 60).toFixed(1).padStart(4, "0")}`;
  };
  app.innerHTML = `
    <section class="deploylog">
      <div class="log-head"><span class="dot"></span><span class="dot"></span><span class="dot"></span>
        <b>deploy · nullify ${esc(shortAddr(address))}</b></div>
      <ol class="log"></ol>
    </section>`;
  const log = app.querySelector<HTMLOListElement>(".log")!;
  const addLine = (text: string, cls = "") => {
    log.querySelector(".pending")?.classList.replace("pending", "ok");
    const li = document.createElement("li");
    li.className = cls || "pending";
    li.innerHTML = `<time>${stamp()}</time><span>${esc(text)}</span>`;
    log.appendChild(li);
  };
  let i = 0;
  addLine(steps[i++]);
  const timer = setInterval(() => {
    if (i < steps.length) addLine(steps[i++]);
  }, 1700);

  const explicit = fromForm;
  fromForm = false;
  try {
    let res: Response | null = null;
    if (!explicit && !refresh) {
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
    clearInterval(timer);
    const g = data.graveyard as Graveyard;
    addLine(
      g.stats.deadCount
        ? `Deploy failed: ${g.stats.deadCount} of ${g.stats.tokensBought} coins nullified`
        : `Deploy succeeded: ${g.stats.tokensBought} coins, 0 nullified`,
      g.stats.deadCount ? "fail" : "ok",
    );
    setTimeout(() => my === digToken && renderStory(g), 900);
  } catch (err) {
    if (my !== digToken) return;
    clearInterval(timer);
    history.replaceState({}, "", location.pathname);
    renderHome((err as Error).message);
  }
}

/* ---------- story ---------- */

interface Slide {
  cls: string;
  html: string;
  onShow?: (el: HTMLElement) => void;
}

function buildSlides(g: Graveyard): Slide[] {
  const s = g.stats;
  const slides: Slide[] = [];

  if (s.tokensBought === 0) {
    slides.push({
      cls: "s-text",
      html: `<p class="kicker">2026 · ${esc(shortAddr(g.address))}</p>
        <h2 class="px-big">200 OK</h2>
        <p class="big-line">This wallet didn't buy a single coin on ${
          g.family === "solana" ? "Solana" : "Ethereum, Base, BNB Chain or Arbitrum"
        } this year. Nothing to nullify.</p>`,
    });
    return slides;
  }

  slides.push({
    cls: "s-scene",
    html: `<canvas class="scene story-scene"></canvas>
      <div class="scene-caption">
        <p class="kicker">2026 · ${esc(shortAddr(g.address))}</p>
        <h2><b>${s.tokensBought}</b> coin${s.tokensBought === 1 ? "" : "s"} entered this wallet.</h2>
        <p class="big-line late">${
          s.deadCount ? `<b class="blood">${s.deadCount}</b> got nullified.` : `Somehow, every single one is still alive.`
        }</p>
      </div>`,
    onShow: (el) => {
      const sc = new GraveyardScene(el.querySelector("canvas")!, sceneSpec(g), { build: true }).play();
      el.querySelector<HTMLElement>(".late")!.style.animationDelay = `${Math.min(4, sc.buildDuration)}s`;
    },
  });

  slides.push({
    cls: "s-text",
    html: `<p class="kicker">Uptime</p>
      <div class="giant ${s.survivalRate < 0.4 ? "blood" : "ecto"}">${pct(s.survivalRate)}</div>
      <div class="hp"><span style="--w:${(s.survivalRate * 100).toFixed(1)}%"></span></div>
      <p class="big-line">${s.aliveCount} coin${s.aliveCount === 1 ? "" : "s"} still breathing. ${s.deadCount} in the ground.</p>`,
  });

  if (s.deadCount) {
    slides.push({
      cls: "s-text",
      html: `<p class="kicker">Buried with them</p>
        <div class="giant blood">${money(s.lostOnDeadUsd)}</div>
        <p class="big-line">went down with your dead coins,<br/>out of ${money(s.totalSpentUsd)} you spent on coins all year.</p>`,
    });
  }

  if (g.chains.length > 1 && s.deadliestChain) {
    const max = Math.max(...s.chainBreakdown.map((c) => c.bought), 1);
    slides.push({
      cls: "s-text",
      html: `<p class="kicker">Most dangerous chain for you</p>
        <h2 class="px-big">${esc(CHAIN_LABEL[s.deadliestChain.chain])}</h2>
        <p class="big-line">${s.deadliestChain.deaths} death${s.deadliestChain.deaths === 1 ? "" : "s"} on record.</p>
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
      cls: "s-text",
      html: `<p class="kicker">Peak degen season</p>
        <h2 class="px-big">${esc(monthName(s.busiestMonth.month))}</h2>
        <p class="big-line">You picked up ${s.busiestMonth.buys} new coin${s.busiestMonth.buys === 1 ? "" : "s"} that month.</p>`,
    });
  }

  if (s.causeBreakdown.length) {
    slides.push({
      cls: "s-text",
      html: `<p class="kicker">Error report</p>
        <ul class="err-list">${s.causeBreakdown
          .map((c) => {
            const k = CAUSE_CODE[c.cause];
            return `<li><b>${k.code}</b><span>${esc(k.label)}<small>${esc(k.help)}</small></span><em>×${c.count}</em></li>`;
          })
          .join("")}</ul>`,
    });
  }

  const worst = g.tombstones[0];
  if (worst) {
    const k = code(worst);
    const logo = safeImg(worst.logo);
    slides.push({
      cls: "s-text s-worst",
      html: `<p class="kicker">The one that hurt the most</p>
        <div class="worst">
          <div class="worst-code">${k.code}</div>
          <div>
            <h2 class="px-big">${logo ? `<img src="${esc(logo)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()"/>` : ""}$${esc(worst.symbol)}</h2>
            <p class="big-line">${esc(k.label)} · ${esc(CHAIN_LABEL[worst.chain])} · <span class="blood">-${money(loss(worst))}</span></p>
            ${worst.eulogy ? `<blockquote>${esc(worst.eulogy)}</blockquote>` : ""}
          </div>
        </div>`,
    });
  }

  slides.push({
    cls: "s-text",
    html: `<p class="kicker">The undertaker's verdict</p>
      <h2 class="px-big ecto">${esc(g.persona.title)}</h2>
      <p class="big-line">${esc(g.persona.description)}</p>
      <p class="verdict">${esc(g.verdict)}</p>`,
  });

  return slides;
}

function renderStory(g: Graveyard) {
  document.title = `${g.persona.title} · NULLIFIED`;
  const slides = buildSlides(g);
  let idx = -1;

  app.innerHTML = `
    <section class="story">
      <div class="progress">${slides.map(() => `<span><i></i></span>`).join("")}</div>
      <div class="slides">${slides.map((sl) => `<div class="slide ${sl.cls}" aria-hidden="true">${sl.html}</div>`).join("")}</div>
      <div class="story-nav">
        <button class="prev" aria-label="Previous">◂</button>
        <button class="skip">skip to the graveyard ▸▸</button>
        <button class="next" aria-label="Next">▸</button>
      </div>
    </section>`;

  const slideEls = [...app.querySelectorAll<HTMLElement>(".slide")];
  const bars = [...app.querySelectorAll<HTMLElement>(".progress i")];
  const shown = new Set<number>();

  const show = (n: number) => {
    if (n >= slides.length) return renderGraveyard(g);
    idx = Math.max(0, n);
    slideEls.forEach((el, i) => {
      el.classList.toggle("active", i === idx);
      el.setAttribute("aria-hidden", String(i !== idx));
    });
    bars.forEach((b, i) => {
      b.classList.toggle("done", i < idx);
      b.classList.toggle("now", i === idx);
    });
    if (!shown.has(idx)) {
      shown.add(idx);
      slides[idx].onShow?.(slideEls[idx]);
    }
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
    if (!slideEls[0].isConnected) return document.removeEventListener("keydown", onKey);
    if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); show(idx + 1); }
    if (e.key === "ArrowLeft") show(idx - 1);
    if (e.key === "Escape") renderGraveyard(g);
  };
  document.addEventListener("keydown", onKey);
  show(0);
}

/* ---------- the graveyard ---------- */

function logRow(t: TokenFate) {
  const k = code(t);
  const logo = safeImg(t.logo);
  return `<li class="row dead" id="g-${esc(t.id.replace(/[^a-zA-Z0-9]/g, ""))}">
    <div class="row-main">
      <span class="mark">✗</span>
      <span class="status s${k.code}">${k.code}</span>
      <span class="coin">${logo ? `<img src="${esc(logo)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()"/>` : ""}$${esc(t.symbol)}<em>${esc(t.name)}</em></span>
      <span class="chain">${esc(CHAIN_LABEL[t.chain])}</span>
      <span class="amt blood">${loss(t) > 0 ? `-${money(loss(t))}` : "±$0"}</span>
    </div>
    <div class="row-sub">
      <span class="label">${esc(k.label)} · bought ${esc(dateStr(t.firstBuy))} · ${t.buys} buy${t.buys === 1 ? "" : "s"}${
        t.drawdown != null ? ` · ${Math.round(t.drawdown * 100)}% down` : ""
      }</span>
      ${t.eulogy ? `<blockquote>${esc(t.eulogy)}</blockquote>` : ""}
      ${t.dexUrl ? `<a href="${esc(t.dexUrl)}" target="_blank" rel="noopener noreferrer">view the body ↗</a>` : ""}
    </div>
  </li>`;
}

function renderGraveyard(g: Graveyard) {
  const s = g.stats;
  const shareUrl = `${location.origin}/?w=${encodeURIComponent(g.address)}`;
  const tweet = `My 2026 got NULLIFIED: ${s.deadCount} of ${s.tokensBought} coins died (${pct(s.survivalRate)} uptime). Verdict: "${g.persona.title}" 🪦\n\nNullify yours:`;
  const byId = new Map(g.tombstones.concat(g.survivors).map((t) => [t.id, t]));

  app.innerHTML = `
    <section class="yard">
      <nav class="yard-nav"><button class="back">◂ nullify another</button><span class="logo-sm">NULLIFIED</span></nav>
      <div class="scene-wrap">
        <canvas class="scene yard-scene"></canvas>
        <div class="tip" hidden></div>
      </div>
      <header class="yard-head">
        <p class="kicker">2026 · ${esc(shortAddr(g.address))} · ${esc(g.chains.map((c) => CHAIN_LABEL[c]).join(" · "))}</p>
        <h2 class="px-big ecto">${esc(g.persona.title)}</h2>
        <p class="epitaph">“${esc(g.epitaph)}”</p>
        <div class="yard-stats">
          <div><b>${s.tokensBought}</b><span>coins bought</span></div>
          <div><b class="blood">${s.deadCount}</b><span>nullified</span></div>
          <div><b class="ecto">${pct(s.survivalRate)}</b><span>uptime</span></div>
          <div><b class="blood">${money(s.lostOnDeadUsd)}</b><span>buried with them</span></div>
        </div>
        <div class="actions">
          <button class="primary card">⬇ share card</button>
          <a class="x" target="_blank" rel="noopener noreferrer"
             href="https://x.com/intent/post?text=${encodeURIComponent(tweet)}&url=${encodeURIComponent(shareUrl)}">post on X</a>
          <button class="copy">copy link</button>
          <button class="replay">replay ▸</button>
        </div>
        <p class="muted small">Hover a grave to see who's buried there.${g.truncated ? " Very busy wallet: this covers its most recent swaps of 2026." : ""}</p>
      </header>

      <section class="report">
        <div class="log-head"><span class="dot"></span><span class="dot"></span><span class="dot"></span>
          <b>deploy log · ${s.deadCount ? `<span class="blood">failed</span>` : `<span class="ecto">published</span>`}</b></div>
        <p class="summary">${
          s.deadCount
            ? `✗ Deploy failed: ${s.deadCount} of ${s.tokensBought} coins nullified · uptime ${pct(s.survivalRate)}`
            : `✓ Deploy succeeded: ${s.tokensBought} coins, 0 nullified`
        }</p>
        <ol class="rows">${g.tombstones.map(logRow).join("")}</ol>
        ${
          g.survivors.length
            ? `<ol class="rows alive">${g.survivors
                .map(
                  (t) => `<li class="row ${t.lifeSupport ? "warn" : "ok"}"><div class="row-main">
                    <span class="mark">${t.lifeSupport ? "!" : "✓"}</span>
                    <span class="status">${t.lifeSupport ? "206" : "200"}</span>
                    <span class="coin">$${esc(t.symbol)}<em>${t.lifeSupport ? "Partial Content · on life support" : "OK · still breathing"}</em></span>
                    <span class="chain">${esc(CHAIN_LABEL[t.chain])}</span>
                    <span class="amt ${t.pnlUsd >= 0 ? "ecto" : "blood"}">${t.pnlUsd >= 0 ? "+" : ""}${money(t.pnlUsd)}</span>
                  </div></li>`,
                )
                .join("")}</ol>`
            : ""
        }
      </section>
      <footer class="foot">Estimates from on-chain swaps and current DEX markets; losses count coins still held at today's price.
        ${g.aiModel ? `Eulogies by ${esc(g.aiModel)} via Netlify AI Gateway.` : ""} Not financial advice.</footer>
    </section>`;

  const tip = app.querySelector<HTMLElement>(".tip")!;
  const wrap = app.querySelector<HTMLElement>(".scene-wrap")!;
  const scene = new GraveyardScene(app.querySelector<HTMLCanvasElement>(".yard-scene")!, sceneSpec(g), {
    build: false,
    onHover: (id, kind, cx, cy) => {
      const t = id ? byId.get(id) : null;
      if (!t) return void (tip.hidden = true);
      const k = code(t);
      tip.innerHTML =
        kind === "lantern"
          ? `<b>$${esc(t.symbol)}</b><span class="ecto">${t.lifeSupport ? "206 · on life support" : "200 · still breathing"}</span>`
          : `<b>$${esc(t.symbol)}</b><span class="blood">${k.code} ${esc(k.label)} · -${money(loss(t))}</span>${
              t.eulogy ? `<i>${esc(t.eulogy)}</i>` : ""
            }`;
      const r = wrap.getBoundingClientRect();
      tip.style.left = `${Math.min(cx - r.left + 14, r.width - 270)}px`;
      tip.style.top = `${cy - r.top + 14}px`;
      tip.hidden = false;
    },
    onClick: (id) => {
      document.getElementById(`g-${id.replace(/[^a-zA-Z0-9]/g, "")}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    },
  }).play();
  if (scene.hidden > 0) {
    wrap.insertAdjacentHTML("beforeend", `<span class="more">+${scene.hidden} more in the log below</span>`);
  }

  app.querySelector(".back")!.addEventListener("click", () => go(null));
  app.querySelector(".replay")!.addEventListener("click", () => renderStory(g));
  app.querySelector(".card")!.addEventListener("click", () => downloadShareCard(g, sceneSpec(g)));
  app.querySelector(".copy")!.addEventListener("click", async (e) => {
    const b = e.currentTarget as HTMLButtonElement;
    await navigator.clipboard.writeText(shareUrl).catch(() => {});
    b.textContent = "copied ✓";
    setTimeout(() => (b.textContent = "copy link"), 1500);
  });
  window.scrollTo(0, 0);
}

route();
