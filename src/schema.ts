import { z } from "zod";

export const OptionSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
});

export const QuestionSchema = z.object({
  id: z.string().min(1),
  domain: z.string().min(1),
  type: z.enum(["single", "multi"]),
  difficulty: z.enum(["easy", "medium", "hard"]).default("medium"),
  question: z.string().min(1),
  options: z.array(OptionSchema).min(2),
  answer: z.array(z.string()).min(1),
  explanation: z.string().min(1),
  references: z.array(z.url()).default([]),
});

export const TopicSchema = z.object({
  id: z.string().min(1),
  domain: z.string().min(1),
  title: z.string().min(1),
  content: z.string().min(1),
  keyPoints: z.array(z.string()).default([]),
  references: z.array(z.url()).default([]),
});

export const DomainSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  weight: z.number().min(0).max(100),
  /** Official range as published, e.g. "15-20%". `weight` holds its midpoint. */
  weightRange: z.string().optional(),
});

export const CertificationSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/, "id must be kebab-case"),
    name: z.string().min(1),
    vendor: z.string().min(1),
    code: z.string().min(1),
    description: z.string().min(1),
    examInfo: z.object({
      durationMinutes: z.number().int().positive(),
      questionCount: z.number().int().positive().optional(),
      passingScore: z.string().min(1),
      format: z.string().min(1),
      officialUrl: z.url().optional(),
    }),
    domains: z.array(DomainSchema).min(1),
    topics: z.array(TopicSchema).default([]),
    questions: z.array(QuestionSchema).default([]),
  })
  .superRefine((cert, ctx) => {
    const domainIds = new Set(cert.domains.map((d) => d.id));
    const seen = new Set<string>();
    for (const [i, q] of cert.questions.entries()) {
      if (seen.has(q.id)) {
        ctx.addIssue({ code: "custom", path: ["questions", i, "id"], message: `duplicate question id ${q.id}` });
      }
      seen.add(q.id);
      if (!domainIds.has(q.domain)) {
        ctx.addIssue({ code: "custom", path: ["questions", i, "domain"], message: `unknown domain ${q.domain}` });
      }
      const optionIds = new Set(q.options.map((o) => o.id));
      for (const a of q.answer) {
        if (!optionIds.has(a)) {
          ctx.addIssue({ code: "custom", path: ["questions", i, "answer"], message: `answer ${a} not in options` });
        }
      }
      if (q.type === "single" && q.answer.length !== 1) {
        ctx.addIssue({ code: "custom", path: ["questions", i, "answer"], message: "single-choice needs exactly one answer" });
      }
    }
    for (const [i, t] of cert.topics.entries()) {
      if (!domainIds.has(t.domain)) {
        ctx.addIssue({ code: "custom", path: ["topics", i, "domain"], message: `unknown domain ${t.domain}` });
      }
    }
  });

export type Option = z.infer<typeof OptionSchema>;
export type Question = z.infer<typeof QuestionSchema>;
export type Topic = z.infer<typeof TopicSchema>;
export type Domain = z.infer<typeof DomainSchema>;
export type Certification = z.infer<typeof CertificationSchema>;
