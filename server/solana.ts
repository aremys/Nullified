/**
 * Solana swap history via Helius (free plan): Enhanced Transactions filtered to SWAP,
 * token names/logos via DAS getAssetBatch, and daily SOL/USD closes to price each trade.
 */
import { DataError } from "./errors.ts";
import type { NormalizedSwap } from "./wallet.ts";

const HELIUS = "https://mainnet.helius-rpc.com";
const YEAR_START_S = Math.floor(Date.parse("2026-01-01T00:00:00Z") / 1000);
const YEAR_END_S = Math.floor(Date.parse("2027-01-01T00:00:00Z") / 1000) - 1;
const MAX_CALLS = 10; // keeps a dig well inside the 60s function limit
const PAGE = 100;

const WSOL = "So11111111111111111111111111111111111111112";
const STABLES = new Set([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB", // USD1
]);
// Liquid-staked SOL and wrapped majors are "money", not gambles.
const QUOTE_MINTS = new Set([
  WSOL,
  ...STABLES,
  "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", // mSOL
  "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", // jitoSOL
  "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1", // bSOL
  "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v", // jupSOL
  "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh", // WBTC
  "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", // WETH
  "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", // cbBTC
]);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface HeliusTokenTransfer {
  fromUserAccount?: string | null;
  toUserAccount?: string | null;
  mint: string;
  tokenAmount?: number;
  rawTokenAmount?: { tokenAmount: string; decimals: number } | string;
  decimals?: number;
}
interface HeliusNativeTransfer {
  fromUserAccount?: string | null;
  toUserAccount?: string | null;
  amount: number; // lamports
}
interface HeliusTx {
  signature: string;
  timestamp: number;
  type: string;
  transactionError?: unknown;
  tokenTransfers?: HeliusTokenTransfer[];
  nativeTransfers?: HeliusNativeTransfer[];
}

function uiAmount(t: HeliusTokenTransfer): number {
  if (typeof t.tokenAmount === "number") return t.tokenAmount;
  const raw = t.rawTokenAmount;
  if (raw && typeof raw === "object") return Number(raw.tokenAmount) / 10 ** (raw.decimals ?? 0);
  if (typeof raw === "string") return Number(raw) / 10 ** (t.decimals ?? 0);
  return 0;
}

/**
 * Page through the wallet's 2026 transactions, newest first. No type filter: Helius labels
 * many memecoin buys on newer DEXes as TRANSFER/UNKNOWN, so normalize() decides what's a trade.
 */
async function fetchSwapTxs(address: string, key: string): Promise<{ txs: HeliusTx[]; truncated: boolean }> {
  const txs: HeliusTx[] = [];
  let before: string | null = null;
  for (let call = 0; call < MAX_CALLS; call++) {
    const url = new URL(`${HELIUS}/v0/addresses/${address}/transactions`);
    url.searchParams.set("api-key", key);
    url.searchParams.set("limit", String(PAGE));
    url.searchParams.set("sort-order", "desc");
    url.searchParams.set("gte-time", String(YEAR_START_S));
    url.searchParams.set("lte-time", String(YEAR_END_S));
    if (before) url.searchParams.set("before-signature", before);

    let res = await fetch(url, { headers: { accept: "application/json" } });
    if (res.status === 429) {
      await sleep(1200);
      res = await fetch(url, { headers: { accept: "application/json" } });
    }
    const text = await res.text();
    if (res.status === 401 || res.status === 403) throw new DataError("Wallet data provider rejected the API key.", 500);
    if (res.status === 429) throw new DataError("Too many graves being dug right now. Try again in a minute.", 429);

    // Helius scans in windows; an empty window tells us where to continue.
    const cont = text.match(/before-signature`? parameter set to ([1-9A-HJ-NP-Za-km-z]{60,100})/);
    if (cont) {
      before = cont[1];
      continue;
    }
    if (!res.ok) {
      if (/search period/i.test(text)) return { txs, truncated: false };
      throw new DataError(`Wallet data provider error (${res.status}).`);
    }
    let page: HeliusTx[];
    try {
      page = JSON.parse(text);
    } catch {
      throw new DataError("Wallet data provider returned something unreadable.");
    }
    if (!Array.isArray(page) || page.length === 0) return { txs, truncated: false };
    txs.push(...page.filter((t) => !t.transactionError));
    before = page[page.length - 1].signature;
    if (page.length < PAGE) return { txs, truncated: false };
  }
  return { txs, truncated: true };
}

/** Daily SOL/USD closes for 2026, keyed by YYYY-MM-DD. */
async function solPrices(): Promise<{ byDay: Map<string, number>; latest: number }> {
  const byDay = new Map<string, number>();
  try {
    const res = await fetch(
      `https://data-api.binance.vision/api/v3/klines?symbol=SOLUSDT&interval=1d&startTime=${YEAR_START_S * 1000}&limit=400`,
    );
    if (res.ok) {
      for (const k of (await res.json()) as [number, string, string, string, string][]) {
        byDay.set(new Date(k[0]).toISOString().slice(0, 10), parseFloat(k[4]));
      }
    }
  } catch {
    /* fall through to Kraken */
  }
  if (!byDay.size) {
    try {
      const res = await fetch(`https://api.kraken.com/0/public/OHLC?pair=SOLUSD&interval=1440&since=${YEAR_START_S}`);
      const json = await res.json();
      const rows: [number, string, string, string, string][] = Object.values(json.result ?? {}).find(Array.isArray) as any;
      for (const k of rows ?? []) byDay.set(new Date(k[0] * 1000).toISOString().slice(0, 10), parseFloat(k[4]));
    } catch {
      /* no prices */
    }
  }
  if (!byDay.size) throw new DataError("Couldn't load SOL prices to value the trades. Try again shortly.");
  const latest = [...byDay.values()].at(-1)!;
  return { byDay, latest };
}

