import Anthropic from "@anthropic-ai/sdk";
import type { GraveyardStats, TokenFate } from "./types.ts";
import { CAUSE_CODE, CHAIN_LABEL } from "./types.ts";

export const AI_MODEL = "claude-haiku-5-5";
const MAX_EULOGIES = 16;

export interface Eulogies {
  persona: { title: string; description: string };
  verdict: string;
  epitaph: string;
  eulogies: Record<string, string>;
  model: string | null;
  /** Why the AI wasn't used, when it wasn't. Never contains secrets. */
  note?: string;
}

declare const Netlify: { env: { get(name: string): string | undefined } } | undefined;

/** Gateway credentials are injected at runtime; read them from either place a function sees env. */
function gatewayEnv(name: string): string | undefined {
  try {
    const v = typeof Netlify !== "undefined" ? Netlify.env.get(name) : undefined;
    if (v) return v;
  } catch {
    /* not on Netlify */
  }
  return process.env[name] || undefined;
}

const usd = (n: number) =>
  "$" + (Math.abs(n) >= 1000 ? Math.round(n).toLocaleString("en-US") : n.toFixed(2));

const days = (a: string, b: string) =>
  Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 86_400_000));

const SYSTEM = `You are the undertaker of NULLIFIED, a graveyard for crypto coins that got nullified in 2026. You write short, sharp, funny eulogies and roasts for coins a wallet bought this year that later died.
Every death has an HTTP-style status code (404 Coin Not Found, 410 Gone, 500 Internal Bleeding, 503 Liquidity Unavailable, 504 Gateway Timeout). Web-developer jokes about deploys, rollbacks, timeouts and status codes land well here, but don't force one into every eulogy.

Rules:
- Funny, dry and specific. Use the numbers and coin names you are given. Roast the decisions, never the person's identity.
- Keep it PG-13. No slurs, no profanity stronger than "damn".
- Never give financial advice, never tell anyone to buy or sell anything, never predict prices.
- Never invent facts about a coin beyond its name, symbol and the numbers given. Puns on the name are welcome.
- Each eulogy is 1 or 2 sentences, at most 220 characters.
- Always answer by calling the bury_wallet tool.`;

const BURY_TOOL = {
  name: "bury_wallet",
  description: "Record the persona, verdict, epitaph and per-coin eulogies for this wallet's graveyard.",
  input_schema: {
    type: "object" as const,
    properties: {
      persona: {
        type: "object",
        properties: { title: { type: "string" }, description: { type: "string" } },
        required: ["title", "description"],
      },
      verdict: { type: "string" },
      epitaph: { type: "string" },
      eulogies: {
        type: "array",
        items: {
          type: "object",
          properties: { id: { type: "string" }, text: { type: "string" } },
          required: ["id", "text"],
        },
      },
    },
    required: ["persona", "verdict", "epitaph", "eulogies"],
  },
};

