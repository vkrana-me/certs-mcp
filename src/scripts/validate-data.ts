import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { loadConfig } from "../config.js";
import { isBankFile, readCertFile } from "../store/certStore.js";

let failed = false;
for (const dir of loadConfig().dataDirs) {
  for (const f of (await readdir(dir).catch(() => [])).filter(isBankFile).sort()) {
    const path = join(dir, f);
    try {
      const res = await readCertFile(path);
      if (res.success) {
        const weight = res.data.domains.reduce((s, d) => s + d.weight, 0);
        console.log(`ok   ${path} (${res.data.topics.length} topics, ${res.data.questions.length} questions, weights=${weight}%)`);
      } else {
        failed = true;
        console.error(`FAIL ${path}\n${res.error.message}`);
      }
    } catch (err) {
      failed = true;
      console.error(`FAIL ${path}\n${(err as Error).message}`);
    }
  }
}
process.exit(failed ? 1 : 0);
