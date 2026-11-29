import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createMcpHandler, InMemoryTransport } from "@modelcontextprotocol/server";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { createContext, createServer } from "../src/server.js";

type TextResult = { content: { type: string; text: string }[]; isError?: boolean };
const parse = (r: unknown) => JSON.parse((r as TextResult).content[0]!.text);

type Era = "modern" | "legacy";

async function setup(era: Era) {
  const home = await mkdtemp(join(tmpdir(), "certs-mcp-"));
  const config = loadConfig({ CERTS_MCP_HOME: home });
  const ctx = await createContext(config);
  let client: Client;
  let close: () => Promise<void>;

  if (era === "modern") {
    // 2026-07-28 era: per-request server instances via the web-standard handler; URL is never dialed.
    const handler = createMcpHandler(() => createServer(ctx));
    const transport = new StreamableHTTPClientTransport(new URL("http://localhost/mcp"), {
      fetch: (url, init) => handler.fetch(new Request(url, init)),
    });
    client = new Client({ name: "test", version: "0.0.0" }, { versionNegotiation: { mode: { pin: "2026-07-28" } } });
    await client.connect(transport);
    close = async () => {
      await client.close();
      await handler.close();
    };
  } else {
    // 2025 era: classic initialize handshake over an in-memory pair (both ends from one package).
    const server = createServer(ctx);
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "test", version: "0.0.0" });
    await server.connect(serverT);
    await client.connect(clientT);
    close = async () => {
      await client.close();
      await server.close();
    };
  }
  const call = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });
  return { client, call, ctx, config, close };
}

describe.each<Era>(["modern", "legacy"])("certs-mcp (%s era)", (era) => {
  let t: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    t = await setup(era);
  });
  afterEach(async () => {
    await t.close();
  });

  it("lists tools, resources, prompts", async () => {
    const tools = (await t.client.listTools()).tools.map((x) => x.name);
    expect(tools).toEqual(
      expect.arrayContaining(["list_certifications", "start_practice", "submit_answer", "get_progress"]),
    );
    const resources = (await t.client.listResources()).resources.map((r) => r.uri);
    expect(resources).toContain("cert://aws-clf-c02");
    const prompts = (await t.client.listPrompts()).prompts.map((p) => p.name);
    expect(prompts).toContain("study_plan");
  });

  it("reads a topic resource", async () => {
    const res = await t.client.readResource({ uri: "cert://aws-clf-c02/topics/shared-responsibility" });
    expect((res.contents[0] as { text: string }).text).toContain("Shared Responsibility");
  });

  it("runs a practice session end to end and persists progress", async () => {
    const start = parse(await t.call("start_practice", { certId: "aws-clf-c02", count: 3 }));
    expect(start.total).toBe(3);
    expect(start.question.options[0].id).toBe("A");
    expect(JSON.stringify(start)).not.toContain("explanation");

    let res: any;
    for (let i = 0; i < 3; i++) {
      // answer correctly using the store to look up the answer
      const qid = (i === 0 ? start.question : res.next).questionId;
      const q = t.ctx.certs.question("aws-clf-c02", qid);
      const session = t.ctx.sessions.get(start.sessionId);
      const letters = q.answer.map((a) => String.fromCharCode(65 + session.optionOrder[qid]!.indexOf(a)));
      res = parse(await t.call("submit_answer", { sessionId: start.sessionId, answer: letters.join(",") }));
      expect(res.feedback.correct).toBe(true);
    }
    expect(res.next).toBeNull();
    expect(res.summary.scorePct).toBe(100);
    expect(res.summary.review).toHaveLength(3);

    await t.ctx.progress.flush();
    const saved = JSON.parse(await readFile(t.config.progressFile, "utf8"));
    expect(saved.certs["aws-clf-c02"].sessions).toHaveLength(1);

    const prog = parse(await t.call("get_progress", { certId: "aws-clf-c02" }));
    expect(prog.questionsSeen).toBe(3);
  });

  it("exam mode hides feedback until the end", async () => {
    const start = parse(await t.call("start_practice", { certId: "aws-clf-c02", count: 2, mode: "exam" }));
    const r1 = parse(await t.call("submit_answer", { sessionId: start.sessionId, answer: "A" }));
    expect(r1.feedback).toEqual({ recorded: true });
    const mid = parse(await t.call("get_current_question", { sessionId: start.sessionId }));
    expect(mid.position).toBe(2);
    const end = parse(await t.call("end_session", { sessionId: start.sessionId }));
    expect(end.finished).toBe(true);
    expect(end.answered).toBe(1);
  });

  it("rejects unknown resources", async () => {
    await expect(t.client.readResource({ uri: "cert://aws-clf-c02/topics/nope" })).rejects.toThrow(/not found/i);
  });

  it("returns tool errors for bad input", async () => {
    const r = (await t.call("get_certification", { certId: "nope" })) as TextResult;
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toContain("Unknown certification");
  });
});
