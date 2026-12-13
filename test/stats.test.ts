import { describe, expect, it } from "vitest";
import { domainStats } from "../src/practice/stats.js";
import type { Certification } from "../src/schema.js";
import type { CertProgress } from "../src/store/progressStore.js";

const cert = {
  domains: [{ id: "d1", name: "Domain 1", weight: 100 }],
  questions: [
    { id: "q1", domain: "d1" },
    { id: "q2", domain: "d1" },
    { id: "q3", domain: "d1" },
  ],
} as unknown as Certification;

describe("domainStats", () => {
  it("counts questions by latest result, so correct + incorrect = seen", () => {
    const progress = {
      questions: {
        // wrong first, then right on retry
        q1: { correct: 1, incorrect: 1, lastResult: "correct" },
        // right first, then wrong on retry
        q2: { correct: 1, incorrect: 1, lastResult: "incorrect" },
      },
    } as unknown as CertProgress;

    const d = domainStats(cert, progress)[0]!;
    expect(d.seen).toBe(2);
    expect(d.correct).toBe(1);
    expect(d.incorrect).toBe(1);
    expect(d.correct + d.incorrect).toBe(d.seen);
    expect(d.attempts).toBe(4);
    expect(d.accuracyPct).toBe(50);
    expect(d.totalQuestions).toBe(3);
  });

  it("reports null accuracy when nothing is seen", () => {
    const d = domainStats(cert, { questions: {} } as unknown as CertProgress)[0]!;
    expect(d).toMatchObject({ seen: 0, correct: 0, incorrect: 0, attempts: 0, accuracyPct: null });
  });
});
