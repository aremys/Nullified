// Development-only sample data for checking the UI without hitting the APIs.
// Loaded only in `vite dev` via ?fixture=1; never shipped as real results.
import type { Cause, Chain, Graveyard, TokenFate } from "../server/types.ts";

const causes: Cause[] = ["Rugged", "Vanished", "Bled out", "Drained", "Abandoned"];
const chains: Chain[] = ["base", "solana", "eth", "bsc", "arbitrum"];

function fate(i: number, dead: boolean): TokenFate {
  const spent = [9200, 4100, 1300, 820, 410, 260, 130, 75, 40, 22][i % 10] * (dead ? 1 : 0.5);
  const cause = dead ? causes[i % causes.length] : null;
  return {
    id: `base:0xfixture${i}`, chain: chains[i % chains.length], address: `0xfixture${i}`,
    name: `Fixture Coin ${i}`, symbol: `FIX${i}`, logo: null, buys: 1 + (i % 4), sells: i % 2,
    qtyBought: 1000, qtySold: 200, spentUsd: spent, receivedUsd: dead ? spent * 0.1 : spent * 1.4,
    firstBuy: `2026-0${1 + (i % 9)}-1${i % 9}T10:00:00Z`, lastActivity: `2026-10-0${1 + (i % 9)}T10:00:00Z`,
    avgBuyPrice: 0.01, currentPrice: dead ? 0.0001 : 0.012, liquidityUsd: dead ? 300 : 90000,
    volume24h: dead ? 0 : 12000, dexUrl: null, drawdown: dead ? 0.97 : 0.2,
    currentValueUsd: dead ? 0 : spent * 0.3, pnlUsd: dead ? -spent * 0.9 : spent * 0.7,
    dead, cause, lifeSupport: !dead && i % 3 === 0,
    eulogy: dead ? "Fixture eulogy: it came, it pumped, it 404'd." : undefined,
  };
}

export function fixtureGraveyard(): Graveyard {
  const tombstones = Array.from({ length: 22 }, (_, i) => fate(i, true));
  const survivors = Array.from({ length: 7 }, (_, i) => fate(i + 30, false));
  return {
    address: "0x000000000000000000000000000000000000dEaD",
    family: "evm",
    chains: ["eth", "base", "bsc", "arbitrum"],
    generatedAt: new Date().toISOString(),
    stats: {
      tokensBought: 29, swaps: 120, deadCount: 22, aliveCount: 7, survivalRate: 7 / 29,
      totalSpentUsd: 21000, lostOnDeadUsd: 15400, netPnlUsd: -11000,
      deadliestChain: { chain: "base", deaths: 9 },
      chainBreakdown: [
        { chain: "base", bought: 11, dead: 9 }, { chain: "eth", bought: 8, dead: 6 },
        { chain: "bsc", bought: 6, dead: 5 }, { chain: "arbitrum", bought: 4, dead: 2 },
      ],
      causeBreakdown: [
        { cause: "Rugged", count: 7 }, { cause: "Vanished", count: 5 }, { cause: "Bled out", count: 5 },
        { cause: "Drained", count: 3 }, { cause: "Abandoned", count: 2 },
      ],
      busiestMonth: { month: "2026-03", buys: 9 },
      biggestLoss: { id: tombstones[0].id, symbol: "FIX0", lossUsd: 8280 },
      bestSurvivor: { id: survivors[0].id, symbol: "FIX30", pnlUsd: 3200 },
    },
    tombstones,
    survivors,
    persona: { title: "The Fixture Ape", description: "A sample persona used only while developing." },
    verdict: "Sample verdict for layout testing. 22 of 29 coins nullified.",
    epitaph: "Here lies a test wallet. It never existed.",
    aiModel: null,
    truncated: false,
  };
}
