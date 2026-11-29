import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export interface QuestionStat {
  correct: number;
  incorrect: number;
  lastAnsweredAt: string;
  lastResult: "correct" | "incorrect";
}

export interface SessionRecord {
  sessionId: string;
  certId: string;
  mode: "practice" | "exam";
  startedAt: string;
  finishedAt: string;
  total: number;
  correct: number;
  scorePct: number;
}

export interface CertProgress {
  questions: Record<string, QuestionStat>;
  sessions: SessionRecord[];
  topicsRead: Record<string, string>;
}

interface ProgressFile {
  version: 1;
  certs: Record<string, CertProgress>;
}

const empty = (): ProgressFile => ({ version: 1, certs: {} });

/** JSON-file backed progress store. Writes are serialized and atomic (write tmp + rename). */
export class ProgressStore {
  private data: ProgressFile = empty();
  private writeChain: Promise<void> = Promise.resolve();

  constructor(private readonly file: string | null) {}

  static async open(file: string | null): Promise<ProgressStore> {
    const store = new ProgressStore(file);
    if (file) {
      try {
        const parsed = JSON.parse(await readFile(file, "utf8")) as ProgressFile;
        if (parsed?.version === 1 && parsed.certs) store.data = parsed;
      } catch {
        // first run or unreadable file: start fresh
      }
    }
    return store;
  }

  cert(certId: string): CertProgress {
    return (this.data.certs[certId] ??= { questions: {}, sessions: [], topicsRead: {} });
  }

  recordAnswer(certId: string, questionId: string, correct: boolean): void {
    const p = this.cert(certId);
    const stat = (p.questions[questionId] ??= {
      correct: 0,
      incorrect: 0,
      lastAnsweredAt: "",
      lastResult: "incorrect",
    });
    if (correct) stat.correct++;
    else stat.incorrect++;
    stat.lastResult = correct ? "correct" : "incorrect";
    stat.lastAnsweredAt = new Date().toISOString();
    void this.flush();
  }

  recordSession(rec: SessionRecord): void {
    this.cert(rec.certId).sessions.push(rec);
    void this.flush();
  }

  markTopicRead(certId: string, topicId: string): void {
    this.cert(certId).topicsRead[topicId] = new Date().toISOString();
    void this.flush();
  }

  reset(certId?: string): void {
    if (certId) delete this.data.certs[certId];
    else this.data = empty();
    void this.flush();
  }

  flush(): Promise<void> {
    if (!this.file) return Promise.resolve();
    const file = this.file;
    const snapshot = JSON.stringify(this.data, null, 2);
    this.writeChain = this.writeChain
      .then(async () => {
        await mkdir(dirname(file), { recursive: true });
        const tmp = `${file}.${process.pid}.tmp`;
        await writeFile(tmp, snapshot, "utf8");
        await rename(tmp, file);
      })
      .catch((err) => console.error(`[certs-mcp] failed to save progress: ${(err as Error).message}`));
    return this.writeChain;
  }
}
