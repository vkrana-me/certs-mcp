import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { appMeta, certInfo, hostRendersApp } from "../apps.js";
import { choiceRequired, view, type AppContext } from "../context.js";

export function registerPracticeTools(server: McpServer, { certs, sessions, choice }: AppContext) {
  const infoFor = (sessionId: string) => ({ cert: certInfo(certs.require(sessions.get(sessionId).certId)) });
  /** Model-facing text when the host renders the quiz card; undefined = send the full JSON. */
  const cardNote = (lines: string[]) => (hostRendersApp(server) ? [...lines, QUIET].join("\n") : undefined);

  server.registerTool(
    "start_practice",
    {
      title: "Start practice session",
      description:
        "Start a quiz. mode=practice gives feedback after each answer; mode=exam reveals results only at the end. " +
        "Requires a progress choice first (see set_progress_mode). Returns the first question. Present it to the user and wait for their choice; do not reveal or guess the answer.",
      inputSchema: z.object({
        certId: z.string(),
        count: z.number().int().min(1).max(200).default(10),
        mode: z.enum(["practice", "exam"]).default("practice"),
        domains: z.array(z.string()).optional().describe("Restrict to these domain ids"),
        difficulty: z.array(z.enum(["easy", "medium", "hard"])).optional(),
        focus: z
          .enum(["all", "unseen", "incorrect", "weak"])
          .default("all")
          .describe("all=random, unseen=never answered, incorrect=last answer wrong, weak=prioritize poor history"),
        shuffleOptions: z.boolean().default(true),
      }),
      _meta: appMeta,
    },
    async (args) => {
      const progress = choice.active();
      if (!progress) return choiceRequired();
      const s = sessions.start(args, progress);
      const question = sessions.current(s.id);
      return view(
        "quiz",
        { sessionId: s.id, mode: s.mode, savingProgressAs: progress.userId ?? "guest", total: s.questionIds.length, question },
        infoFor(s.id),
        cardNote([
          `Quiz started: ${s.mode} mode, ${s.questionIds.length} questions, sessionId ${s.id}, progress saved as ${progress.userId ?? "guest"}.`,
          `The quiz card is showing question ${question?.position ?? 1} of ${s.questionIds.length} to the user.`,
        ]),
      );
    },
  );

  server.registerTool(
    "submit_answer",
    {
      title: "Submit answer",
      description: "Submit the user's answer (option letters) for the current question. Returns feedback and next question. " +
        "Present the feedback as-is: right/wrong, the correct option(s) and the explanation word for word, with no added explanation of your own.",
      inputSchema: z.object({
        sessionId: z.string(),
        answer: z
          .union([z.string(), z.array(z.string())])
          .describe('Option letter(s), e.g. "B" or ["A","C"] or "A,C"'),
      }),
      _meta: appMeta,
    },
    async ({ sessionId, answer }) => {
      const given = (Array.isArray(answer) ? answer : answer.split(/[\s,]+/)).filter(Boolean);
      const result = sessions.answer(sessionId, given);
      const s = sessions.get(sessionId);
      const done = s.answers.filter((a) => a.correct).length;
      const f = result.feedback as { correct?: boolean; correctAnswer?: string[]; explanation?: string };
      // Running score lets a card that didn't see earlier answers (e.g. ones given in chat) keep
      // count. Practice only: exam mode reveals nothing until the end.
      const score = s.mode === "practice" ? { answered: s.answers.length, correct: done } : undefined;
      return view(
        "quiz",
        result,
        { ...infoFor(sessionId), sessionId, mode: s.mode, ...(score && { score }) },
        cardNote([
          s.mode === "practice"
            ? `Answer ${given.join(", ")} was ${f.correct ? "correct" : `incorrect (correct: ${f.correctAnswer?.join(", ")})`}. ` +
              `Score ${done}/${s.answers.length}. For follow-up questions only: ${f.explanation ?? ""}`
            : `Answer recorded (${s.answers.length}/${s.questionIds.length}).`,
          result.next
            ? `The quiz card shows ${s.mode === "practice" ? "this result and " : ""}question ${result.next.position} of ${result.next.total}. sessionId ${sessionId}.`
            : "The quiz card shows the final results.",
        ]),
      );
    },
  );

  server.registerTool(
    "get_current_question",
    {
      title: "Get current question",
      description: "Re-show the current unanswered question of a session.",
      inputSchema: z.object({ sessionId: z.string() }),
      annotations: { readOnlyHint: true },
      _meta: appMeta,
    },
    async ({ sessionId }) => {
      const q = sessions.current(sessionId);
      return q
        ? view(
            "quiz",
            q,
            { ...infoFor(sessionId), sessionId, mode: sessions.get(sessionId).mode },
            cardNote([`The quiz card is showing question ${q.position} of ${q.total}. sessionId ${sessionId}.`]),
          )
        : view("results", { done: true, summary: sessions.summary(sessionId) }, infoFor(sessionId));
    },
  );

  server.registerTool(
    "end_session",
    {
      title: "End session",
      description: "Finish a session early (or after the last question) and return the score report with explanations.",
      inputSchema: z.object({ sessionId: z.string() }),
      _meta: appMeta,
    },
    async ({ sessionId }) => view("results", sessions.finish(sessionId), infoFor(sessionId)),
  );
}

/** Appended to every card note: the card is the whole UI, so the model stays quiet. */
const QUIET =
  "Do NOT repeat the question, options, result or explanation in chat: the card already shows them. " +
  "Reply with nothing, or one short line at most. Never reveal an unanswered question's answer. " +
  'If the user answers in chat (e.g. "My answer: B"), call submit_answer with this sessionId.';
