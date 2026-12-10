import type { Config } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { supportedFamilies } from "../../server/wallet.ts";

const db = getDatabase();

export default async () => {
  const [totals] = await db.sql<{ wallets: number; buried: number; lost: number }>`
    SELECT COUNT(*)::int AS wallets, COALESCE(SUM(dead_count), 0)::int AS buried,
           COALESCE(SUM(lost_usd), 0)::float AS lost
    FROM graveyards`;

  const biggest = await db.sql`
    SELECT address, family, dead_count, tokens_count, survival_rate::float AS survival_rate,
           lost_usd::float AS lost_usd, persona
    FROM graveyards WHERE listed AND dead_count > 0
    ORDER BY lost_usd DESC LIMIT 10`;

  const mostDeaths = await db.sql`
    SELECT address, family, dead_count, tokens_count, survival_rate::float AS survival_rate,
           lost_usd::float AS lost_usd, persona
    FROM graveyards WHERE listed AND dead_count > 0
    ORDER BY dead_count DESC, lost_usd DESC LIMIT 10`;

  // Which coins appear in the most graveyards across every wallet dug so far.
  const commonGraves = await db.sql`
    SELECT t->>'symbol' AS symbol, t->>'chain' AS chain, t->>'logo' AS logo, COUNT(*)::int AS graves
    FROM graveyards, jsonb_array_elements(result->'tombstones') AS t
    GROUP BY 1, 2, 3, t->>'id'
    ORDER BY graves DESC LIMIT 8`;

  return Response.json(
    {
      totals, biggest, mostDeaths, commonGraves,
      supported: supportedFamilies({ helius: Netlify.env.get("HELIUS_API_KEY"), moralis: Netlify.env.get("MORALIS_API_KEY") }),
    },
    { headers: { "cache-control": "public, max-age=30" } },
  );
};

export const config: Config = { path: "/api/leaderboard", method: "GET" };
