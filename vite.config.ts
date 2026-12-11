import { defineConfig, loadEnv, type Plugin } from "vite";
import netlify from "@netlify/vite-plugin";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Dev only: lets promo.html save the rendered promo video into promo/out/. */
function promoSaver(): Plugin {
  return {
    name: "promo-saver",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__promo/save", (req, res) => {
        if (req.method !== "POST") return void res.writeHead(405).end();
        const name = (new URL(req.url ?? "", "http://x").searchParams.get("name") ?? "promo.mp4").replace(/[^\w.-]/g, "");
        const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => chunks.push(c));
        req.on("end", () => {
          const dir = join(process.cwd(), "promo", "out");
          mkdirSync(dir, { recursive: true });
          writeFileSync(join(dir, name), Buffer.concat(chunks));
          res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true, name }));
        });
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  // Local dev only: make keys in .env visible to the emulated Netlify Functions.
  // In production the functions read the project's Netlify environment variables.
  for (const [k, v] of Object.entries(loadEnv(mode, process.cwd(), ""))) {
    if (v && !process.env[k]) process.env[k] = v;
  }
  // Edge functions aren't used; their local emulator is skipped to keep dev startup reliable.
  return { plugins: [netlify({ edgeFunctions: { enabled: false } }), promoSaver()] };
});
