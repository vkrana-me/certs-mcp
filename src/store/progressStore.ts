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

interface ProfileData {
  createdAt: string;
  certs: Record<string, CertProgress>;
}

interface ProgressFileV1 {
  version: 1;
  certs: Record<string, CertProgress>;
}

interface ProgressFileV2 {
  version: 2;
  profiles: Record<string, ProfileData>;
}

/** Progress for one user (tracked) or an in-memory guest bucket that is never saved. */
export interface ProfileProgress {
  readonly userId: string | null;
  readonly persisted: boolean;
  cert(certId: string): CertProgress;
  certIds(): string[];
  recordAnswer(certId: string, questionId: string, correct: boolean): void;
  recordSession(rec: SessionRecord): void;
  markTopicRead(certId: string, topicId: string): void;
  reset(certId?: string): void;
}

/** Nickname: 3-40 chars, letters/digits/._- ; or an email address. Case-insensitive. */
export function normalizeUserId(raw: string): string {
  const id = raw.trim().toLowerCase();
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(id) && id.length <= 254;
  const isNickname = /^[a-z0-9][a-z0-9._-]{2,39}$/.test(id);
  if (!isEmail && !isNickname) {
    throw new Error(
      "Invalid id. Use a nickname (3-40 chars: letters, digits, '.', '_', '-') or an email address.",
    );
  }
  return id;
}

const emptyCert = (): CertProgress => ({ questions: {}, sessions: [], topicsRead: {} });

function makeView(userId: string | null, persisted: boolean, data: ProfileData, onChange: () => void): ProfileProgress {
  return {
    userId,
    persisted,
    cert: (certId) => (data.certs[certId] ??= emptyCert()),
    certIds: () => Object.keys(data.certs),
    recordAnswer(certId, questionId, correct) {
      const stat = (this.cert(certId).questions[questionId] ??= {
        correct: 0,
        incorrect: 0,
        lastAnsweredAt: "",
        lastResult: "incorrect",
      });
      if (correct) stat.correct++;
      else stat.incorrect++;
      stat.lastResult = correct ? "correct" : "incorrect";
      stat.lastAnsweredAt = new Date().toISOString();
      onChange();
    },
    recordSession(rec) {
      this.cert(rec.certId).sessions.push(rec);
      onChange();
    },
    markTopicRead(certId, topicId) {
      this.cert(certId).topicsRead[topicId] = new Date().toISOString();
      onChange();
    },
    reset(certId) {
      if (certId) delete data.certs[certId];
      else data.certs = {};
      onChange();
    },
  };
}

/**
 * JSON-file backed progress, keyed by user id (nickname or email).
 * Writes are serialized and atomic (write tmp + rename).
 */
export class ProgressStore {
  private data: ProgressFileV2 = { version: 2, profiles: {} };
  private writeChain: Promise<void> = Promise.resolve();
  private dirty = false;

  constructor(private readonly file: string | null) {}

  static async open(file: string | null): Promise<ProgressStore> {
    const store = new ProgressStore(file);
    if (file) {
      try {
        const parsed = JSON.parse(await readFile(file, "utf8")) as ProgressFileV1 | ProgressFileV2;
        if (parsed?.version === 2 && parsed.profiles) {
          store.data = parsed;
        } else if (parsed?.version === 1 && parsed.certs) {
          // pre-profile file: keep its history under the "default" profile
          store.data.profiles.default = { createdAt: new Date().toISOString(), certs: parsed.certs };
        }
      } catch {
        // first run or unreadable file: start fresh
      }
    }
    return store;
  }

  hasProfile(userId: string): boolean {
    return Object.hasOwn(this.data.profiles, normalizeUserId(userId));
  }

  /** Progress view for a tracked user; creates the profile on first use. */
  profile(rawUserId: string): ProfileProgress {
    const userId = normalizeUserId(rawUserId);
    const data = (this.data.profiles[userId] ??= { createdAt: new Date().toISOString(), certs: {} });
    return makeView(userId, true, data, () => {
      this.dirty = true;
      void this.flush();
    });
  }

  /** Fresh in-memory progress that is never written to disk. */
  static guest(): ProfileProgress {
    return makeView(null, false, { createdAt: new Date().toISOString(), certs: {} }, () => {});
  }

  /** Persist pending changes. No-op when nothing tracked has changed (guest-only use never touches disk). */
  flush(): Promise<void> {
    if (!this.file || !this.dirty) return this.writeChain;
    this.dirty = false;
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