interface AssetMeta {
  name: string;
  symbol: string;
  logo: string | null;
}

async function assetMeta(mints: string[], key: string): Promise<Map<string, AssetMeta>> {
  const out = new Map<string, AssetMeta>();
  for (let i = 0; i < mints.length; i += 1000) {
    const ids = mints.slice(i, i + 1000);
    try {
      const res = await fetch(`${HELIUS}/?api-key=${key}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: "meta", method: "getAssetBatch", params: { ids } }),
      });
      const json = await res.json();
      for (const a of (json.result ?? []) as any[]) {
        if (!a?.id) continue;
        const files: any[] = a.content?.files ?? [];
        const img = a.content?.links?.image ?? files[0]?.cdn_uri ?? files[0]?.uri ?? null;
        out.set(a.id, {
          name: a.content?.metadata?.name || a.token_info?.symbol || "Unknown",
          symbol: a.content?.metadata?.symbol || a.token_info?.symbol || "???",
          logo: typeof img === "string" ? img : null,
        });
      }
    } catch {
      /* names fall back to DexScreener / short mint */
    }
  }
  return out;
}

/** Turn one parsed swap into "spent X USD on coin Y" (or received, for sells). */
function normalize(tx: HeliusTx, wallet: string, solUsd: number): { side: "buy" | "sell"; mint: string; qty: number; usd: number } | null {
  const tokenDelta = new Map<string, number>();
  for (const t of tx.tokenTransfers ?? []) {
    const amt = uiAmount(t);
    if (!amt) continue;
    if (t.toUserAccount === wallet) tokenDelta.set(t.mint, (tokenDelta.get(t.mint) ?? 0) + amt);
    if (t.fromUserAccount === wallet) tokenDelta.set(t.mint, (tokenDelta.get(t.mint) ?? 0) - amt);
  }
  let native = 0;
  for (const n of tx.nativeTransfers ?? []) {
    if (n.toUserAccount === wallet) native += n.amount / 1e9;
    if (n.fromUserAccount === wallet) native -= n.amount / 1e9;
  }
  const wsol = tokenDelta.get(WSOL) ?? 0;
  // Wrapping/unwrapping SOL shows up as both a native and a wSOL movement: count it once.
  let sol: number;
  if (wsol && native && Math.sign(wsol) === Math.sign(native)) sol = Math.abs(wsol) > Math.abs(native) ? wsol : native;
  else if (wsol && Math.abs(native) < 0.003) sol = wsol; // only rent noise on the native side
  else sol = native + wsol;

  let stable = 0;
  for (const m of STABLES) stable += tokenDelta.get(m) ?? 0;
  const moneyUsd = sol * solUsd + stable;

  const coins = [...tokenDelta.entries()].filter(([m, d]) => !QUOTE_MINTS.has(m) && Math.abs(d) > 0);
  if (coins.length !== 1) return null; // token-to-token or multi-leg: can't price it cleanly
  const [mint, delta] = coins[0];
  if (delta > 0 && moneyUsd < 0) return { side: "buy", mint, qty: delta, usd: -moneyUsd };
  if (delta < 0 && moneyUsd > 0) return { side: "sell", mint, qty: -delta, usd: moneyUsd };
  return null;
}

export async function fetchSolanaSwaps(address: string, key: string): Promise<{ swaps: NormalizedSwap[]; truncated: boolean }> {
  const [{ txs, truncated }, prices] = await Promise.all([fetchSwapTxs(address, key), solPrices()]);
  const raw = txs
    .map((tx) => {
      const day = new Date(tx.timestamp * 1000).toISOString().slice(0, 10);
      const n = normalize(tx, address, prices.byDay.get(day) ?? prices.latest);
      return n ? { ...n, ts: new Date(tx.timestamp * 1000).toISOString() } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const meta = await assetMeta([...new Set(raw.map((r) => r.mint))], key);
  const swaps: NormalizedSwap[] = raw.map((r) => {
    const m = meta.get(r.mint);
    return {
      chain: "solana",
      side: r.side,
      coin: { address: r.mint, name: m?.name ?? `${r.mint.slice(0, 4)}…${r.mint.slice(-4)}`, symbol: m?.symbol ?? r.mint.slice(0, 5), logo: m?.logo ?? null },
      qty: r.qty,
      usd: r.usd,
      ts: r.ts,
    };
  });
  return { swaps, truncated };
}
