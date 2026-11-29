import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { json, type AppContext } from "../context.js";
import { domainStats, weakDomains } from "../practice/stats.js";

export function registerProgressTools(server: McpServer, { certs, progress }: AppContext) {
  server.registerTool(
    "get_progress",
    {
      title: "Get study progress",
      description: "Per-domain accuracy, coverage, topics read, recent sessions and weakest areas for a certification.",
      inputSchema: z.object({ certId: z.string() }),
      annotations: { readOnlyHint: true },
    },
    async ({ certId }) => {
      const cert = certs.require(certId);
      const p = progress.cert(certId);
      const stats = domainStats(cert, p);
      const seen = Object.keys(p.questions).length;
      return json({
        certId,
        questionsSeen: seen,
        questionsTotal: cert.questions.length,
        topicsRead: Object.keys(p.topicsRead).length,
        topicsTotal: cert.topics.length,
        domains: stats,
        weakest: weakDomains(stats).slice(0, 3).map((d) => d.domainId),
        recentSessions: p.sessions.slice(-5).reverse(),
      });
    },
  );

  server.registerTool(
    "reset_progress",
    {
      title: "Reset progress",
      description: "Delete saved progress for one certification, or all if certId omitted. Confirm with the user first.",
      inputSchema: z.object({ certId: z.string().optional() }),
      annotations: { destructiveHint: true },
    },
    async ({ certId }) => {
      if (certId) certs.require(certId);
      progress.reset(certId);
      return json({ reset: certId ?? "all" });
    },
  );
}
