import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { FEEDBACK_RULE } from "../src/prompts.js";
import { createMcpHandler, InMemoryTransport } from "@modelcontextprotocol/server";
import { access, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { createContext, createServer } from "../src/server.js";

type TextResult = { content: { type: string; text: string }[]; isError?: boolean };
const parse = (r: unknown) => JSON.parse((r as TextResult).content[0]!.text);

type Era = "modern" | "legacy";

/** Client capabilities of a host that renders MCP Apps. */
const UI_HOST = { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } } };

async function setup(era: Era, existingHome?: string, capabilities?: Record<string, unknown>) {
  const home = existingHome ?? (await mkdtemp(join(tmpdir(), "certs-mcp-")));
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
    client = new Client({ name: "test", version: "0.0.0" }, { capabilities, versionNegotiation: { mode: { pin: "2026-07-28" } } });
    await client.connect(transport);
    close = async () => {
      await client.close();
      await handler.close();
    };
  } else {
    // 2025 era: classic initialize handshake over an in-memory pair (both ends from one package).
    const server = createServer(ctx);
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "test", version: "0.0.0" }, { capabilities });
    await server.connect(serverT);
    await client.connect(clientT);
    close = async () => {
      await client.close();
      await server.close();
    };
  }
  const call = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });
  return { client, call, ctx, config, close, home };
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
    await t.call("set_progress_mode", { trackProgress: true, userId: "tester" });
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

    await t.ctx.store.flush();
    const saved = JSON.parse(await readFile(t.config.progressFile, "utf8"));
    expect(saved.version).toBe(2);
    expect(saved.profiles.tester.certs["aws-clf-c02"].sessions).toHaveLength(1);

    const prog = parse(await t.call("get_progress", { certId: "aws-clf-c02" }));
    expect(prog.questionsSeen).toBe(3);
  });

  it("exam mode hides feedback until the end", async () => {
    await t.call("set_progress_mode", { trackProgress: false });
    const start = parse(await t.call("start_practice", { certId: "aws-clf-c02", count: 2, mode: "exam" }));
    const r1raw = (await t.call("submit_answer", { sessionId: start.sessionId, answer: "A" })) as { structuredContent: Record<string, unknown> };
    const r1 = parse(r1raw);
    expect(r1.feedback).toEqual({ recorded: true });
    // no running score either: it would reveal correctness
    expect(r1raw.structuredContent.score).toBeUndefined();
    const mid = parse(await t.call("get_current_question", { sessionId: start.sessionId }));
    expect(mid.position).toBe(2);
    const end = parse(await t.call("end_session", { sessionId: start.sessionId }));
    expect(end.finished).toBe(true);
    expect(end.answered).toBe(1);
  });

  it("asks for a progress choice before practicing", async () => {
    const r = parse(await t.call("start_practice", { certId: "aws-clf-c02" }));
    expect(r.status).toBe("progress_choice_required");
    expect(r.askUser.options).toHaveLength(2);
    const p = parse(await t.call("get_progress", { certId: "aws-clf-c02" }));
    expect(p.status).toBe("progress_choice_required");
    expect(parse(await t.call("get_progress_mode")).mode).toBe("undecided");
  });

  it("requires a valid nickname or email to track", async () => {
    const missing = (await t.call("set_progress_mode", { trackProgress: true })) as TextResult;
    expect(missing.isError).toBe(true);
    expect(missing.content[0]!.text).toMatch(/nickname or email/);
    const bad = (await t.call("set_progress_mode", { trackProgress: true, userId: "a b" })) as TextResult;
    expect(bad.isError).toBe(true);
    const ok = parse(await t.call("set_progress_mode", { trackProgress: true, userId: " Jane@Example.COM " }));
    expect(ok).toMatchObject({ mode: "tracked", userId: "jane@example.com", returning: false });
  });

  it("restores a returning user's progress in a new server", async () => {
    await t.call("set_progress_mode", { trackProgress: true, userId: "sam_99" });
    const start = parse(await t.call("start_practice", { certId: "aws-clf-c02", count: 1 }));
    await t.call("submit_answer", { sessionId: start.sessionId, answer: "A" });
    await t.ctx.store.flush();

    const again = await setup(era, t.home);
    try {
      const mode = parse(await again.call("set_progress_mode", { trackProgress: true, userId: "SAM_99" }));
      expect(mode.returning).toBe(true);
      const prog = parse(await again.call("get_progress", { certId: "aws-clf-c02" }));
      expect(prog.questionsSeen).toBe(1);
      expect(prog.userId).toBe("sam_99");
    } finally {
      await again.close();
    }
  });

  it("guest mode saves nothing to disk", async () => {
    const g = parse(await t.call("set_progress_mode", { trackProgress: false }));
    expect(g.mode).toBe("guest");
    const start = parse(await t.call("start_practice", { certId: "aws-clf-c02", count: 1 }));
    expect(start.savingProgressAs).toBe("guest");
    await t.call("submit_answer", { sessionId: start.sessionId, answer: "A" });
    await t.ctx.store.flush();
    await expect(access(t.config.progressFile)).rejects.toThrow();
    expect(parse(await t.call("get_progress", { certId: "aws-clf-c02" })).questionsSeen).toBe(1);
  });

  it("migrates a v1 progress file into the default profile", async () => {
    const home = await mkdtemp(join(tmpdir(), "certs-mcp-"));
    await writeFile(
      join(home, "progress.json"),
      JSON.stringify({ version: 1, certs: { "aws-clf-c02": { questions: { "clf-001": { correct: 1, incorrect: 0, lastAnsweredAt: "", lastResult: "correct" } }, sessions: [], topicsRead: {} } } }),
    );
    const m = await setup(era, home);
    try {
      expect(parse(await m.call("set_progress_mode", { trackProgress: true, userId: "default" })).returning).toBe(true);
      expect(parse(await m.call("get_progress", { certId: "aws-clf-c02" })).questionsSeen).toBe(1);
    } finally {
      await m.close();
    }
  });

  it("resolves certifications by exam code, any case", async () => {
    const c = parse(await t.call("get_certification", { certId: "GH-600" }));
    expect(c.id).toBe("gh-600");
    expect(c.domains).toHaveLength(6);
    await t.call("set_progress_mode", { trackProgress: false });
    const start = parse(await t.call("start_practice", { certId: "gh-600", count: 5, domains: ["tools"] }));
    expect(start.total).toBe(5);
    expect(start.question.domain).toBe("tools");
    const prog = parse(await t.call("get_progress", { certId: "Gh-600" }));
    expect(prog.certId).toBe("gh-600");
  });

  it("builds a study plan prompt from an exam code and completes cert ids", async () => {
    const p = await t.client.getPrompt({ name: "study_plan", arguments: { certId: "GH-600", weeks: "3" } });
    const text = (p.messages[0]!.content as { text: string }).text;
    expect(text).toContain("GitHub Certified: Agentic AI Developer");
    expect(text).toContain("20-25%");
    expect(text).toContain("Exam is in 3 weeks");
    const done = await t.client.complete({ ref: { type: "ref/prompt", name: "study_plan" }, argument: { name: "certId", value: "g" } });
    expect(done.completion.values).toContain("gh-600");
  });

  it("quiz_me prompt limits feedback to the bank's explanation", async () => {
    const p = await t.client.getPrompt({ name: "quiz_me", arguments: { certId: "gh-600" } });
    const text = (p.messages[0]!.content as { text: string }).text;
    expect(text).toContain(FEEDBACK_RULE);
    expect(text).not.toContain("explain the result");
  });

  it("list prompt lists certifications to choose from", async () => {
    const p = await t.client.getPrompt({ name: "list" });
    const text = (p.messages[0]!.content as { text: string }).text;
    expect(text).toMatch(/1\. AWS Certified Cloud Practitioner \(CLF-C02\)/);
    expect(text).toMatch(/2\. GitHub Certified: Agentic AI Developer \(GH-600\)/);
    expect(text).toContain("Take a mock exam");
    expect(text).not.toContain("you've answered");
  });

  it("links UI tools to the MCP App resource", async () => {
    const tools = (await t.client.listTools()).tools;
    const uiOf = (name: string) => (tools.find((x) => x.name === name)?._meta as { ui?: { resourceUri?: string } } | undefined)?.ui?.resourceUri;
    for (const name of ["list_certifications", "get_certification", "start_practice", "submit_answer", "get_current_question", "end_session", "get_progress"]) {
      expect(uiOf(name), name).toBe("ui://certs/app.html");
    }
    expect(uiOf("set_progress_mode")).toBeUndefined();

    const res = await t.client.readResource({ uri: "ui://certs/app.html" });
    const content = res.contents[0] as { mimeType: string; text: string };
    expect(content.mimeType).toBe("text/html;profile=mcp-app");
    expect(content.text).toMatch(/^<!doctype html>/i);
  });

  it("returns structured view data for the app", async () => {
    const sc = (r: unknown) => (r as { structuredContent: Record<string, any> }).structuredContent;

    const list = sc(await t.call("list_certifications"));
    expect(list.view).toBe("picker");
    expect(list.data.map((c: { id: string }) => c.id)).toContain("aws-clf-c02");
    // Domains ride along with the list so the picker never needs an app-initiated call.
    const gh = list.details.find((d: { id: string }) => d.id === "gh-600");
    expect(gh.domains.length).toBeGreaterThan(0);
    expect(gh.domains[0].topics.length).toBeGreaterThan(0);
    const detail = sc(await t.call("get_certification", { certId: "GH-600" }));
    expect(detail).toMatchObject({ view: "picker", selected: "gh-600" });
    expect(detail.certs.map((c: { id: string }) => c.id)).toEqual(list.data.map((c: { id: string }) => c.id));

    expect(sc(await t.call("start_practice", { certId: "aws-clf-c02" })).view).toBe("choice");

    await t.call("set_progress_mode", { trackProgress: false });
    const start = sc(await t.call("start_practice", { certId: "aws-clf-c02", count: 1, shuffleOptions: false }));
    expect(start).toMatchObject({ view: "quiz", cert: { code: "CLF-C02", passPct: 70 } });
    expect(start.cert.domains.security).toBe("Security and Compliance");

    const sessionId = start.data.sessionId as string;
    const answered = sc(await t.call("submit_answer", { sessionId, answer: "A" }));
    expect(answered).toMatchObject({ view: "quiz", sessionId, mode: "practice" });
    // Running score lets a card keep count across answers given in chat.
    expect(answered.score).toEqual({ answered: 1, correct: answered.data.feedback.correct ? 1 : 0 });
    expect(answered.data.summary.review[0].yourAnswerText).toHaveLength(1);
    expect(answered.data.summary.review[0].correctAnswerText.length).toBeGreaterThan(0);

    expect(sc(await t.call("get_current_question", { sessionId })).view).toBe("results");
    expect(sc(await t.call("end_session", { sessionId })).view).toBe("results");
    const prog = sc(await t.call("get_progress", { certId: "aws-clf-c02" }));
    expect(prog).toMatchObject({ view: "progress", data: { sessionsTotal: 1 } });
  });

  it("keeps quiz text short when the host renders the app card", async () => {
    const text = (r: unknown) => (r as TextResult).content[0]!.text;
    // Without UI support the model gets the full question JSON.
    await t.call("set_progress_mode", { trackProgress: false });
    const plain = text(await t.call("start_practice", { certId: "aws-clf-c02", count: 1 }));
    expect(JSON.parse(plain).question.options.length).toBeGreaterThan(1);

    const ui = await setup(era, undefined, UI_HOST);
    try {
      await ui.call("set_progress_mode", { trackProgress: false });
      const start = (await ui.call("start_practice", { certId: "aws-clf-c02", count: 2, shuffleOptions: false })) as TextResult & {
        structuredContent: Record<string, unknown>;
        _meta: Record<string, { view: string; data: { sessionId: string; question: { question: string; options: { text: string }[] } } }>;
      };
      // The card payload rides in _meta; nothing the model may see carries the question.
      const payload = start._meta["certs-mcp/view"]!;
      expect(payload.view).toBe("quiz");
      expect(start.structuredContent).toEqual({ view: "quiz", note: text(start) });
      expect(start.structuredContent.note).toContain(payload.data.sessionId);
      const q = payload.data.question;
      expect(text(start)).toContain("Do NOT repeat");
      expect(text(start)).not.toContain(q.question);
      for (const o of q.options) expect(text(start)).not.toContain(o.text);

      const answered = text(await ui.call("submit_answer", { sessionId: payload.data.sessionId, answer: "A" }));
      expect(answered).toMatch(/Answer A was (correct|incorrect)/);
      expect(answered).toContain("question 2 of 2");
    } finally {
      await ui.close();
    }
  });

  it("rejects unknown resources", async () => {
    await expect(t.client.readResource({ uri: "cert://aws-clf-c02/topics/nope" })).rejects.toThrow(/not found/i);
  });

  it("returns tool errors for bad input", async () => {
    const r = (await t.call("get_certification", { certId: "nope" })) as TextResult;
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toContain("Unknown certification");
    expect(r.content[0]!.text).toContain("gh-600 (GH-600)");
  });
});
