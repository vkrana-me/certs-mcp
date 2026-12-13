/** Convert JSON banks to Markdown: `npm run json-to-md -- data/certs/foo.json [...]` writes foo.md next to each. */
import { readFile, writeFile } from "node:fs/promises";
import { CertificationSchema } from "../schema.js";
import { certToMarkdown, parseCertMarkdown } from "../store/markdown.js";
import { isDeepStrictEqual } from "node:util";

const files = process.argv.slice(2);
if (!files.length) {
  console.error("usage: json-to-md <bank.json> [...]");
  process.exit(1);
}
let failed = false;
for (const path of files) {
  const cert = CertificationSchema.parse(JSON.parse(await readFile(path, "utf8")));
  const md = certToMarkdown(cert);
  const back = CertificationSchema.parse(parseCertMarkdown(md));
  if (!isDeepStrictEqual(back, cert)) {
    failed = true;
    console.error(`FAIL ${path}: Markdown does not round-trip; not written`);
    continue;
  }
  const out = path.replace(/\.json$/, ".md");
  await writeFile(out, md);
  console.log(`wrote ${out}`);
}
process.exit(failed ? 1 : 0);
