import type { Certification } from "../schema.js";
import type { CertProgress } from "../store/progressStore.js";

export interface DomainStat {
  domainId: string;
  domainName: string;
  weight: number;
  totalQuestions: number;
  seen: number;
  correct: number;
  incorrect: number;
  accuracyPct: number | null;
}

export function domainStats(cert: Certification, progress: CertProgress): DomainStat[] {
  return cert.domains.map((d) => {
    const qs = cert.questions.filter((q) => q.domain === d.id);
    let seen = 0;
    let correct = 0;
    let incorrect = 0;
    for (const q of qs) {
      const s = progress.questions[q.id];
      if (!s) continue;
      seen++;
      correct += s.correct;
      incorrect += s.incorrect;
    }
    const attempts = correct + incorrect;
    return {
      domainId: d.id,
      domainName: d.name,
      weight: d.weight,
      totalQuestions: qs.length,
      seen,
      correct,
      incorrect,
      accuracyPct: attempts ? Math.round((correct / attempts) * 100) : null,
    };
  });
}

/** Domains sorted weakest first; unattempted domains count as weakest. Ties broken by exam weight. */
export function weakDomains(stats: DomainStat[]): DomainStat[] {
  return [...stats]
    .filter((s) => s.totalQuestions > 0)
    .sort((a, b) => (a.accuracyPct ?? -1) - (b.accuracyPct ?? -1) || b.weight - a.weight);
}
