import type { Chain, Family, TokenPosition } from "./types.ts";
import { fetchSolanaSwaps } from "./solana.ts";

const EVM_RE = /^0x[a-fA-F0-9]{40}$/;
const SOL_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function detectFamily(input: string): { family: Family; address: string } | null {
  const a = input.trim();
  if (EVM_RE.test(a)) return { family: "evm", address: a.toLowerCase() };
  if (SOL_RE.test(a)) return { family: "solana", address: a };
  return null;
}

import { DataError } from "./errors.ts";
export { DataError };

/** One trade, from the wallet's point of view, priced in USD at the time. */
export interface NormalizedSwap {
  chain: Chain;
  side: "buy" | "sell";
  coin: { address: string; name: string; symbol: string; logo: string | null };
  qty: number;
  usd: number;
  ts: string; // ISO
}

export interface Keys {
  helius?: string;
  moralis?: string;
}

/** Which wallet families this deployment can dig right now. */
export function supportedFamilies(keys: Keys): Family[] {
  return [...(keys.helius ? (["solana"] as const) : []), ...(keys.moralis ? (["evm"] as const) : [])];
}

export async function fetchSwaps(
  family: Family,
  address: string,
  keys: Keys,
): Promise<{ chains: Chain[]; swaps: NormalizedSwap[]; truncated: boolean }> {
  if (family === "solana") {
    if (!keys.helius) throw new DataError("Solana wallets aren't switched on here yet.", 503);
    const { swaps, truncated } = await fetchSolanaSwaps(address, keys.helius);
    return { chains: ["solana"], swaps, truncated };
  }
  if (!keys.moralis) {
    throw new DataError("EVM wallets aren't supported yet. Paste a Solana wallet for now.", 400);
  }
  return fetchEvmSwaps(address, keys.moralis);
}

/* ---------- EVM (Moralis; only used when MORALIS_API_KEY is set) ---------- */

export const EVM_CHAINS: Chain[] = ["eth", "base", "bsc", "arbitrum"];
const QUOTE_SYMBOLS = new Set([
  "ETH", "WETH", "BNB", "WBNB", "USDC", "USDT", "USDC.E", "USDBC", "DAI", "USDE", "USDS", "PYUSD",
  "FDUSD", "BUSD", "WBTC", "CBBTC", "BTCB", "CBETH", "STETH", "WSTETH", "ARB", "USD1", "EURC",
]);

interface MoralisToken {
  address: string | null;
  name: string | null;
  symbol: string | null;
  logo: string | null;
  amount: string | null;
  usdAmount: number | null;
}
interface MoralisSwap {
  transactionType: string;
  blockTimestamp: string;
  bought: MoralisToken | null;
  sold: MoralisToken | null;
  totalValueUsd: number | null;
}

const num = (v: unknown) => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? Math.abs(n) : 0;
};

async function fetchEvmSwaps(address: string, key: string) {
  let truncated = false;
  const perChain = await Promise.all(
    EVM_CHAINS.map(async (chain) => {
      const out: NormalizedSwap[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 3; page++) {
        const url = new URL(`https://deep-index.moralis.io/api/v2.2/wallets/${address}/swaps`);
        url.searchParams.set("chain", chain);
        url.searchParams.set("limit", "100");
        url.searchParams.set("fromDate", "2026-01-01T00:00:00Z");
        url.searchParams.set("toDate", "2026-12-31T23:59:59Z");
        if (cursor) url.searchParams.set("cursor", cursor);
        const res = await fetch(url, { headers: { "X-API-Key": key, accept: "application/json" } });
        if (res.status === 401) throw new DataError("Wallet data provider rejected the API key.", 500);
        if (!res.ok) break;
        const data = await res.json();
        for (const s of (data.result ?? []) as MoralisSwap[]) {
          if (!s.bought || !s.sold) continue;
          const bq = QUOTE_SYMBOLS.has((s.bought.symbol ?? "").toUpperCase());
          const sq = QUOTE_SYMBOLS.has((s.sold.symbol ?? "").toUpperCase());
          if (bq === sq) continue;
          const side = sq ? "buy" : "sell";
          const coin = side === "buy" ? s.bought : s.sold;
          const money = side === "buy" ? s.sold : s.bought;
          if (!coin.address) continue;
          out.push({
            chain,
            side,
            coin: { address: coin.address.toLowerCase(), name: coin.name || coin.symbol || "Unknown", symbol: coin.symbol || "???", logo: coin.logo },
            qty: num(coin.amount),
            usd: num(s.totalValueUsd) || num(money.usdAmount),
            ts: s.blockTimestamp,
          });
        }
        cursor = data.cursor || null;
        if (!cursor) break;
        if (page === 2) truncated = true;
      }
      return out;
    }),
  );
  return { chains: EVM_CHAINS, swaps: perChain.flat(), truncated };
}

/* ---------- shared ---------- */

/** Collapse trades into one position per coin the wallet bought this year. */
export function buildPositions(swaps: NormalizedSwap[]): { positions: TokenPosition[]; swapCount: number } {
  const map = new Map<string, TokenPosition>();
  for (const s of swaps) {
    const id = `${s.chain}:${s.coin.address}`;
    let p = map.get(id);
    if (!p) {
      p = {
        id, chain: s.chain, address: s.coin.address,
        name: s.coin.name, symbol: s.coin.symbol.slice(0, 16), logo: s.coin.logo,
        buys: 0, sells: 0, qtyBought: 0, qtySold: 0, spentUsd: 0, receivedUsd: 0,
        firstBuy: s.ts, lastActivity: s.ts,
      };
      map.set(id, p);
    }
    if (s.side === "buy") {
      p.buys++; p.qtyBought += s.qty; p.spentUsd += s.usd;
      if (s.ts < p.firstBuy) p.firstBuy = s.ts;
    } else {
      p.sells++; p.qtySold += s.qty; p.receivedUsd += s.usd;
    }
    if (s.ts > p.lastActivity) p.lastActivity = s.ts;
    if (!p.logo && s.coin.logo) p.logo = s.coin.logo;
  }
  const positions = [...map.values()].filter((p) => p.buys > 0 && p.spentUsd >= 1);
  return { positions, swapCount: swaps.length };
}
