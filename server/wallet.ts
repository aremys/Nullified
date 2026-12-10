import type { Chain, Family, TokenPosition } from "./types.ts";

const EVM_RE = /^0x[a-fA-F0-9]{40}$/;
const SOL_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function detectFamily(input: string): { family: Family; address: string } | null {
  const a = input.trim();
  if (EVM_RE.test(a)) return { family: "evm", address: a.toLowerCase() };
  if (SOL_RE.test(a)) return { family: "solana", address: a };
  return null;
}

export const EVM_CHAINS: Chain[] = ["eth", "base", "bsc", "arbitrum"];

const YEAR_START = "2026-01-01T00:00:00Z";
const YEAR_END = "2026-12-31T23:59:59Z";
const PAGE_SIZE = 100;
const MAX_PAGES_SOLANA = 6;
const MAX_PAGES_EVM = 3;

// Tokens that are the "money" side of a trade, never the coin being gambled on.
const QUOTE_SYMBOLS = new Set([
  "SOL", "WSOL", "ETH", "WETH", "BNB", "WBNB", "USDC", "USDT", "USDC.E", "USDBC", "DAI",
  "USDE", "USDS", "PYUSD", "FDUSD", "BUSD", "WBTC", "CBBTC", "BTCB", "CBETH", "STETH",
  "WSTETH", "JITOSOL", "MSOL", "BSOL", "JUPSOL", "ARB", "USD1", "EURC",
]);

export function isQuoteToken(symbol: string | null | undefined): boolean {
  return QUOTE_SYMBOLS.has((symbol ?? "").toUpperCase());
}

interface MoralisToken {
  address: string | null;
  name: string | null;
  symbol: string | null;
  logo: string | null;
  amount: string | null;
  usdPrice: number | null;
  usdAmount: number | null;
}

interface MoralisSwap {
  transactionHash: string;
  transactionType: string;
  blockTimestamp: string;
  bought: MoralisToken | null;
  sold: MoralisToken | null;
  totalValueUsd: number | null;
}

export class DataError extends Error {
  constructor(message: string, public status = 502) {
    super(message);
  }
}

async function moralisGet(url: string, key: string): Promise<any> {
  const res = await fetch(url, { headers: { "X-API-Key": key, accept: "application/json" } });
  if (res.status === 401) throw new DataError("Wallet data provider rejected the API key.", 500);
  if (res.status === 429) throw new DataError("Too many graves being dug right now. Try again in a minute.", 429);
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    // Some chains just have nothing for a wallet; treat 4xx "not found"-ish as empty.
    if (res.status === 404 || res.status === 400) return { result: [], cursor: null, _err: body };
    throw new DataError(`Wallet data provider error (${res.status}).`);
  }
  return res.json();
}

async function fetchPaged(
  base: string,
  key: string,
  maxPages: number,
): Promise<{ swaps: MoralisSwap[]; truncated: boolean }> {
  const swaps: MoralisSwap[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < maxPages; page++) {
    const url = new URL(base);
    url.searchParams.set("limit", String(PAGE_SIZE));
    url.searchParams.set("fromDate", YEAR_START);
    url.searchParams.set("toDate", YEAR_END);
    url.searchParams.set("order", "DESC");
    if (cursor) url.searchParams.set("cursor", cursor);
    const data = await moralisGet(url.toString(), key);
    swaps.push(...((data.result ?? []) as MoralisSwap[]));
    cursor = data.cursor || null;
    if (!cursor || (data.result ?? []).length < PAGE_SIZE) return { swaps, truncated: false };
  }
  return { swaps, truncated: Boolean(cursor) };
}

export async function fetchSwaps(
  family: Family,
  address: string,
  key: string,
): Promise<{ byChain: { chain: Chain; swaps: MoralisSwap[] }[]; truncated: boolean }> {
  if (family === "solana") {
    const { swaps, truncated } = await fetchPaged(
      `https://solana-gateway.moralis.io/account/mainnet/${address}/swaps`,
      key,
      MAX_PAGES_SOLANA,
    );
    return { byChain: [{ chain: "solana", swaps }], truncated };
  }
  const results = await Promise.all(
    EVM_CHAINS.map(async (chain) => {
      const { swaps, truncated } = await fetchPaged(
        `https://deep-index.moralis.io/api/v2.2/wallets/${address}/swaps?chain=${chain}`,
        key,
        MAX_PAGES_EVM,
      );
      return { chain, swaps, truncated };
    }),
  );
  return {
    byChain: results.map(({ chain, swaps }) => ({ chain, swaps })),
    truncated: results.some((r) => r.truncated),
  };
}

const num = (v: unknown) => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? Math.abs(n) : 0;
};

/** Collapse raw swaps into one position per token that the wallet bought this year. */
export function buildPositions(byChain: { chain: Chain; swaps: MoralisSwap[] }[]): {
  positions: TokenPosition[];
  swapCount: number;
} {
  const map = new Map<string, TokenPosition>();
  let swapCount = 0;

  for (const { chain, swaps } of byChain) {
    for (const s of swaps) {
      if (!s.bought || !s.sold) continue;
      // Work out which side is the coin and which is the money.
      let side: "buy" | "sell";
      let coin: MoralisToken;
      let money: MoralisToken;
      const boughtQuote = isQuoteToken(s.bought.symbol);
      const soldQuote = isQuoteToken(s.sold.symbol);
      if (!boughtQuote && soldQuote) {
        side = "buy"; coin = s.bought; money = s.sold;
      } else if (boughtQuote && !soldQuote) {
        side = "sell"; coin = s.sold; money = s.bought;
      } else if (!boughtQuote && !soldQuote) {
        // token-to-token: count it as buying the received coin
        side = s.transactionType === "sell" ? "sell" : "buy";
        coin = side === "buy" ? s.bought : s.sold;
        money = side === "buy" ? s.sold : s.bought;
      } else {
        continue; // SOL<->USDC etc: not a gamble
      }
      if (!coin.address) continue;
      swapCount++;

      const key = `${chain}:${chain === "solana" ? coin.address : coin.address.toLowerCase()}`;
      const usd = num(s.totalValueUsd) || num(money.usdAmount) || num(coin.usdAmount);
      const qty = num(coin.amount);
      const ts = s.blockTimestamp;

      let p = map.get(key);
      if (!p) {
        p = {
          id: key,
          chain,
          address: key.split(":")[1],
          name: coin.name || coin.symbol || "Unknown",
          symbol: (coin.symbol || "???").slice(0, 16),
          logo: coin.logo || null,
          buys: 0, sells: 0, qtyBought: 0, qtySold: 0, spentUsd: 0, receivedUsd: 0,
          firstBuy: ts, lastActivity: ts,
        };
        map.set(key, p);
      }
      if (side === "buy") {
        p.buys++; p.qtyBought += qty; p.spentUsd += usd;
        if (ts < p.firstBuy) p.firstBuy = ts;
      } else {
        p.sells++; p.qtySold += qty; p.receivedUsd += usd;
      }
      if (ts > p.lastActivity) p.lastActivity = ts;
      if (!p.logo && coin.logo) p.logo = coin.logo;
    }
  }

  const positions = [...map.values()].filter((p) => p.buys > 0 && p.spentUsd >= 1);
  return { positions, swapCount };
}
