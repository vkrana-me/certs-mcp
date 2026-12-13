import { randomUUID } from "node:crypto";
import type { Certification, Question } from "../schema.js";
import type { CertStore } from "../store/certStore.js";
import type { ProfileProgress } from "../store/progressStore.js";

export type Mode = "practice" | "exam";
export type Focus = "all" | "unseen" | "incorrect" | "weak";

export interface StartOptions {
  certId: string;
  count: number;
  mode: Mode;
  domains?: string[];
  difficulty?: Question["difficulty"][];
  focus: Focus;
  shuffleOptions: boolean;
}

interface Answered {
  questionId: string;
  given: string[];
  correct: boolean;
}

export interface Session {
  id: string;
  certId: string;
  mode: Mode;
  questionIds: string[];
  /** per-question option order (ids) when shuffled */
  optionOrder: Record<string, string[]>;
  cursor: number;
  answers: Answered[];
  startedAt: string;
  finishedAt?: string;
  /** progress bucket this session records into (tracked user or guest) */
  progress: ProfileProgress;
}

/** Question as shown to the user: never includes the answer. */
export interface PresentedQuestion {
  sessionId: string;
  position: number;
  total: number;
  questionId: string;
  domain: string;
  difficulty: string;
  type: Question["type"];
  instruction: string;
  question: string;
  options: { id: string; text: string }[];
}

