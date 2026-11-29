import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { choiceRequired, json, type AppContext } from "../context.js";

export function registerPracticeTools(server: McpServer, { sessions, choice }: AppContext) {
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
    },
    async (args) => {
      const progress = choice.active();
      if (!progress) return choiceRequired();
      const s = sessions.start(args, progress);
      return json({ sessionId: s.id, mode: s.mode, savingProgressAs: progress.userId ?? "guest", total: s.questionIds.length, question: sessions.current(s.id) });
    },
  );

  server.registerTool(
    "submit_answer",
    {
      title: "Submit answer",
      description: "Submit the user's answer (option letters) for the current question. Returns feedback and next question.",
      inputSchema: z.object({
        sessionId: z.string(),
        answer: z
          .union([z.string(), z.array(z.string())])
          .describe('Option letter(s), e.g. "B" or ["A","C"] or "A,C"'),
      }),
    },
    async ({ sessionId, answer }) => {
      const given = (Array.isArray(answer) ? answer : answer.split(/[\s,]+/)).filter(Boolean);
      return json(sessions.answer(sessionId, given));
    },
  );

  server.registerTool(
    "get_current_question",
    {
      title: "Get current question",
      description: "Re-show the current unanswered question of a session.",
      inputSchema: z.object({ sessionId: z.string() }),
      annotations: { readOnlyHint: true },
    },
    async ({ sessionId }) => json(sessions.current(sessionId) ?? { done: true, summary: sessions.summary(sessionId) }),
  );

  server.registerTool(
    "end_session",
    {
      title: "End session",
      description: "Finish a session early (or after the last question) and return the score report with explanations.",
      inputSchema: z.object({ sessionId: z.string() }),
    },
    async ({ sessionId }) => json(sessions.finish(sessionId)),
  );
}
