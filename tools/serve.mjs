// Minimaler statischer Server für lokale Tests (kein Deployment). Aufruf: node tools/serve.mjs [port]
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml" };
export function serve(port = 0, dir = root) {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname); if (p.endsWith("/")) p += "index.html"; const f = path.join(dir, p);
    if (!f.startsWith(dir) || /\/(tests|node_modules|tools|pipeline|\.git)\//.test(p) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); res.end("not found"); return; }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-cache" }); fs.createReadStream(f).pipe(res);
  });
  return new Promise((ok) => srv.listen(port, "127.0.0.1", () => ok({ srv, port: srv.address().port, url: "http://127.0.0.1:" + srv.address().port + "/" })));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const { url } = await serve(Number(process.argv[2] || 8080)); console.log("Lokaler Test-Server:", url); }
