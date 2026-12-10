import { defineConfig } from "vite";
import netlify from "@netlify/vite-plugin";

// Edge functions aren't used; their local emulator is skipped to keep dev startup reliable.
export default defineConfig({ plugins: [netlify({ edgeFunctions: { enabled: false } })] });
