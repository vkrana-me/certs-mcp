import type { Certification } from "../schema.js";
import type { CertProgress } from "../store/progressStore.js";

export interface DomainStat {
  domainId: string;
  domainName: string;
  weight: number;
  totalQuestions: number;
  /** Distinct questions answered at least once. */
  seen: number;
  /** Seen questions whose latest answer was correct (correct + incorrect = seen). */
  correct: number;
  /** Seen questions whose latest answer was wrong. */
  incorrect: number;
  /** Total answers submitted, retries included. */
  attempts: number;
  /** correct / seen: share of seen questions currently answered right. */
  accuracyPct: number | null;
}

export function domainStats(cert: Certification, progress: CertProgress): DomainStat[] {
  return cert.domains.map((d) => {
    const qs = cert.questions.filter((q) => q.domain === d.id);
    let seen = 0;
    let correct = 0;
    let incorrect = 0;
    let attempts = 0;
    for (const q of qs) {
      const s = progress.questions[q.id];
      if (!s) continue;
      seen++;
      if (s.lastResult === "correct") correct++;
      else incorrect++;
      attempts += s.correct + s.incorrect;
    }
    return {
      domainId: d.id,
      domainName: d.name,
      weight: d.weight,
      totalQuestions: qs.length,
      seen,
      correct,
      incorrect,
      attempts,
      accuracyPct: seen ? Math.round((correct / seen) * 100) : null,
    };
  });
}

/** Domains sorted weakest first; unattempted domains count as weakest. Ties broken by exam weight. */
export function weakDomains(stats: DomainStat[]): DomainStat[] {
  return [...stats]
    .filter((s) => s.totalQuestions > 0)
    .sort((a, b) => (a.accuracyPct ?? -1) - (b.accuracyPct ?? -1) || b.weight - a.weight);
}
