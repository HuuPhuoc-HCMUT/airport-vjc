import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// `pnpm dev` serves the web app and the /api routes from one port; the API code is loaded through Vite so it reloads on edits.
const api = () => ({
  name: "turnsync-api",
  configureServer(server: import("vite").ViteDevServer) {
    server.middlewares.use("/api", async (req, res) => {
      try {
        const { handle } = await server.ssrLoadModule("/server/http.ts");
        await handle(req, res, (req.url ?? "").split("?")[0].slice(1)); // the /api prefix is already stripped here
      } catch (e) { res.writeHead(500).end(String(e)); }
    });
  },
});

export default defineConfig({
  plugins: [react(), api()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: process.env.TURNSYNC_HOST || false, // set TURNSYNC_HOST=0.0.0.0 to open the dev server to the LAN
  },
});
