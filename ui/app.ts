import { App, applyDocumentTheme, applyHostFonts, applyHostStyleVariables } from "@modelcontextprotocol/ext-apps";

// ---------- shapes sent by the server (see src/tools/*) ----------

interface CertInfo {
  id: string;
  code: string;
  name: string;
  passPct: number | null;
  domains: Record<string, string>;
}
interface CertListItem { id: string; name: string; vendor: string; code: string; topics: number; questions: number }
interface CertDetail {
  id: string; name: string; vendor: string; code: string;
  examInfo: { durationMinutes?: number; questionCount?: number; passingScore: string };
  domains: { id: string; name: string; weight: number; questions: number; topics: { id: string; title: string; read: boolean }[] }[];
}
interface Question {
  sessionId: string; position: number; total: number; questionId: string; domain: string;
  difficulty: string; type: "single" | "multi"; instruction: string; question: string;
  options: { id: string; text: string }[];
}
interface Feedback { correct?: boolean; yourAnswer?: string[]; correctAnswer?: string[]; explanation?: string; recorded?: boolean }
interface Summary {
  sessionId: string; certId: string; mode: "practice" | "exam"; finished: boolean;
  answered: number; total: number; correct: number; scorePct: number;
  byDomain: { domain: string; correct: number; total: number; pct: number }[];
  review?: { questionId: string; question: string; correct: boolean; yourAnswerText: string[]; correctAnswerText: string[]; explanation: string }[];
}
interface DomainStat { domainId: string; domainName: string; weight: number; totalQuestions: number; seen: number; correct: number; incorrect: number; attempts: number; accuracyPct: number | null }
interface ProgressData {
  certId: string; mode: "tracked" | "guest"; userId?: string;
  questionsSeen: number; questionsTotal: number; topicsRead: number; topicsTotal: number;
  domains: DomainStat[]; weakest: string[]; sessionsTotal: number;
  recentSessions: { sessionId: string; mode: string; finishedAt: string; total: number; correct: number; scorePct: number }[];
}
interface ToolResult {
  content?: { type: string; text?: string }[];
  structuredContent?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
  isError?: boolean;
}

/** Must match VIEW_META_KEY in src/apps.ts: where card-only results carry the view payload. */
const VIEW_META_KEY = "certs-mcp/view";

// ---------- state ----------

type View = "loading" | "picker" | "quiz" | "results" | "progress";

interface QuizState {
  sessionId: string;
  mode: "practice" | "exam";
  cert: CertInfo;
  question: Question | null;
  picked: string[];
  feedback: Feedback | null;
  /** feedback for an answer submitted outside this view (shown above the next question) */
  priorFeedback: Feedback | null;
  next: Question | null;
  summary: Summary | null;
  answered: number;
  correct: number;
  /** submit in flight: "analysing" while the check runs here, "sent" once it went to the model via chat */
  pending: "" | "analysing" | "sent";
}

const state = {
  view: "loading" as View,
  busy: false,
  error: "",
  // picker
  certs: [] as CertListItem[],
  selected: "",
  details: {} as Record<string, CertDetail>,
  /** cert ids whose detail the app tried and failed to fetch */
  detailFailed: {} as Record<string, boolean>,
  track: true,
  nickname: "",
  exam: false,
  choiceNeeded: false,
  modeLoaded: false,
  /** progress choice the server already holds, so Start can skip set_progress_mode */
  serverMode: null as { mode: string; userId?: string } | null,
  notes: null as { title: string; text: string } | null,
  // other views
  quiz: null as QuizState | null,
  results: null as { summary: Summary; cert: CertInfo } | null,
  progress: null as { data: ProgressData; cert: CertInfo } | null,
  confirmReset: false,
};

const app = new App({ name: "certs-mcp-app", version: "0.1.0" });
const root = document.getElementById("root")!;

// ---------- helpers ----------

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const textOf = (r: ToolResult) => (r.content ?? []).map((c) => c.text ?? "").join("\n");

