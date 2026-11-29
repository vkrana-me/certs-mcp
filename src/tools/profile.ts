import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { json, type AppContext } from "../context.js";

export function registerProfileTools(server: McpServer, { choice }: AppContext) {
  server.registerTool(
    "set_progress_mode",
    {
      title: "Choose whether to save progress",
      description:
        "Record the user's choice: track progress under a unique nickname or email (trackProgress=true, userId " +
        "required), or practice as a guest with nothing saved (trackProgress=false). Only call this with an answer " +
        "the user actually gave; never invent a userId.",
      inputSchema: z.object({
        trackProgress: z.boolean().describe("true = save progress, false = guest"),
        userId: z
          .string()
          .optional()
          .describe("Required when trackProgress=true: the user's nickname (3-40 chars) or email"),
      }),
    },
    async ({ trackProgress, userId }) => {
      if (!trackProgress) {
        choice.chooseGuest();
        return json({ mode: "guest", saved: false, message: "Guest mode: progress is kept only until the server stops." });
      }
      if (!userId?.trim()) {
        throw new Error("userId is required to track progress. Ask the user for a unique nickname or email address.");
      }
      const { progress, returning } = choice.chooseTracked(userId);
      return json({
        mode: "tracked",
        userId: progress.userId,
        saved: true,
        returning,
        message: returning
          ? `Welcome back, ${progress.userId}. Loaded your saved progress.`
          : `Created a new progress profile for ${progress.userId}.`,
        certificationsWithProgress: progress.certIds(),
      });
    },
  );

  server.registerTool(
    "get_progress_mode",
    {
      title: "Show progress mode",
      description: "Whether progress is being saved, and under which nickname/email.",
      annotations: { readOnlyHint: true },
    },
    async () => {
      const m = choice.current;
      return json(
        m.kind === "undecided"
          ? { mode: "undecided", next: "Ask the user whether to track progress, then call set_progress_mode." }
          : { mode: m.kind, userId: m.progress.userId, saved: m.progress.persisted },
      );
    },
  );
}
