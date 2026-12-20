import { build } from "esbuild";
import { readFileSync } from "node:fs";
const notices = readFileSync("../src/common/dom/fire_event.ts", "utf8").split(
  "declare global",
)[0];
await build({
  entryPoints: ["src/panel.ts"],
  outfile: "dist/home-dashboard.js",
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  legalComments: "eof",
  banner: { js: notices },
  loader: { ".svg": "text", ".html": "text", ".css": "text" },
});
