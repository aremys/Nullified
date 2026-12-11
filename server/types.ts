export type Family = "evm" | "solana";
export type Chain = "solana" | "eth" | "base" | "bsc" | "arbitrum";

export const CHAIN_LABEL: Record<Chain, string> = {
  solana: "Solana",
  eth: "Ethereum",
  base: "Base",
  bsc: "BNB Chain",
  arbitrum: "Arbitrum",
};

export type Cause = "Vanished" | "Rugged" | "Drained" | "Bled out" | "Abandoned";

/** Every death gets an HTTP status code. */
export const CAUSE_CODE: Record<Cause, { code: number; label: string; help: string }> = {
  Vanished: { code: 404, label: "Coin Not Found", help: "No market left on any exchange" },
  Rugged: { code: 410, label: "Gone", help: "Liquidity pulled, price down 90%+" },
  Drained: { code: 503, label: "Liquidity Unavailable", help: "Under $1K of liquidity left" },
  Abandoned: { code: 504, label: "Gateway Timeout", help: "Down 50%+ and nobody trades it" },
  "Bled out": { code: 500, label: "Internal Bleeding", help: "Down 90%+ from where you bought" },
};

export interface TokenPosition {
  id: string; // chain:address
  chain: Chain;
  address: string;
  name: string;
  symbol: string;
  logo: string | null;
  buys: number;
  sells: number;
  qtyBought: number;
  qtySold: number;
  spentUsd: number;
  receivedUsd: number;
  firstBuy: string; // ISO
  lastActivity: string; // ISO
}

export interface TokenFate extends TokenPosition {
  avgBuyPrice: number | null;
  currentPrice: number | null;
  liquidityUsd: number | null;
  volume24h: number | null;
  dexUrl: string | null;
  drawdown: number | null; // 0..1, how far below avg buy price
  currentValueUsd: number;
  pnlUsd: number;
  dead: boolean;
  cause: Cause | null;
  lifeSupport: boolean;
  eulogy?: string;
}

export interface GraveyardStats {
  tokensBought: number;
  swaps: number;
  deadCount: number;
  aliveCount: number;
  survivalRate: number; // 0..1
  totalSpentUsd: number;
  lostOnDeadUsd: number;
  netPnlUsd: number;
  deadliestChain: { chain: Chain; deaths: number } | null;
  chainBreakdown: { chain: Chain; bought: number; dead: number }[];
  causeBreakdown: { cause: Cause; count: number }[];
  busiestMonth: { month: string; buys: number } | null;
  biggestLoss: { id: string; symbol: string; lossUsd: number } | null;
  bestSurvivor: { id: string; symbol: string; pnlUsd: number } | null;
}

export interface Graveyard {
  address: string;
  family: Family;
  chains: Chain[];
  generatedAt: string;
  stats: GraveyardStats;
  tombstones: TokenFate[]; // dead tokens, biggest loss first
  survivors: TokenFate[];
  persona: { title: string; description: string };
  verdict: string;
  epitaph: string;
  aiModel: string | null;
  aiNote?: string;
  truncated: boolean;
}
