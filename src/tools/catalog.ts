import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { appMeta } from "../apps.js";
import { json, view, type AppContext } from "../context.js";
import type { Certification } from "../schema.js";

export function registerCatalogTools(server: McpServer, { certs, choice }: AppContext) {
  const summaries = () =>
    certs.list().map((c) => ({
      id: c.id,
      name: c.name,
      vendor: c.vendor,
      code: c.code,
      topics: c.topics.length,
      questions: c.questions.length,
    }));

  const detail = (c: Certification) => {
    const read = choice.active()?.cert(c.id).topicsRead ?? {};
    return {
      id: c.id,
      name: c.name,
      vendor: c.vendor,
      code: c.code,
      description: c.description,
      examInfo: c.examInfo,
      domains: c.domains.map((d) => ({
        ...d,
        topics: c.topics.filter((t) => t.domain === d.id).map((t) => ({ id: t.id, title: t.title, read: Boolean(read[t.id]) })),
        questions: c.questions.filter((q) => q.domain === d.id).length,
      })),
    };
  };

  // The app can't always call get_progress_mode itself, so picker results carry the current choice.
  const progressMode = () => {
    const m = choice.current;
    return m.kind === "undecided" ? { mode: "undecided" } : { mode: m.kind, userId: m.progress.userId };
  };

  server.registerTool(
    "list_certifications",
    {
      title: "List certifications",
      description: "List all certifications available for study and practice.",
      annotations: { readOnlyHint: true },
      _meta: appMeta,
    },
    // `details` lets the app show domains and topics without a second tool call,
    // which some hosts won't relay from inside the app.
    async () => view("picker", summaries(), { details: certs.list().map(detail), progressMode: progressMode() }),
  );

  server.registerTool(
    "get_certification",
    {
      title: "Get certification overview",
      description: "Exam format, domains with weights, and topic list for one certification.",
      inputSchema: z.object({ certId: z.string().describe("Certification id from list_certifications") }),
      annotations: { readOnlyHint: true },
      _meta: appMeta,
    },
    async ({ certId }) => {
      const c = certs.require(certId);
      return view("picker", detail(c), { selected: c.id, certs: summaries(), progressMode: progressMode() });
    },
  );

  server.registerTool(
    "read_topic",
    {
      title: "Read study topic",
      description: "Return the study notes for a topic and mark it as read.",
      inputSchema: z.object({
        certId: z.string(),
        topicId: z.string().describe("Topic id from get_certification"),
      }),
    },
    async ({ certId, topicId }) => {
      const id = certs.require(certId).id;
      const t = certs.topic(id, topicId);
      choice.active()?.markTopicRead(id, topicId);
      const body = [
        `# ${t.title}`,
        "",
        t.content,
        t.keyPoints.length ? `\n## Key points\n${t.keyPoints.map((k) => `- ${k}`).join("\n")}` : "",
        t.references.length ? `\n## References\n${t.references.map((r) => `- ${r}`).join("\n")}` : "",
      ].join("\n");
      return { content: [{ type: "text", text: body }] };
    },
  );

  server.registerTool(
    "search_content",
    {
      title: "Search study content",
      description: "Keyword search across topics and question explanations.",
      inputSchema: z.object({
        query: z.string().min(1),
        certId: z.string().optional().describe("Limit to one certification"),
        limit: z.number().int().min(1).max(50).default(10),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ query, certId, limit }) => json(certs.search(query, certId, limit)),
  );
}
