// Saves a trimmed copy of a live graveyard for the promo: node promo/snapshot.mjs <address>
const addr = process.argv[2];
const res = await fetch(`https://nullified-2026.netlify.app/api/graveyard?address=${addr}`);
const g = (await res.json()).graveyard;
const pick = (t) => ({ id: t.id, symbol: t.symbol, name: t.name, cause: t.cause, spentUsd: Math.round(t.spentUsd), pnlUsd: Math.round(t.pnlUsd), drawdown: t.drawdown, lifeSupport: t.lifeSupport, eulogy: t.eulogy ?? null });
const out = { aiModel: g.aiModel, stats: g.stats, persona: g.persona, verdict: g.verdict, epitaph: g.epitaph, tombstones: g.tombstones.map(pick), survivors: g.survivors.map(pick) };
(await import("node:fs")).writeFileSync(new URL("./wallet.json", import.meta.url), JSON.stringify(out));
console.log("saved", out.tombstones.length, "graves, ai:", out.aiModel);
