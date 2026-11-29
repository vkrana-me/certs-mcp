import { ResourceNotFoundError, ResourceTemplate, type McpServer } from "@modelcontextprotocol/server";
import type { AppContext } from "./context.js";

export function registerResources(server: McpServer, { certs }: AppContext) {
  server.registerResource(
    "certification",
    new ResourceTemplate("cert://{certId}", {
      list: async () => ({
        resources: certs.list().map((c) => ({ uri: `cert://${c.id}`, name: c.name, mimeType: "application/json" })),
      }),
      complete: { certId: (v) => certs.list().map((c) => c.id).filter((id) => id.startsWith(v)) },
    }),
    { title: "Certification overview", description: "Exam info and domains", mimeType: "application/json" },
    async (uri, { certId }) => {
      const c = certs.get(String(certId));
      if (!c) throw new ResourceNotFoundError(uri.href);
      const { questions: _q, topics, ...rest } = c;
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify({ ...rest, topics: topics.map((t) => ({ id: t.id, domain: t.domain, title: t.title })) }, null, 2),
          },
        ],
      };
    },
  );

  server.registerResource(
    "topic",
    new ResourceTemplate("cert://{certId}/topics/{topicId}", {
      list: async () => ({
        resources: certs.list().flatMap((c) =>
          c.topics.map((t) => ({ uri: `cert://${c.id}/topics/${t.id}`, name: `${c.code}: ${t.title}`, mimeType: "text/markdown" })),
        ),
      }),
    }),
    { title: "Study topic", description: "Markdown study notes", mimeType: "text/markdown" },
    async (uri, { certId, topicId }) => {
      const t = certs.get(String(certId))?.topics.find((x) => x.id === String(topicId));
      if (!t) throw new ResourceNotFoundError(uri.href);
      return { contents: [{ uri: uri.href, mimeType: "text/markdown", text: `# ${t.title}\n\n${t.content}` }] };
    },
  );
}
