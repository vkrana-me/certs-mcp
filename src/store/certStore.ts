import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { CertificationSchema, type Certification, type Question, type Topic } from "../schema.js";
import { parseCertMarkdown } from "./markdown.js";

/** Bank file extensions the loader reads. Markdown is the primary format; JSON stays supported. */
export const BANK_EXTENSIONS = [".md", ".json"];

export const isBankFile = (file: string) => BANK_EXTENSIONS.some((ext) => file.endsWith(ext)) && !/^readme\.md$/i.test(file);

/** Read and validate one bank file (.md or .json). */
export async function readCertFile(path: string) {
  const text = await readFile(path, "utf8");
  const raw = path.endsWith(".md") ? parseCertMarkdown(text) : JSON.parse(text);
  return CertificationSchema.safeParse(raw);
}

export class CertStore {
  private certs = new Map<string, Certification>();

  static async load(dirs: string[], log: (msg: string) => void = console.error): Promise<CertStore> {
    const store = new CertStore();
    for (const dir of dirs) {
      let files: string[];
      try {
        files = (await readdir(dir)).filter(isBankFile).sort();
      } catch {
        log(`[certs-mcp] data dir not found, skipping: ${dir}`);
        continue;
      }
      for (const file of files) {
        const path = join(dir, file);
        try {
          const parsed = await readCertFile(path);
          if (!parsed.success) {
            log(`[certs-mcp] invalid cert file ${path}: ${parsed.error.message}`);
            continue;
          }
          store.add(parsed.data);
        } catch (err) {
          log(`[certs-mcp] failed to read ${path}: ${(err as Error).message}`);
        }
      }
    }
    return store;
  }

  add(cert: Certification): void {
    this.certs.set(cert.id, cert);
  }

  list(): Certification[] {
    return [...this.certs.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  /** Look up by id ("gh-600") or exam code ("GH-600"), case-insensitive. */
  get(idOrCode: string): Certification | undefined {
    const key = idOrCode.trim().toLowerCase();
    return this.certs.get(key) ?? this.list().find((c) => c.code.toLowerCase() === key);
  }

  require(id: string): Certification {
    const cert = this.get(id);
    if (!cert) {
      const known = this.list().map((c) => `${c.id} (${c.code})`).join(", ") || "(none)";
      throw new Error(`Unknown certification "${id}". Known: ${known}`);
    }
    return cert;
  }

  topic(certId: string, topicId: string): Topic {
    const cert = this.require(certId);
    const topic = cert.topics.find((t) => t.id === topicId);
    if (!topic) throw new Error(`Unknown topic "${topicId}" in ${certId}`);
    return topic;
  }

  question(certId: string, questionId: string): Question {
    const cert = this.require(certId);
    const q = cert.questions.find((x) => x.id === questionId);
    if (!q) throw new Error(`Unknown question "${questionId}" in ${certId}`);
    return q;
  }

  search(query: string, certId?: string, limit = 20) {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const certs = certId ? [this.require(certId)] : this.list();
    const hits: { certId: string; kind: "topic" | "question"; id: string; title: string; score: number }[] = [];
    const score = (text: string) => {
      const lower = text.toLowerCase();
      return terms.reduce((s, t) => s + (lower.includes(t) ? 1 : 0), 0);
    };
    for (const cert of certs) {
      for (const t of cert.topics) {
        const s = score(`${t.title} ${t.title} ${t.content} ${t.keyPoints.join(" ")}`);
        if (s > 0) hits.push({ certId: cert.id, kind: "topic", id: t.id, title: t.title, score: s });
      }
      for (const q of cert.questions) {
        const s = score(`${q.question} ${q.explanation}`);
        if (s > 0) hits.push({ certId: cert.id, kind: "question", id: q.id, title: q.question.slice(0, 100), score: s });
      }
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, limit);
  }
}