const ICON = {
  arrow: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>`,
  book: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5V5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M19 19v2H6"/></svg>`,
  check: (label: string) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="${label}"><path d="M20 6 9 17l-5-5"/></svg>`,
  cross: (label: string) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="${label}"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`,
  target: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></svg>`,
};

/** Colour class for an accuracy value, relative to the pass line. */
const tone = (pct: number | null, pass: number | null) => {
  if (pct == null) return "";
  const line = pass ?? 70;
  if (pct >= Math.max(line + 15, 90)) return "fill-ok";
  if (pct < line - 5) return "fill-bad";
  return "";
};

const barCell = (pct: number | null, pass: number | null) =>
  `<div class="barcell"><div class="bar thick"><span class="${tone(pct, pass)}" style="width:${pct ?? 0}%"></span></div><span class="v num">${pct == null ? "—" : pct + "%"}</span></div>`;

/** Set when the last app-initiated tool call failed, whether the host refused it or the tool errored. */
let hostRefused = false;

/** Hosts that don't advertise serverTools can't relay calls from the app. */
const canCallTools = () => Boolean(app.getHostCapabilities()?.serverTools);

const CALL_TIMEOUT_MS = 30_000;

async function call(name: string, args: Record<string, unknown> = {}): Promise<ToolResult | null> {
  hostRefused = false;
  if (!canCallTools()) {
    hostRefused = true;
    return null;
  }
  state.busy = true;
  state.error = "";
  render();
  try {
    const r = (await app.callServerTool({ name, arguments: args }, { timeout: CALL_TIMEOUT_MS })) as ToolResult;
    if (r.isError) {
      // Some hosts refuse app-initiated calls with an error result rather than a thrown
      // error, so any failure is handed to the model, which can retry or explain it.
      hostRefused = true;
      state.error = textOf(r) || `${name} failed.`;
      return null;
    }
    return r;
  } catch (e) {
    hostRefused = true;
    state.error = e instanceof Error ? e.message : String(e);
    return null;
  } finally {
    state.busy = false;
    render();
  }
}

/** What to ask the model when the host won't let the app call `name` itself. */
function chatRequest(name: string, args: Record<string, unknown>): string {
  const a = args as Record<string, string & string[]>;
  switch (name) {
    case "submit_answer":
      return `My answer: ${[a.answer].flat().join(", ")}`;
    case "set_progress_mode":
      return a.trackProgress ? `Track my progress as ${a.userId}.` : "Practice as guest.";
    case "start_practice":
      return `Start a ${a.mode ?? "practice"} quiz for ${a.certId}${a.focus && a.focus !== "all" ? ` focused on ${a.focus} questions` : ""}.`;
    case "end_session":
      return "End the quiz and show my results.";
    case "get_progress":
      return `Show my progress for ${a.certId}.`;
    case "list_certifications":
      return "Show the certifications I can practice.";
    default:
      return `Please run ${name} with ${JSON.stringify(args)}.`;
  }
}

/** Ask the model to make the call instead. Returns false if the host can't post messages either. */
async function viaChat(text: string): Promise<boolean> {
  try {
    const r = await app.sendMessage({ role: "user", content: [{ type: "text", text }] });
    if ((r as { isError?: boolean } | undefined)?.isError) return false;
    state.error = "";
    render();
    return true;
  } catch {
    return false;
  }
}

/**
 * Call a tool and route its result like one the host delivered. If the host won't
 * relay the call, hand it to the model through chat; its result renders in a new card.
 */
async function run(name: string, args: Record<string, unknown> = {}): Promise<"app" | "chat" | false> {
  const r = await call(name, args);
  if (r) {
    await handle(r, true);
    return "app";
  }
  if (hostRefused && (await viaChat(chatRequest(name, args)))) return "chat";
  if (hostRefused && !state.error) {
    state.error = "This host can't run actions from the app. Reply in chat instead.";
    render();
  }
  return false;
}

// ---------- routing tool results to views ----------

async function handle(result: ToolResult, fromApp = false) {
  if (result.isError) {
    state.error = textOf(result) || "The tool returned an error.";
    if (state.view === "loading") state.view = "picker";
    render();
    return;
  }
  const sc = (result._meta?.[VIEW_META_KEY] ?? result.structuredContent) as
    | { view?: string; data?: unknown; [k: string]: unknown }
    | undefined;
  if (!sc?.view) {
    render();
    return;
  }
  switch (sc.view) {
    case "picker":
      for (const d of (sc.details as CertDetail[] | undefined) ?? []) state.details[d.id] = d;
      if (Array.isArray(sc.certs) && !state.certs.length) state.certs = sc.certs as CertListItem[];
      if (sc.progressMode) applyMode(sc.progressMode as { mode: string; userId?: string });
      await onPicker(sc.data, sc.selected as string | undefined);
      break;
    case "choice":
      state.choiceNeeded = true;
      state.track = true;
      state.view = "picker";
      await ensureCerts();
      break;
    case "quiz":
      onQuiz(sc.data, sc, fromApp);
      break;
    case "results": {
      const d = sc.data as Summary | { done: true; summary: Summary };
      const summary = "summary" in d ? d.summary : d;
      showResults(summary, sc.cert as CertInfo);
      break;
    }
    case "progress":
      state.progress = { data: sc.data as ProgressData, cert: sc.cert as CertInfo };
      state.confirmReset = false;
      state.view = "progress";
      break;
  }
  render();
}

async function onPicker(data: unknown, selected?: string) {
  state.view = "picker";
  if (Array.isArray(data)) {
    state.certs = data as CertListItem[];
    if (!state.selected || !state.certs.some((c) => c.id === state.selected)) state.selected = state.certs[0]?.id ?? "";
  } else if (data && typeof data === "object") {
    const d = data as CertDetail;
    state.details[d.id] = d;
    state.selected = selected ?? d.id;
  }
  render();
  await ensureCerts();
  await ensureDetail(state.selected);
  await ensureMode();
}

async function ensureCerts() {
  if (state.certs.length) return;
  const r = await call("list_certifications");
  const sc = r?.structuredContent as { data?: CertListItem[] } | undefined;
  if (sc?.data) state.certs = sc.data;
  if (!state.selected) state.selected = state.certs[0]?.id ?? "";
  await ensureDetail(state.selected);
  await ensureMode();
  render();
}

async function ensureDetail(id: string) {
  if (!id || state.details[id]) return;
  delete state.detailFailed[id];
  const r = await call("get_certification", { certId: id });
  const sc = r?.structuredContent as { data?: CertDetail } | undefined;
  if (sc?.data) state.details[id] = sc.data;
  else state.detailFailed[id] = true;
  render();
}

function applyMode(m: { mode: string; userId?: string }) {
  state.modeLoaded = true;
  state.serverMode = m;
  if (m.mode === "guest") state.track = false;
  if (m.mode === "tracked") {
    state.track = true;
    if (!state.nickname.trim()) state.nickname = m.userId ?? "";
  }
}

async function ensureMode() {
  if (state.modeLoaded) return;
  state.modeLoaded = true;
  const r = await call("get_progress_mode");
  if (!r) return;
  try {
    applyMode(JSON.parse(textOf(r)) as { mode: string; userId?: string });
  } catch {
    /* keep defaults */
  }
  render();
}

function onQuiz(data: unknown, sc: Record<string, unknown>, fromApp: boolean) {
  const cert = sc.cert as CertInfo;
  const d = data as Record<string, unknown>;
  state.view = "quiz";

  // start_practice: { sessionId, mode, total, question }
  if ("question" in d && "sessionId" in d) {
    state.quiz = blankQuiz(d.sessionId as string, d.mode as QuizState["mode"], cert);
    state.quiz.question = d.question as Question;
    return;
  }
  // submit_answer: { feedback, next, summary }
  if ("feedback" in d) {
    const feedback = d.feedback as Feedback;
    const next = (d.next as Question | null) ?? null;
    const summary = (d.summary as Summary | null) ?? null;
    const score = sc.score as { answered: number; correct: number } | undefined;
    const q = state.quiz && state.quiz.sessionId === sc.sessionId && fromApp ? state.quiz : null;
    if (q) {
      q.answered++;
      if (feedback.correct) q.correct++;
      if (score) Object.assign(q, { answered: score.answered, correct: score.correct });
      if (q.mode === "exam") {
        // exam mode reveals nothing per question: move straight on
        if (summary) return showResults(summary, cert);
        q.question = next;
        q.picked = [];
        return;
      }
      q.feedback = feedback;
      q.next = next;
      q.summary = summary;
      return;
    }
    // answered through the model: show what came back, then the next question
    if (!next && summary) return showResults(summary, cert);
    const prev = state.quiz?.sessionId === sc.sessionId ? state.quiz : null;
    state.quiz = blankQuiz(sc.sessionId as string, sc.mode as QuizState["mode"], cert);
    state.quiz.priorFeedback = feedback;
    state.quiz.question = next;
    // keep the running score: the server's when it sent one, else this card's own count
    if (score) Object.assign(state.quiz, { answered: score.answered, correct: score.correct });
    else if (prev) Object.assign(state.quiz, { answered: prev.answered + 1, correct: prev.correct + (feedback.correct ? 1 : 0) });
    return;
  }
  // get_current_question: the question itself
  const qd = d as unknown as Question;
  state.quiz = blankQuiz(qd.sessionId, (sc.mode as QuizState["mode"]) ?? "practice", cert);
  state.quiz.question = qd;
}

function blankQuiz(sessionId: string, mode: QuizState["mode"], cert: CertInfo): QuizState {
  return { sessionId, mode, cert, question: null, picked: [], feedback: null, priorFeedback: null, next: null, summary: null, answered: 0, correct: 0, pending: "" };
}

function showResults(summary: Summary, cert: CertInfo) {
  state.results = { summary, cert };
  state.view = "results";
  render();
  const missed = summary.review?.filter((r) => !r.correct).length ?? summary.answered - summary.correct;
  // keep the model in the loop without posting a chat message
  app
    .updateModelContext({
      content: [
        {
          type: "text",
          text:
            `User finished a ${cert.code} ${summary.mode} session in the app: ${summary.correct}/${summary.answered} ` +
            `(${summary.scorePct}%), ${missed} missed. By domain: ` +
            summary.byDomain.map((b) => `${b.domain} ${b.correct}/${b.total}`).join("; ") + ".",
        },
      ],
    })
    .catch(() => {});
}

// ---------- actions ----------

const actions: Record<string, (el: HTMLElement) => void | Promise<void>> = {
  async "pick-cert"(el) {
    state.selected = el.dataset.id!;
    state.notes = null;
    render();
    await ensureDetail(state.selected);
  },
  async "ask-detail"() {
    const c = state.certs.find((x) => x.id === state.selected);
    if (!(await viaChat(`Show the domains and topics for ${c?.code ?? state.selected}.`))) {
      state.error = "This host can't run actions from the app. Ask in chat instead.";
      render();
    }
  },
  "set-track"() {
    state.track = true;
    render();
    (document.getElementById("nickname") as HTMLInputElement | null)?.focus();
  },
  "set-guest"() {
    state.track = false;
    render();
  },
  "set-practice"() {
    state.exam = false;
    render();
  },
  "set-exam"() {
    state.exam = true;
    render();
  },
  async topic(el) {
    const detail = state.details[state.selected];
    if (!detail) return;
    const title = el.dataset.title!;
    try {
      await app.sendMessage({ role: "user", content: [{ type: "text", text: `Teach me the ${detail.code} topic "${title}".` }] });
    } catch {
      // host can't post messages: show the notes inline instead
      const r = await call("read_topic", { certId: detail.id, topicId: el.dataset.id! });
      if (r) state.notes = { title, text: textOf(r) };
      render();
    }
  },
  "close-notes"() {
    state.notes = null;
    render();
  },
  async start() {
    const nick = state.nickname.trim();
    if (state.track && (nick.length < 3 || nick.length > 40)) {
      state.error = "Enter a nickname (3–40 characters) or email to save progress, or choose Guest.";
      render();
      return;
    }
    const modeArgs = state.track ? { trackProgress: true, userId: nick } : { trackProgress: false };
    const sm = state.serverMode;
    const same = state.track
      ? sm?.mode === "tracked" && sm.userId?.toLowerCase() === nick.toLowerCase()
      : sm?.mode === "guest";
    if (same) {
      state.choiceNeeded = false;
      await run("start_practice", { certId: state.selected, mode: state.exam ? "exam" : "practice", count: 10 });
      return;
    }
    const ok = await call("set_progress_mode", modeArgs);
    if (!ok) {
      // one chat message covers both steps when the host won't relay calls
      if (hostRefused) {
        const quiz = chatRequest("start_practice", { certId: state.selected, mode: state.exam ? "exam" : "practice" });
        if (!(await viaChat(`${chatRequest("set_progress_mode", modeArgs)} ${quiz}`)) && !state.error) {
          state.error = "This host can't run actions from the app. Reply in chat instead.";
          render();
        }
      }
      return;
    }
    state.choiceNeeded = false;
    state.serverMode = state.track ? { mode: "tracked", userId: nick } : { mode: "guest" };
    await run("start_practice", { certId: state.selected, mode: state.exam ? "exam" : "practice", count: 10 });
  },
  "pick-option"(el) {
    const q = state.quiz;
    if (!q?.question || q.feedback) return;
    const id = el.dataset.id!;
    if (q.question.type === "single") q.picked = [id];
    else q.picked = q.picked.includes(id) ? q.picked.filter((x) => x !== id) : [...q.picked, id];
    render();
  },
  async submit() {
    const q = state.quiz;
    if (!q || !q.picked.length || q.pending) return;
    q.pending = "analysing";
    render();
    const how = await run("submit_answer", { sessionId: q.sessionId, answer: q.picked });
    // "app": the result already replaced this question. "chat": the model checks it and its
    // result renders in a new card, so this one stays locked. Failure: let the user retry.
    q.pending = how === "chat" ? "sent" : "";
    render();
  },
  next() {
    const q = state.quiz;
    if (!q) return;
    if (q.summary && !q.next) return showResults(q.summary, q.cert);
    q.question = q.next;
    q.next = null;
    q.feedback = null;
    q.priorFeedback = null;
    q.picked = [];
    render();
  },
  async "end-session"() {
    if (state.quiz) await run("end_session", { sessionId: state.quiz.sessionId });
  },
  async "view-progress"() {
    const id = state.results?.cert.id ?? state.quiz?.cert.id ?? state.selected;
    await run("get_progress", { certId: id });
  },
  async retry(el) {
    const id = state.results?.cert.id ?? state.progress?.cert.id ?? state.selected;
    const mode = state.results?.summary.mode ?? (state.exam ? "exam" : "practice");
    await run("start_practice", { certId: id, mode, count: 10, focus: el.dataset.focus ?? "all" });
  },
  async "switch-cert"() {
    state.notes = null;
    await run("list_certifications");
  },
  async reset() {
    if (!state.progress) return;
    if (!state.confirmReset) {
      state.confirmReset = true;
      render();
      return;
    }
    const id = state.progress.cert.id;
    const ok = await call("reset_progress", { certId: id });
    state.confirmReset = false;
    if (ok) await run("get_progress", { certId: id });
  },
  "cancel-reset"() {
    state.confirmReset = false;
    render();
  },
};

root.addEventListener("click", (ev) => {
  const el = (ev.target as HTMLElement).closest<HTMLElement>("[data-action]");
  if (!el || state.busy || (el as HTMLButtonElement).disabled) return;
  void actions[el.dataset.action!]?.(el);
});
root.addEventListener("input", (ev) => {
  const el = ev.target as HTMLInputElement;
  if (el.id === "nickname") state.nickname = el.value;
});
root.addEventListener("keydown", (ev) => {
  if ((ev.target as HTMLElement).id === "nickname" && ev.key === "Enter") void actions.start!(ev.target as HTMLElement);
});

// ---------- views ----------

function render() {
  const active = document.activeElement as HTMLElement | null;
  const focusKey = active?.id || active?.dataset.focusKey || "";
  const html = {
    loading: () => `<div class="loading">Loading…</div>`,
    picker: renderPicker,
    quiz: renderQuiz,
    results: renderResults,
    progress: renderProgress,
  }[state.view]();
  const topError = state.error && state.view !== "picker";
  root.innerHTML = (topError ? `<div class="error" role="alert">${esc(state.error)}</div>` : "") + html;
  if (focusKey) {
    const el = document.getElementById(focusKey) ?? root.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(focusKey)}"]`);
    el?.focus();
  }
}

