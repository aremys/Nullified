import { defineConfig, loadEnv } from "vite";
import netlify from "@netlify/vite-plugin";

export default defineConfig(({ mode }) => {
  // Local dev only: make keys in .env visible to the emulated Netlify Functions.
  // In production the functions read the project's Netlify environment variables.
  for (const [k, v] of Object.entries(loadEnv(mode, process.cwd(), ""))) {
    if (v && !process.env[k]) process.env[k] = v;
  }
  // Edge functions aren't used; their local emulator is skipped to keep dev startup reliable.
  return { plugins: [netlify({ edgeFunctions: { enabled: false } })] };
});
