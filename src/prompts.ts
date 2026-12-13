import { completable, type McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { AppContext } from "./context.js";
import { domainStats, weakDomains } from "./practice/stats.js";

/** How the assistant presents answer feedback: the bank's explanation only, nothing added. */
export const FEEDBACK_RULE =
  "When giving feedback, show only: whether I was right, the correct option(s), and the explanation from the result, word for word. Add no extra explanation, tips or commentary of your own unless I ask for more.";

export function registerPrompts(server: McpServer, { certs, choice }: AppContext) {
  // certId argument with autocompletion of ids and exam codes (e.g. "gh-600" or "GH-600")
  const certIdArg = () =>
    completable(z.string().describe("Certification id or exam code, e.g. gh-600 or GH-600"), (value) => {
      const v = (value ?? "").toLowerCase();
      return certs
        .list()
        .flatMap((c) => [c.id, c.code])
        .filter((x) => x.toLowerCase().startsWith(v));
    });

  server.registerPrompt(
    "list",
    {
      title: "List certifications",
      description: "List the available certifications and let the user pick one and what to do with it.",
    },
    () => {
      const list = certs.list();
      const active = choice.active();
      const lines = list.map((c, i) => {
        const seen = active ? Object.keys(active.cert(c.id).questions).length : 0;
        const progress = active && seen ? ` – you've answered ${seen}/${c.questions.length} questions` : "";
        return `${i + 1}. ${c.name} (${c.code}) – ${c.vendor}, ${c.topics.length} topics, ${c.questions.length} practice questions${progress}`;
      });
      const text = list.length
        ? [
            "Show me this list of certifications exactly as numbered and ask which one I want to work on.",
            "I can answer with the number, the exam code, or the name.",
            "",
            ...lines,
            "",
            "After I pick one, ask what I'd like to do:",
            "1. Get a study plan (use the study_plan prompt flow: ask how many weeks until my exam)",
            "2. Practice questions with instant feedback (start_practice, mode=practice)",
            "3. Take a mock exam (start_practice, mode=exam)",
            "4. Read study topics (get_certification, then read_topic)",
            "5. See my progress (get_progress)",
            "",
            "Before practicing or showing progress, if I haven't chosen yet, ask whether to save my progress under a " +
              "nickname or email, or practice as a guest, and call set_progress_mode with my answer.",
            "Wait for my reply at each step; don't choose for me.",
          ].join("\n")
        : "There are no certifications loaded yet. Tell me to add a question bank Markdown file to data/certs/ (see README).";
      return { messages: [{ role: "user", content: { type: "text", text } }] };
    },
  );

  server.registerPrompt(
    "study_plan",
    {
      title: "Build a study plan",
      description: "Create a study plan for a certification based on exam weights and current progress.",
      argsSchema: z.object({
        certId: certIdArg(),
        weeks: z.string().optional().describe("Weeks until the exam"),
        hoursPerWeek: z.string().optional(),
      }),
    },
    ({ certId, weeks, hoursPerWeek }) => {
      const cert = certs.require(certId);
      const stats = domainStats(cert, choice.active()?.cert(cert.id) ?? { questions: {}, sessions: [], topicsRead: {} });
      const weak = weakDomains(stats).slice(0, 3).map((d) => d.domainName);
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: [
                `Create a study plan for ${cert.name} (${cert.code}, certId ${cert.id}).`,
                weeks ? `Exam is in ${weeks} weeks.` : "",
                hoursPerWeek ? `I can study ${hoursPerWeek} hours per week.` : "",
                `Domains and weights: ${cert.domains.map((d) => `${d.name} ${d.weightRange ?? `${d.weight}%`}`).join("; ")}.`,
                `Study topics available via read_topic (certId ${cert.id}): ${cert.topics.map((t) => `${t.id} [${t.domain}]`).join(", ")}.`,
                `My current per-domain stats: ${JSON.stringify(stats)}.`,
                weak.length ? `Weakest areas so far: ${weak.join(", ")}.` : "",
                "Use read_topic for study material and start_practice (focus=weak) for drills. Schedule a full exam-mode mock near the end.",
              ]
                .filter(Boolean)
                .join("\n"),
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    "quiz_me",
    {
      title: "Quiz me",
      description: "Run an interactive practice quiz.",
      argsSchema: z.object({ certId: certIdArg(), count: z.string().optional(), domain: z.string().optional() }),
    },
    ({ certId, count, domain }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              `Quiz me on ${certId}${domain ? ` (domain ${domain})` : ""} with ${count ?? "10"} questions. ` +
              "If you have not yet, ask me whether to save my progress (nickname or email) or practice as a guest, and call set_progress_mode. " +
              "Then call start_practice. If the result renders as an interactive quiz card, the card is the whole UI: " +
              "don't repeat its question, options or feedback in chat. Otherwise show one question at a time with lettered options. " +
              "Wait for my answer, then call submit_answer. Without a card, show its feedback, then the next question. " +
              "Never reveal the answer before I respond. " +
              FEEDBACK_RULE,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "explain_concept",
    {
      title: "Explain a concept",
      description: "Explain a concept in the context of a certification, grounded in the study notes.",
      argsSchema: z.object({ certId: certIdArg(), concept: z.string() }),
    },
    ({ certId, concept }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              `Explain "${concept}" as it applies to the ${certId} exam. First call search_content to find related ` +
              "topics and read them, then explain simply, give an example, and list common exam traps.",
          },
        },
      ],
    }),
  );
}