const dis = () => (state.busy ? " disabled" : "");

function renderPicker(): string {
  const detail = state.details[state.selected];
  const cards = state.certs
    .map((c) => {
      const d = state.details[c.id];
      const meta = `${d ? d.domains.length + " domains · " : ""}${c.topics} topics · ${c.questions} questions`;
      return `<button class="card" data-action="pick-cert" data-id="${esc(c.id)}" data-focus-key="cert-${esc(c.id)}" aria-pressed="${c.id === state.selected}">
        <span class="row" style="justify-content:space-between"><span class="code">${esc(c.code)}</span><span class="small muted">${esc(c.vendor)}</span></span>
        <span class="card-title">${esc(c.name)}</span>
        <span class="small muted">${esc(meta)}</span>
      </button>`;
    })
    .join("");

  const ex = detail?.examInfo;
  const facts = ex
    ? [ex.durationMinutes && `${ex.durationMinutes} min`, ex.questionCount && `${ex.questionCount} questions`, `pass ${ex.passingScore}`].filter(Boolean).join(" · ")
    : "";
  const maxW = detail ? Math.max(...detail.domains.map((d) => d.weight)) : 1;
  const domains = detail
    ? detail.domains
        .map(
          (d) => `<div class="domain">
          <div class="row"><div class="grow" style="font-weight:600">${esc(d.name)}</div>
            <div class="bar" style="width:96px"><span style="width:${Math.round((d.weight / maxW) * 100)}%"></span></div>
            <div class="small muted num" style="width:44px;text-align:right">${esc(d.weight)}%</div></div>
          ${d.topics.length ? `<div class="chips">${d.topics
            .map(
              (t) =>
                `<button class="chip${t.read ? " read" : ""}" data-action="topic" data-id="${esc(t.id)}" data-title="${esc(t.title)}" data-focus-key="topic-${esc(t.id)}"${dis()}>${ICON.book}${esc(t.title)}${t.read ? `<span class="muted"> · read</span>` : ""}</button>`,
            )
            .join("")}</div>` : ""}
        </div>`,
        )
        .join("")
    : state.detailFailed[state.selected]
      ? `<div class="domain row"><div class="grow muted">Couldn't load domains for this certification.</div><button class="btn btn-ghost" data-action="ask-detail" data-focus-key="ask-detail"${dis()}>Ask in chat</button></div>`
      : `<div class="domain muted">Loading domains…</div>`;

  const notes = state.notes
    ? `<div class="stack"><div class="row"><h2 class="grow">${esc(state.notes.title)}</h2><button class="btn btn-ghost" data-action="close-notes">Close</button></div><div class="notes">${esc(state.notes.text)}</div></div>`
    : "";

  return `
  <div class="head">
    <div class="stack" style="gap:4px"><div class="eyebrow">Certs · Study &amp; practice</div><h1>Pick a certification</h1></div>
    <div class="small muted">${state.certs.length} bank${state.certs.length === 1 ? "" : "s"} available</div>
  </div>
  <div class="cards">${cards}</div>
  ${notes}
  <div class="stack">
    <div class="row" style="justify-content:space-between;align-items:baseline"><h2>Domains &amp; topics</h2><div class="small muted">${esc(facts)}</div></div>
    <div class="box">${domains}</div>
  </div>
  <div class="footer">
    ${state.choiceNeeded ? `<div class="notice">Choose whether to save your progress before you practice.</div>` : ""}
    ${state.error ? `<div class="error" role="alert">${esc(state.error)}</div>` : ""}
    <div class="row wrap">
      <div class="label">Progress</div>
      <div class="seg" role="group" aria-label="Progress mode">
        <button data-action="set-track" data-focus-key="set-track" aria-pressed="${state.track}">Save under nickname</button>
        <button data-action="set-guest" data-focus-key="set-guest" aria-pressed="${!state.track}">Guest</button>
      </div>
      ${state.track ? `<label class="field"><span>Nickname or email</span><input id="nickname" autocomplete="nickname" value="${esc(state.nickname)}" placeholder="e.g. vij"></label>` : `<span class="small muted">Nothing is saved after this session.</span>`}
    </div>
    <div class="row wrap">
      <div class="label">Mode</div>
      <div class="seg" role="group" aria-label="Quiz mode">
        <button data-action="set-practice" data-focus-key="set-practice" aria-pressed="${!state.exam}">Practice</button>
        <button data-action="set-exam" data-focus-key="set-exam" aria-pressed="${state.exam}">Exam</button>
      </div>
      <div class="grow small muted">${state.exam ? "Results shown at the end" : "Feedback after each answer"}</div>
      <button class="btn btn-primary" data-action="start" data-focus-key="start"${state.busy || !detail ? " disabled" : ""}>Start practice ${ICON.arrow}</button>
    </div>
  </div>`;
}

