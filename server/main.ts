// Production entry: serves the built web app (dist/) and the API on one port. Run `pnpm build && pnpm start`.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { handle } from "./http";
import { select } from "./sql";

const root = fileURLToPath(new URL("../dist/", import.meta.url));
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json",
};

createServer(async (req, res) => {
  const path = decodeURIComponent((req.url ?? "/").split("?")[0]);
  if (path.startsWith("/api/")) return handle(req, res, path.slice(5));
  const file = normalize(join(root, path === "/" ? "index.html" : path));
  if (!file.startsWith(root.endsWith(sep) ? root : root + sep)) { res.writeHead(403).end(); return; } // no ../ out of dist/
  const body = await readFile(file).catch(() => null);
  if (body) res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(body);
  else res.writeHead(200, { "content-type": TYPES[".html"] }).end(await readFile(join(root, "index.html"))); // single-page app fallback
}).listen(Number(process.env.PORT) || 8080, process.env.HOST || "0.0.0.0", () => console.log(`TurnSync on :${process.env.PORT || 8080}`));

// Connect and migrate now, so a wrong database setting shows up in the log instead of at the first sign-in.
select("SELECT 1").then(() => console.log("Database ready"), (e) => console.error(`Database not reachable: ${e.message}`));