export async function writeEulogies(
  stats: GraveyardStats,
  tombstones: TokenFate[],
  survivors: TokenFate[],
): Promise<Eulogies> {
  const fallback = templateEulogies(stats, tombstones);
  const apiKey = gatewayEnv("ANTHROPIC_API_KEY") ?? gatewayEnv("NETLIFY_AI_GATEWAY_KEY");
  const baseURL = gatewayEnv("ANTHROPIC_BASE_URL") ?? gatewayEnv("NETLIFY_AI_GATEWAY_URL");
  if (!apiKey) {
    console.warn("eulogies: no AI Gateway credentials in this function");
    return { ...fallback, note: "no-gateway-credentials" };
  }

  const graves = tombstones.slice(0, MAX_EULOGIES).map((t) => ({
    id: t.id,
    name: t.name,
    symbol: t.symbol,
    chain: CHAIN_LABEL[t.chain],
    cause_of_death: t.cause ? `${CAUSE_CODE[t.cause].code} ${CAUSE_CODE[t.cause].label}` : null,
    bought_on: t.firstBuy.slice(0, 10),
    days_held: days(t.firstBuy, t.lastActivity),
    times_bought: t.buys,
    times_sold: t.sells,
    spent: usd(t.spentUsd),
    lost: usd(Math.max(0, -t.pnlUsd)),
    down_from_entry: t.drawdown != null ? `${Math.round(t.drawdown * 100)}%` : "unknown",
  }));

  const prompt = {
    wallet_year: {
      coins_bought: stats.tokensBought,
      coins_dead: stats.deadCount,
      survival_rate: `${Math.round(stats.survivalRate * 100)}%`,
      total_spent: usd(stats.totalSpentUsd),
      lost_on_dead_coins: usd(stats.lostOnDeadUsd),
      deadliest_chain: stats.deadliestChain ? CHAIN_LABEL[stats.deadliestChain.chain] : null,
      busiest_month: stats.busiestMonth?.month ?? null,
      causes_of_death: stats.causeBreakdown,
      best_survivor: stats.bestSurvivor?.symbol ?? null,
      survivors: survivors.slice(0, 5).map((s) => s.symbol),
    },
    graves,
  };

  const instructions = `Here is a wallet's 2026 trading year:
${JSON.stringify(prompt)}

Bury it with the bury_wallet tool: a persona (2-4 word archetype title, e.g. "The Serial Ape", plus one sentence on this trader's style), a two-sentence verdict on their year in dead coins citing at least one number, a one-line epitaph for the whole wallet under 90 characters, and one eulogy for every grave id given.`;

  try {
    const anthropic = new Anthropic({ apiKey, baseURL, timeout: 30_000, maxRetries: 1 });
    const msg = await anthropic.messages.create({
      model: AI_MODEL,
      max_tokens: 4000,
      system: SYSTEM,
      tools: [BURY_TOOL],
      tool_choice: { type: "tool", name: BURY_TOOL.name },
      messages: [{ role: "user", content: instructions }],
    });
    const call = msg.content.find((b) => b.type === "tool_use");
    if (!call || call.type !== "tool_use") throw new Error(`no tool call (stop: ${msg.stop_reason})`);
    const json = call.input as {
      persona?: { title?: string; description?: string };
      verdict?: string;
      epitaph?: string;
      eulogies?: { id?: string; text?: string }[];
    };
    const map: Record<string, string> = {};
    for (const e of Array.isArray(json.eulogies) ? json.eulogies : []) if (e?.id && e.text) map[e.id] = e.text;
    return {
      persona: {
        title: String(json.persona?.title || fallback.persona.title).slice(0, 60),
        description: String(json.persona?.description || fallback.persona.description).slice(0, 240),
      },
      verdict: String(json.verdict || fallback.verdict).slice(0, 400),
      epitaph: String(json.epitaph || fallback.epitaph).slice(0, 120),
      eulogies: { ...fallback.eulogies, ...sanitizeMap(map) },
      model: msg.model ?? AI_MODEL,
    };
  } catch (err) {
    console.error("eulogy generation failed", err);
    const e = err as { status?: number; name?: string };
    return { ...fallback, note: `ai-error ${e.status ?? ""} ${e.name ?? "Error"}`.trim() };
  }
}

function sanitizeMap(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (v && typeof v === "object") {
    for (const [k, s] of Object.entries(v)) if (typeof s === "string") out[k] = s.slice(0, 260);
  }
  return out;
}

const CAUSE_LINES: Record<string, string> = {
  Vanished: "404. Searched every exchange. Not even a redirect.",
  Rugged: "410 Gone. The liquidity left first; everyone else found out later.",
  Drained: "503. The pool ran dry and nobody came back to refill it.",
  "Bled out": "500 Internal Bleeding. No crash, just a long, slow walk to zero.",
  Abandoned: "504. Still technically up. Nobody has sent a request in weeks.",
};

function templateEulogies(stats: GraveyardStats, tombstones: TokenFate[]): Eulogies {
  const eulogies: Record<string, string> = {};
  for (const t of tombstones) eulogies[t.id] = CAUSE_LINES[t.cause ?? "Vanished"];
  const rate = Math.round(stats.survivalRate * 100);
  const title =
    stats.tokensBought === 0
      ? "The Spectator"
      : rate >= 70
        ? "The Careful Gardener"
        : rate >= 40
          ? "The Coin Flipper"
          : "The Undertaker's Best Customer";
  return {
    persona: { title, description: `Bought ${stats.tokensBought} coins in 2026 and buried ${stats.deadCount} of them.` },
    verdict: `${stats.deadCount} of ${stats.tokensBought} coins didn't make it through 2026. Survival rate: ${rate}%.`,
    epitaph: stats.deadCount ? "Here lies a wallet that never read the chart." : "No graves here. Suspiciously clean.",
    eulogies,
    model: null,
  };
}