function feedbackBlock(f: Feedback, prior: boolean): string {
  if (f.recorded) return `<div class="feedback neutral">Answer recorded.</div>`;
  const right = Boolean(f.correct);
  const ans = (f.correctAnswer ?? []).join(", ");
  const head = prior
    ? right ? `Previous answer: correct (${esc(ans)})` : `Previous answer: not quite. It was ${esc(ans)}.`
    : right ? `Correct — ${esc(ans)}` : `Not quite. The answer is ${esc(ans)}.`;
  return `<div class="feedback ${right ? "ok" : "bad"}"><div style="font-weight:600">${head}</div>${f.explanation ? `<div class="body">${esc(f.explanation)}</div>` : ""}</div>`;
}

function renderQuiz(): string {
  const q = state.quiz;
  if (!q) return `<div class="loading">Loading…</div>`;
  const qu = q.question;
  if (!qu) {
    return `${q.priorFeedback ? feedbackBlock(q.priorFeedback, true) : ""}
      <div class="row"><div class="grow muted">No more questions in this session.</div>
      <button class="btn btn-primary" data-action="end-session"${dis()}>See results</button></div>`;
  }
  const submitted = Boolean(q.feedback);
  const right = new Set(q.feedback?.correctAnswer ?? []);
  const opts = qu.options
    .map((o) => {
      const picked = q.picked.includes(o.id);
      let cls = picked ? "picked" : "";
      let icon = "";
      if (submitted) {
        if (right.has(o.id)) {
          cls = "right";
          icon = `<span class="ok-ink">${ICON.check("Correct answer")}</span>`;
        } else if (picked) {
          cls = "wrong";
          icon = `<span class="bad-ink">${ICON.cross("Your answer, incorrect")}</span>`;
        } else cls = "dim";
      }
      return `<button class="opt ${cls}" data-action="pick-option" data-id="${esc(o.id)}" data-focus-key="opt-${esc(o.id)}" aria-pressed="${picked}"${submitted || q.pending ? " disabled" : ""}>
        <span class="badge">${esc(o.id)}</span><span class="text">${esc(o.text)}</span>${icon}</button>`;
    })
    .join("");
  const pct = Math.round(((qu.position - (submitted ? 0 : 1)) / qu.total) * 100);
  const domainName = q.cert.domains[qu.domain] ?? qu.domain;
  const need = qu.type === "multi" ? Number(/Choose (\d+)/.exec(qu.instruction)?.[1] ?? 0) : 1;
  const status = q.pending === "analysing"
    ? `Analysing your answer (${q.picked.slice().sort().join(", ")})…`
    : q.pending === "sent"
      ? "Answer sent. The result appears in the next card."
    : submitted
    ? q.answered ? `${q.mode === "exam" ? "Exam" : "Practice"} mode · ${q.correct} of ${q.answered} correct so far` : ""
    : q.picked.length
      ? `Selected ${q.picked.slice().sort().join(", ")}${need > 1 ? ` (${q.picked.length} of ${need})` : ""}`
      : qu.instruction;
  const footerBtn = q.pending
    ? `<button class="btn btn-primary" data-focus-key="submit" disabled aria-busy="${q.pending === "analysing"}">${q.pending === "analysing" ? `<span class="spinner" aria-hidden="true"></span>Analysing…` : `${ICON.check("")}Submitted`}</button>`
    : submitted
    ? `<button class="btn btn-primary" data-action="next" data-focus-key="next"${dis()}>${q.next ? "Next question" : "See results"} ${ICON.arrow}</button>`
    : `<button class="btn btn-primary" data-action="submit" data-focus-key="submit"${state.busy || !q.picked.length ? " disabled" : ""}>Submit answer</button>`;

  return `
  ${q.priorFeedback ? feedbackBlock(q.priorFeedback, true) : ""}
  <div class="stack" style="gap:10px">
    <div class="row wrap small muted" style="gap:8px">
      <span class="code">${esc(q.cert.code)}</span><span>${esc(domainName)}</span><span aria-hidden="true">·</span><span>${esc(qu.difficulty[0]?.toUpperCase() + qu.difficulty.slice(1))}</span>
      ${q.mode === "exam" ? `<span aria-hidden="true">·</span><span>Exam mode</span>` : ""}
      <span style="margin-left:auto;font-weight:600;color:var(--text)" class="num">Question ${qu.position} of ${qu.total}</span>
    </div>
    <div class="progress-track" role="progressbar" aria-label="Session progress" aria-valuemin="0" aria-valuemax="${qu.total}" aria-valuenow="${qu.position}"><span style="width:${pct}%"></span></div>
  </div>
  <h1 class="question">${esc(qu.question)}</h1>
  <div class="stack" role="group" aria-label="Answer options">${opts}</div>
  ${q.feedback ? feedbackBlock(q.feedback, false) : ""}
  <div class="row">
    <button class="btn btn-ghost" data-action="end-session"${dis()}>End session</button>
    <div class="grow small muted">${esc(status)}</div>
    ${footerBtn}
  </div>`;
}

