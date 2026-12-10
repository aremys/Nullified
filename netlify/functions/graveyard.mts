import type { Config } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { buildPositions, DataError, detectFamily, fetchSwaps } from "../../server/wallet.ts";
import { decideFates, summarize } from "../../server/fate.ts";
import { writeEulogies } from "../../server/eulogy.ts";
import type { Graveyard } from "../../server/types.ts";

const db = getDatabase();
const FRESH_MS = 12 * 60 * 60 * 1000;

const fail = (error: string, status = 400) => Response.json({ error }, { status });

export default async (req: Request) => {
  if (req.method === "GET") {
    const id = new URL(req.url).searchParams.get("address") ?? "";
    const w = detectFamily(id);
    if (!w) return fail("That doesn't look like a Solana or EVM wallet address.");
    const [row] = await db.sql<{ result: Graveyard }>`
      UPDATE graveyards SET views = views + 1 WHERE address = ${w.address} RETURNING result`;
    if (!row) return fail("No graveyard dug for this wallet yet.", 404);
    return Response.json({ graveyard: row.result, cached: true });
  }

  if (req.method !== "POST") return fail("Method not allowed", 405);

  let body: { address?: string; listed?: boolean; refresh?: boolean };
  try {
    body = await req.json();
  } catch {
    return fail("Send JSON like {\"address\": \"...\"}.");
  }
  const w = detectFamily(body.address ?? "");
  if (!w) return fail("That doesn't look like a Solana or EVM wallet address.");
  // Only an explicit choice changes listing; otherwise keep what's stored (new graves default to listed).
  const explicitListed = typeof body.listed === "boolean" ? body.listed : null;
  const listed = explicitListed ?? true;

  // Serve a recent dig straight from the database.
  const [cached] = await db.sql<{ result: Graveyard; updated_at: Date }>`
    SELECT result, updated_at FROM graveyards WHERE address = ${w.address}`;
  if (cached && !body.refresh && Date.now() - new Date(cached.updated_at).getTime() < FRESH_MS) {
    await db.sql`UPDATE graveyards SET views = views + 1, listed = COALESCE(${explicitListed}::boolean, listed)
      WHERE address = ${w.address}`;
    return Response.json({ graveyard: cached.result, cached: true });
  }

  const key = Netlify.env.get("MORALIS_API_KEY");
  if (!key) return fail("The graveyard isn't configured yet (missing wallet data key).", 500);

  try {
    const { byChain, truncated } = await fetchSwaps(w.family, w.address, key);
    const { positions, swapCount } = buildPositions(byChain);
    const fates = await decideFates(positions);
    const stats = summarize(fates, swapCount);
    const lossOf = (f: (typeof fates)[number]) => Math.max(0, -f.pnlUsd);
    const tombstones = fates.filter((f) => f.dead).sort((a, b) => lossOf(b) - lossOf(a) || b.spentUsd - a.spentUsd);
    const survivors = fates.filter((f) => !f.dead).sort((a, b) => b.pnlUsd - a.pnlUsd);

    const ai = await writeEulogies(stats, tombstones, survivors);
    for (const t of tombstones) t.eulogy = ai.eulogies[t.id];

    const graveyard: Graveyard = {
      address: w.address,
      family: w.family,
      chains: byChain.map((c) => c.chain),
      generatedAt: new Date().toISOString(),
      stats,
      tombstones,
      survivors,
      persona: ai.persona,
      verdict: ai.verdict,
      epitaph: ai.epitaph,
      aiModel: ai.model,
      truncated,
    };

    await db.sql`
      INSERT INTO graveyards (address, family, result, tokens_count, dead_count, survival_rate, lost_usd, persona, listed, updated_at)
      VALUES (${w.address}, ${w.family}, ${JSON.stringify(graveyard)}::jsonb, ${stats.tokensBought}, ${stats.deadCount},
              ${stats.survivalRate}, ${stats.lostOnDeadUsd}, ${ai.persona.title}, ${listed}, NOW())
      ON CONFLICT (address) DO UPDATE SET
        result = EXCLUDED.result, tokens_count = EXCLUDED.tokens_count, dead_count = EXCLUDED.dead_count,
        survival_rate = EXCLUDED.survival_rate, lost_usd = EXCLUDED.lost_usd, persona = EXCLUDED.persona,
        listed = COALESCE(${explicitListed}::boolean, graveyards.listed), views = graveyards.views + 1, updated_at = NOW()`;

    return Response.json({ graveyard, cached: false });
  } catch (err) {
    if (err instanceof DataError) return fail(err.message, err.status);
    console.error(err);
    return fail("Something went wrong while digging. Try again.", 500);
  }
};

export const config: Config = {
  path: "/api/graveyard",
  method: ["GET", "POST"],
  rateLimit: { windowLimit: 12, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
