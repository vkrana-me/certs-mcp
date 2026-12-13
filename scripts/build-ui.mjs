// Bundles ui/app.ts and inlines it into ui/app.html -> dist/ui/app.html (one self-contained file,
// so the MCP Apps sandbox needs no CSP allowances).
import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const out = await build({
  entryPoints: ["ui/app.ts"],
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  write: false,
  legalComments: "none",
});
const js = out.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const template = await readFile("ui/app.html", "utf8");
if (!template.includes("/*__APP_JS__*/")) throw new Error("ui/app.html is missing the /*__APP_JS__*/ placeholder");
const html = template.replace("/*__APP_JS__*/", () => js);
await mkdir("dist/ui", { recursive: true });
await writeFile("dist/ui/app.html", html);
console.error(`[build-ui] dist/ui/app.html ${(html.length / 1024).toFixed(1)} KiB`);