function renderResults(): string {
  const r = state.results;
  if (!r) return "";
  const { summary: s, cert } = r;
  const pass = cert.passPct;
  const passed = pass == null ? null : s.scorePct >= pass;
  const C = 2 * Math.PI * 46;
  const missed = (s.review ?? []).filter((x) => !x.correct);
  const rows = s.byDomain
    .map(
      (b) => `<tr><th scope="row">${esc(b.domain)}</th><td class="r num">${b.correct} / ${b.total}</td><td>${barCell(b.pct, pass)}</td></tr>`,
    )
    .join("");
  const review = missed
    .map(
      (m) => `<div class="review"><div class="q">${esc(m.question)}</div>
      <div class="a"><span class="bad-ink">✕ You: ${esc(m.yourAnswerText.join("; "))}</span><span class="ok-ink">✓ Answer: ${esc(m.correctAnswerText.join("; "))}</span></div>
      <div class="small muted">${esc(m.explanation)}</div></div>`,
    )
    .join("");

  return `
  <div class="head">
    <div class="stack" style="gap:4px"><div class="small muted">${esc(cert.code)} · ${s.mode === "exam" ? "Exam" : "Practice"} mode · ${s.answered} question${s.answered === 1 ? "" : "s"}</div><h1>${s.finished ? "Session complete" : "Session so far"}</h1></div>
    ${passed == null ? "" : `<span class="pill ${passed ? "ok" : "bad"}">${passed ? ICON.check("") : ICON.cross("")}${passed ? "At or above pass line" : "Below pass line"}</span>`}
  </div>
  <div class="score">
    <svg width="112" height="112" viewBox="0 0 112 112" role="img" aria-label="Score ${s.scorePct} percent">
      <circle cx="56" cy="56" r="46" fill="none" stroke="var(--track)" stroke-width="12"/>
      <circle cx="56" cy="56" r="46" fill="none" stroke="var(--accent)" stroke-width="12" stroke-linecap="round" stroke-dasharray="${((s.scorePct / 100) * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 56 56)"/>
      <text x="56" y="63" text-anchor="middle" font-size="24" font-weight="600" fill="var(--text)" font-family="inherit">${s.scorePct}%</text>
    </svg>
    <div class="stats">
      <div><div class="small muted">Correct</div><div class="big ok-ink num">${s.correct}</div></div>
      <div><div class="small muted">Incorrect</div><div class="big bad-ink num">${s.answered - s.correct}</div></div>
      <div><div class="small muted">Pass line</div><div class="big num">${pass == null ? "—" : "≈" + pass + "%"}</div></div>
    </div>
  </div>
  ${rows ? `<div class="stack"><h2>By domain</h2><div class="scroll-x"><table class="t">
    <thead><tr><th scope="col" style="width:46%">Domain</th><th scope="col" class="r" style="width:14%">Score</th><th scope="col" style="width:40%">Accuracy</th></tr></thead>
    <tbody>${rows}</tbody></table></div></div>` : ""}
  ${review ? `<div class="stack"><h2>Review missed questions</h2>${review}</div>` : ""}
  <div class="row wrap" style="justify-content:flex-end">
    <button class="btn btn-outline" data-action="view-progress"${dis()}>View progress</button>
    ${missed.length
      ? `<button class="btn btn-primary" data-action="retry" data-focus="incorrect"${dis()}>Retry incorrect</button>`
      : `<button class="btn btn-primary" data-action="retry" data-focus="unseen"${dis()}>Practice new questions</button>`}
  </div>`;
}