function shuffle<T>(arr: T[], rand = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

export class SessionManager {
  private sessions = new Map<string, Session>();

  constructor(
    private readonly certs: CertStore,
    private readonly rand: () => number = Math.random,
  ) {}

  start(opts: StartOptions, progress: ProfileProgress): Session {
    const cert = this.certs.require(opts.certId);
    const pool = this.selectPool(cert, opts, progress);
    if (pool.length === 0) {
      throw new Error("No questions match the given filters. Try widening domains/difficulty or focus=all.");
    }
    const picked = pool.slice(0, opts.count);
    const session: Session = {
      id: randomUUID(),
      certId: cert.id,
      mode: opts.mode,
      questionIds: picked.map((q) => q.id),
      optionOrder: Object.fromEntries(
        picked.map((q) => [q.id, opts.shuffleOptions ? shuffle(q.options.map((o) => o.id), this.rand) : q.options.map((o) => o.id)]),
      ),
      cursor: 0,
      answers: [],
      startedAt: new Date().toISOString(),
      progress,
    };
    this.sessions.set(session.id, session);
    return session;
  }

  private selectPool(cert: Certification, opts: StartOptions, progress: ProfileProgress): Question[] {
    const prog = progress.cert(cert.id);
    let pool = cert.questions.filter(
      (q) =>
        (!opts.domains?.length || opts.domains.includes(q.domain)) &&
        (!opts.difficulty?.length || opts.difficulty.includes(q.difficulty)),
    );
    switch (opts.focus) {
      case "unseen":
        pool = pool.filter((q) => !prog.questions[q.id]);
        return shuffle(pool, this.rand);
      case "incorrect":
        pool = pool.filter((q) => prog.questions[q.id]?.lastResult === "incorrect");
        return shuffle(pool, this.rand);
      case "weak": {
        // weight each question by how badly it has gone; unseen gets a moderate weight
        const w = (q: Question) => {
          const s = prog.questions[q.id];
          if (!s) return 1;
          return (s.incorrect + 1) / (s.correct + s.incorrect + 2) + (s.lastResult === "incorrect" ? 0.5 : 0);
        };
        return shuffle(pool, this.rand).sort((a, b) => w(b) - w(a));
      }
      default:
        return shuffle(pool, this.rand);
    }
  }

  get(sessionId: string): Session {
    const s = this.sessions.get(sessionId);
    if (!s) throw new Error(`Unknown session "${sessionId}". Start one with start_practice.`);
    return s;
  }

  current(sessionId: string): PresentedQuestion | null {
    const s = this.get(sessionId);
    if (s.cursor >= s.questionIds.length) return null;
    return this.present(s, s.cursor);
  }

  private present(s: Session, index: number): PresentedQuestion {
    const q = this.certs.question(s.certId, s.questionIds[index]!);
    const order = s.optionOrder[q.id] ?? q.options.map((o) => o.id);
    // relabel options A, B, C... in display order so shuffling doesn't leak original ids
    const labels = order.map((_, i) => String.fromCharCode(65 + i));
    return {
      sessionId: s.id,
      position: index + 1,
      total: s.questionIds.length,
      questionId: q.id,
      domain: q.domain,
      difficulty: q.difficulty,
      type: q.type,
      instruction: q.type === "single" ? "Choose ONE answer." : `Choose ${q.answer.length} answers.`,
      question: q.question,
      options: order.map((oid, i) => ({ id: labels[i]!, text: q.options.find((o) => o.id === oid)!.text })),
    };
  }

  /** Map displayed labels (A, B...) back to original option ids. */
  private toOriginal(s: Session, q: Question, given: string[]): string[] {
    const order = s.optionOrder[q.id] ?? q.options.map((o) => o.id);
    return given.map((g) => {
      const idx = g.trim().toUpperCase().charCodeAt(0) - 65;
      const oid = order[idx];
      if (g.trim().length !== 1 || oid === undefined) {
        throw new Error(`Invalid option "${g}". Use letters A-${String.fromCharCode(64 + order.length)}.`);
      }
      return oid;
    });
  }

  private toLabel(s: Session, q: Question, ids: string[]): string[] {
    const order = s.optionOrder[q.id] ?? q.options.map((o) => o.id);
    return ids.map((id) => String.fromCharCode(65 + order.indexOf(id))).sort();
  }

  answer(sessionId: string, given: string[]) {
    const s = this.get(sessionId);
    if (s.finishedAt || s.cursor >= s.questionIds.length) throw new Error("Session already finished.");
    const q = this.certs.question(s.certId, s.questionIds[s.cursor]!);
    const original = [...new Set(this.toOriginal(s, q, given))];
    const correct = sameSet(original, q.answer);
    s.answers.push({ questionId: q.id, given: original, correct });
    s.cursor++;
    s.progress.recordAnswer(s.certId, q.id, correct);

    const finished = s.cursor >= s.questionIds.length;
    const feedback =
      s.mode === "practice"
        ? {
            correct,
            yourAnswer: this.toLabel(s, q, original),
            correctAnswer: this.toLabel(s, q, q.answer),
            explanation: q.explanation,
            references: q.references,
          }
        : { recorded: true };
    return {
      feedback,
      next: finished ? null : this.present(s, s.cursor),
      summary: finished ? this.finish(sessionId) : null,
    };
  }

  finish(sessionId: string) {
    const s = this.get(sessionId);
    if (!s.finishedAt) {
      s.finishedAt = new Date().toISOString();
      const correctCount = s.answers.filter((a) => a.correct).length;
      s.progress.recordSession({
        sessionId: s.id,
        certId: s.certId,
        mode: s.mode,
        startedAt: s.startedAt,
        finishedAt: s.finishedAt,
        total: s.answers.length,
        correct: correctCount,
        scorePct: s.answers.length ? Math.round((correctCount / s.answers.length) * 100) : 0,
      });
    }
    return this.summary(sessionId);
  }

  summary(sessionId: string) {
    const s = this.get(sessionId);
    const cert = this.certs.require(s.certId);
    const correct = s.answers.filter((a) => a.correct).length;
    const byDomain: Record<string, { correct: number; total: number }> = {};
    for (const a of s.answers) {
      const q = this.certs.question(s.certId, a.questionId);
      const d = (byDomain[q.domain] ??= { correct: 0, total: 0 });
      d.total++;
      if (a.correct) d.correct++;
    }
    return {
      sessionId: s.id,
      certId: s.certId,
      mode: s.mode,
      finished: Boolean(s.finishedAt),
      answered: s.answers.length,
      total: s.questionIds.length,
      correct,
      scorePct: s.answers.length ? Math.round((correct / s.answers.length) * 100) : 0,
      byDomain: Object.entries(byDomain).map(([id, v]) => ({
        domain: cert.domains.find((d) => d.id === id)?.name ?? id,
        ...v,
        pct: Math.round((v.correct / v.total) * 100),
      })),
      // full review only once finished (so exam mode doesn't leak answers mid-session)
      review: s.finishedAt
        ? s.answers.map((a) => {
            const q = this.certs.question(s.certId, a.questionId);
            return {
              questionId: q.id,
              question: q.question,
              correct: a.correct,
              yourAnswer: this.toLabel(s, q, a.given),
              correctAnswer: this.toLabel(s, q, q.answer),
              yourAnswerText: a.given.map((id) => q.options.find((o) => o.id === id)?.text ?? id),
              correctAnswerText: q.answer.map((id) => q.options.find((o) => o.id === id)?.text ?? id),
              explanation: q.explanation,
            };
          })
        : undefined,
    };
  }
}
