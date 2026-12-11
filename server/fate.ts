import type { Cause, Chain, GraveyardStats, TokenFate, TokenPosition } from "./types.ts";

const DEX_CHAIN: Record<Chain, string> = {
  solana: "solana",
  eth: "ethereum",
  base: "base",
  bsc: "bsc",
  arbitrum: "arbitrum",
};

interface DexPair {
  baseToken: { address: string };
  priceUsd?: string;
  liquidity?: { usd?: number };
  volume?: { h24?: number };
  url?: string;
}

interface Market {
  price: number | null;
  liquidity: number;
  volume24h: number;
  url: string | null;
}

/** Look up the deepest live market for every token. Missing = no market anywhere. */
async function fetchMarkets(positions: TokenPosition[]): Promise<{ markets: Map<string, Market>; unknown: Set<string> }> {
  const out = new Map<string, Market>();
  const unknown = new Set<string>(); // lookups that failed: never bury these by mistake
  const groups = new Map<Chain, TokenPosition[]>();
  for (const p of positions) {
    const g = groups.get(p.chain) ?? [];
    g.push(p);
    groups.set(p.chain, g);
  }

  const jobs: Promise<void>[] = [];
  for (const [chain, list] of groups) {
    for (let i = 0; i < list.length; i += 30) {
      const batch = list.slice(i, i + 30);
      jobs.push(
        (async () => {
          const url = `https://api.dexscreener.com/tokens/v1/${DEX_CHAIN[chain]}/${batch
            .map((p) => p.address)
            .join(",")}`;
          let pairs: DexPair[] = [];
          let ok = false;
          for (let attempt = 0; attempt < 2 && !ok; attempt++) {
            try {
              const res = await fetch(url, { headers: { accept: "application/json" } });
              if (res.ok) {
                const body = await res.json();
                if (Array.isArray(body)) { pairs = body; ok = true; }
              }
            } catch {
              /* retry once */
            }
            if (!ok && attempt === 0) await new Promise((r) => setTimeout(r, 700));
          }
          if (!ok) batch.forEach((p) => unknown.add(p.id));
          for (const pair of Array.isArray(pairs) ? pairs : []) {
            const addr = chain === "solana" ? pair.baseToken.address : pair.baseToken.address.toLowerCase();
            const id = `${chain}:${addr}`;
            const liq = pair.liquidity?.usd ?? 0;
            const prev = out.get(id);
            if (!prev || liq > prev.liquidity) {
              const price = pair.priceUsd ? parseFloat(pair.priceUsd) : NaN;
              out.set(id, {
                price: Number.isFinite(price) ? price : null,
                liquidity: liq,
                volume24h: pair.volume?.h24 ?? 0,
                url: pair.url ?? null,
              });
            }
          }
        })(),
      );
    }
  }
  await Promise.all(jobs);
  return { markets: out, unknown };
}

function judge(p: TokenPosition, m: Market | undefined, lookupFailed = false): TokenFate {
  const avgBuyPrice = p.qtyBought > 0 ? p.spentUsd / p.qtyBought : null;
  const currentPrice = m?.price ?? null;
  const drawdown =
    avgBuyPrice && currentPrice != null ? Math.max(0, Math.min(1, 1 - currentPrice / avgBuyPrice)) : null;
  const remaining = Math.max(0, p.qtyBought - p.qtySold);

  let cause: Cause | null = null;
  if (!m) cause = lookupFailed ? null : "Vanished";
  else if (m.liquidity < 1000) cause = drawdown != null && drawdown >= 0.9 ? "Rugged" : "Drained";
  else if (drawdown != null && drawdown >= 0.9) cause = "Bled out";
  else if (m.volume24h < 50 && drawdown != null && drawdown >= 0.5) cause = "Abandoned";

  const dead = cause !== null;
  const currentValueUsd = dead || currentPrice == null ? 0 : remaining * currentPrice;
  const pnlUsd = p.receivedUsd + currentValueUsd - p.spentUsd;

  return {
    ...p,
    avgBuyPrice,
    currentPrice,
    liquidityUsd: m?.liquidity ?? null,
    volume24h: m?.volume24h ?? null,
    dexUrl: m?.url ?? null,
    drawdown,
    currentValueUsd,
    pnlUsd,
    dead,
    cause,
    lifeSupport: !dead && drawdown != null && drawdown >= 0.7,
  };
}

export async function decideFates(positions: TokenPosition[]): Promise<TokenFate[]> {
  const { markets, unknown } = await fetchMarkets(positions);
  return positions.map((p) => judge(p, markets.get(p.id), unknown.has(p.id)));
}

export function summarize(fates: TokenFate[], swapCount: number): GraveyardStats {
  const dead = fates.filter((f) => f.dead);
  const alive = fates.filter((f) => !f.dead);

  const chains = new Map<Chain, { bought: number; dead: number }>();
  for (const f of fates) {
    const c = chains.get(f.chain) ?? { bought: 0, dead: 0 };
    c.bought++;
    if (f.dead) c.dead++;
    chains.set(f.chain, c);
  }
  const chainBreakdown = [...chains.entries()]
    .map(([chain, v]) => ({ chain, ...v }))
    .sort((a, b) => b.dead - a.dead || b.bought - a.bought);

  const causes = new Map<Cause, number>();
  for (const f of dead) causes.set(f.cause!, (causes.get(f.cause!) ?? 0) + 1);

  const months = new Map<string, number>();
  for (const f of fates) {
    const m = f.firstBuy.slice(0, 7);
    months.set(m, (months.get(m) ?? 0) + 1);
  }
  const busiest = [...months.entries()].sort((a, b) => b[1] - a[1])[0];

  const lossOf = (f: TokenFate) => Math.max(0, -f.pnlUsd);
  const biggest = [...dead].sort((a, b) => lossOf(b) - lossOf(a))[0];
  const best = [...alive].sort((a, b) => b.pnlUsd - a.pnlUsd)[0];

  return {
    tokensBought: fates.length,
    swaps: swapCount,
    deadCount: dead.length,
    aliveCount: alive.length,
    survivalRate: fates.length ? alive.length / fates.length : 0,
    totalSpentUsd: fates.reduce((s, f) => s + f.spentUsd, 0),
    lostOnDeadUsd: dead.reduce((s, f) => s + lossOf(f), 0),
    netPnlUsd: fates.reduce((s, f) => s + f.pnlUsd, 0),
    deadliestChain: chainBreakdown[0]?.dead ? { chain: chainBreakdown[0].chain, deaths: chainBreakdown[0].dead } : null,
    chainBreakdown,
    causeBreakdown: [...causes.entries()].map(([cause, count]) => ({ cause, count })).sort((a, b) => b.count - a.count),
    busiestMonth: busiest ? { month: busiest[0], buys: busiest[1] } : null,
    biggestLoss: biggest ? { id: biggest.id, symbol: biggest.symbol, lossUsd: lossOf(biggest) } : null,
    bestSurvivor: best && best.pnlUsd > 0 ? { id: best.id, symbol: best.symbol, pnlUsd: best.pnlUsd } : null,
  };
}