function renderProgress(): string {
  const p = state.progress;
  if (!p) return "";
  const { data: d, cert } = p;
  const seen = d.domains.reduce((n, x) => n + x.seen, 0);
  const correct = d.domains.reduce((n, x) => n + x.correct, 0);
  const overall = seen ? Math.round((correct / seen) * 100) : null;
  const weakest = d.domains.find((x) => x.domainId === d.weakest[0]);
  const rows = d.domains
    .map(
      (x) => `<tr><th scope="row">${esc(x.domainName)}</th><td class="r muted num">${x.weight}%</td><td class="r num">${x.seen} / ${x.totalQuestions}</td><td>${barCell(x.accuracyPct, cert.passPct)}</td></tr>`,
    )
    .join("");
  const fmt = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    } catch {
      return iso;
    }
  };
  const sessions = d.recentSessions
    .map(
      (s) => `<tr><td>${esc(fmt(s.finishedAt))}</td><td>${s.mode === "exam" ? "Exam" : "Practice"}</td><td class="r num">${s.correct} / ${s.total} · ${s.scorePct}%</td></tr>`,
    )
    .join("");
  const who = d.mode === "tracked" ? `Tracked as <strong>${esc(d.userId)}</strong>` : `Guest — not saved`;

  return `
  <div class="head">
    <div class="stack" style="gap:4px"><div class="small muted">${who} · ${esc(cert.name)}</div><h1>Your progress</h1></div>
    <span class="code">${esc(cert.code)}</span>
  </div>
  <div class="kpis">
    <div class="kpi"><div class="small muted">Overall accuracy</div><div class="big num">${overall == null ? "—" : overall + "%"}</div></div>
    <div class="kpi"><div class="small muted">Questions seen</div><div class="big num">${d.questionsSeen}<span class="of"> / ${d.questionsTotal}</span></div></div>
    <div class="kpi"><div class="small muted">Sessions</div><div class="big num">${d.sessionsTotal}</div></div>
    <div class="kpi"><div class="small muted">Topics read</div><div class="big num">${d.topicsRead}<span class="of"> / ${d.topicsTotal}</span></div></div>
  </div>
  <div class="stack"><h2>Accuracy by domain</h2><div class="scroll-x"><table class="t">
    <thead><tr><th scope="col" style="width:42%">Domain</th><th scope="col" class="r" style="width:12%">Weight</th><th scope="col" class="r" style="width:12%">Seen</th><th scope="col" style="width:34%">Accuracy</th></tr></thead>
    <tbody>${rows}</tbody></table></div></div>
  ${weakest ? `<div class="focus">${ICON.target}<div class="grow stack" style="gap:2px"><div style="font-weight:600">Focus next: ${esc(weakest.domainName)}</div>
    <div class="small">${weakest.accuracyPct == null ? "Not practised yet" : weakest.accuracyPct + "% accuracy"} · ${weakest.weight}% of the exam</div></div>
    <button class="btn btn-primary" data-action="retry" data-focus="weak"${dis()}>Practice weak areas</button></div>` : ""}
  ${sessions ? `<div class="stack"><h2>Recent sessions</h2><div class="scroll-x"><table class="t">
    <thead><tr><th scope="col" style="width:40%">Date</th><th scope="col" style="width:25%">Mode</th><th scope="col" class="r" style="width:35%">Score</th></tr></thead>
    <tbody>${sessions}</tbody></table></div></div>` : ""}
  <div class="row wrap" style="justify-content:space-between">
    ${state.confirmReset
      ? `<span class="row"><button class="btn btn-danger confirm" data-action="reset" data-focus-key="reset"${dis()}>Delete ${esc(cert.code)} progress</button><button class="btn btn-ghost" data-action="cancel-reset">Cancel</button></span>`
      : `<button class="btn btn-danger" data-action="reset" data-focus-key="reset"${dis()}>Reset progress…</button>`}
    <button class="btn btn-outline" data-action="switch-cert"${dis()}>Switch certification</button>
  </div>`;
}

// ---------- host wiring ----------

function applyContext(ctx: ReturnType<App["getHostContext"]>) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
}

app.ontoolresult = (params) => void handle(params as ToolResult);
app.onhostcontextchanged = (params) => applyContext(params as ReturnType<App["getHostContext"]>);

app
  .connect()
  .then(() => applyContext(app.getHostContext()))
  .catch((e) => {
    state.error = `Could not connect to the host: ${e instanceof Error ? e.message : String(e)}`;
    state.view = "picker";
    render();
  });
