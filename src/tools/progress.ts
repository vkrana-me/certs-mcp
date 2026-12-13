import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { appMeta, certInfo } from "../apps.js";
import { choiceRequired, json, view, type AppContext } from "../context.js";
import { domainStats, weakDomains } from "../practice/stats.js";

export function registerProgressTools(server: McpServer, { certs, choice }: AppContext) {
  server.registerTool(
    "get_progress",
    {
      title: "Get study progress",
      description: "Per-domain accuracy, coverage, topics read, recent sessions and weakest areas for a certification.",
      inputSchema: z.object({ certId: z.string() }),
      annotations: { readOnlyHint: true },
      _meta: appMeta,
    },
    async ({ certId }) => {
      const cert = certs.require(certId);
      const profile = choice.active();
      if (!profile) return choiceRequired();
      const p = profile.cert(cert.id);
      const stats = domainStats(cert, p);
      const seen = Object.keys(p.questions).length;
      return view("progress", {
        certId: cert.id,
        mode: profile.persisted ? "tracked" : "guest",
        userId: profile.userId,
        questionsSeen: seen,
        questionsTotal: cert.questions.length,
        topicsRead: Object.keys(p.topicsRead).length,
        topicsTotal: cert.topics.length,
        domains: stats,
        weakest: weakDomains(stats).slice(0, 3).map((d) => d.domainId),
        sessionsTotal: p.sessions.length,
        recentSessions: p.sessions.slice(-5).reverse(),
      }, { cert: certInfo(cert) });
    },
  );

  server.registerTool(
    "reset_progress",
    {
      title: "Reset progress",
      description:
        "Delete the current user's progress for one certification, or all if certId omitted. Confirm with the user first.",
      inputSchema: z.object({ certId: z.string().optional() }),
      annotations: { destructiveHint: true },
    },
    async ({ certId }) => {
      const id = certId ? certs.require(certId).id : undefined;
      const profile = choice.active();
      if (!profile) return choiceRequired();
      profile.reset(id);
      return json({ reset: id ?? "all", userId: profile.userId ?? "guest" });
    },
  );
}
