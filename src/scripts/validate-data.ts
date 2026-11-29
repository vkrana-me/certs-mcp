import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { loadConfig } from "../config.js";
import { CertificationSchema } from "../schema.js";

let failed = false;
for (const dir of loadConfig().dataDirs) {
  for (const f of (await readdir(dir).catch(() => [])).filter((x) => x.endsWith(".json"))) {
    const path = join(dir, f);
    const res = CertificationSchema.safeParse(JSON.parse(await readFile(path, "utf8")));
    if (res.success) {
      const weight = res.data.domains.reduce((s, d) => s + d.weight, 0);
      console.log(`ok   ${path} (${res.data.topics.length} topics, ${res.data.questions.length} questions, weights=${weight}%)`);
    } else {
      failed = true;
      console.error(`FAIL ${path}\n${res.error.message}`);
    }
  }
}
process.exit(failed ? 1 : 0);
