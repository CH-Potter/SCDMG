// Cross-browser determinism check (docs/pvp-feasibility.md §1.4): builds sim/browser/ into one
// self-contained page that replays the golden sim's games in a browser and compares them with
// sim/golden.json, then serves it so other browsers can run it.
//
//   npm run sim:browser                 build, serve on http://127.0.0.1:5199/ and print each result
//   npm run sim:browser -- --build-only just write sim/out/browser/determinism.html (open it anywhere,
//                                       e.g. on a phone, and press "Run the check")
//
// Open http://127.0.0.1:5199/?report=<label> (label: "firefox", "chrome"...) to run it at once and
// have the result written to sim/out/browser/<label>.json and printed here.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const src = join(root, "sim", "browser");
const out = join(root, "sim", "out", "browser");
const buildOnly = process.argv.includes("--build-only");
const port = Number(process.env.PORT ?? 5199);

const tmp = join(out, "build");
await build({
  configFile: false,
  root: src,
  base: "./",
  logLevel: "warn",
  // sim/play.ts reads its options from the environment and an optional file (Node only): in a
  // browser there are none, so it plays the plain games the golden sim plays.
  define: { "process.env": "{}" },
  resolve: { alias: [{ find: /^node:fs$/, replacement: join(src, "fs-stub.ts") }] },
  build: { outDir: tmp, emptyOutDir: true, minify: false, modulePreload: false, reportCompressedSize: false },
});

// Inline the script, so the page is one file that works from disk or any host.
let html = readFileSync(join(tmp, "index.html"), "utf8");
const assets = join(tmp, "assets");
for (const f of readdirSync(assets).filter((f) => f.endsWith(".js"))) {
  const js = readFileSync(join(assets, f), "utf8").replace(/<\/script/gi, "<\\/script");
  const tag = new RegExp(`<script[^>]*src="\\./assets/${f.replace(/[.]/g, "\\.")}"[^>]*></script>`);
  if (!tag.test(html)) throw new Error(`Couldn't find the script tag for ${f}`);
  html = html.replace(tag, () => `<script type="module">\n${js}\n</script>`);
}
mkdirSync(out, { recursive: true });
const page = join(out, "determinism.html");
writeFileSync(page, html);
console.log(`wrote ${page} (${Math.round(html.length / 1024)} KB)`);
if (buildOnly) process.exit(0);

createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
  if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/determinism.html")) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    return void res.end(html);
  }
  if (req.method === "POST" && url.pathname === "/result") {
    const label = (url.searchParams.get("label") ?? "browser").replace(/[^\w-]/g, "").slice(0, 40) || "browser";
    let body = "";
    req.on("data", (c) => {
      body += c;
      if (body.length > 1 << 20) req.destroy();
    });
    req.on("end", () => {
      try {
        const r = JSON.parse(body);
        writeFileSync(join(out, `${label}.json`), JSON.stringify(r, null, 2));
        console.log(`\n${label}: ${r.identical}/${r.total} games identical in ${(r.ms / 1000).toFixed(1)} s`);
        console.log(`  ${r.userAgent}`);
        for (const g of r.games.filter((g) => !g.ok)) console.log(`  ✘ ${g.key}\n      ${g.diffs.join("\n      ")}`);
      } catch (e) {
        console.warn(`${label}: unreadable result (${e})`);
      }
      res.writeHead(204);
      res.end();
    });
    return;
  }
  res.writeHead(404);
  res.end();
}).listen(port, "127.0.0.1", () => console.log(`serving on http://127.0.0.1:${port}/ (open ?report=<label> to run and report; Ctrl+C stops)`));
