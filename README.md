# certs-mcp

MCP server for **reading study material** and **practicing exam questions** for any tech certification.
Built with the official MCP TypeScript SDK **v2** (`@modelcontextprotocol/server` 2.4, Zod 4, TypeScript 7).
Serves both protocol eras over stdio (2026-07-28 and 2025-era `initialize` clients) via `serveStdio`.

## Features

- Pluggable question banks: one readable Markdown file per certification (`data/certs/*.md`; `.json` also accepted), validated with Zod at load.
- Included banks: AWS Cloud Practitioner (`aws-clf-c02`) and GitHub Certified: Agentic AI Developer (`gh-600`). Look up by id or exam code (`GH-600`), any case.
- Study: certification overview, per-domain topics, keyword search.
- Practice: `practice` mode (instant feedback + explanation) or `exam` mode (results at the end).
- Smart selection: `focus` = `all` | `unseen` | `incorrect` | `weak`.
- Options shuffled and relabelled A, B, C… so answers never leak.
- Opt-in progress: before practicing, the user picks **track my progress** (under a unique nickname or email) or **guest** (nothing saved).
- Tracked progress persisted to `~/.certs-mcp/progress.json` per user (per-question history, sessions, topics read, weak domains); returning users get their history back.
- Interactive UI ([MCP Apps](https://github.com/modelcontextprotocol/ext-apps)): in hosts that support it, results render inline as a clickable cert picker, quiz card, results report and progress dashboard. Other hosts get the same JSON text as before.

## MCP surface

| Kind | Name | Purpose |
|------|------|---------|
| tool | `list_certifications` | Available certs |
| tool | `get_certification` | Exam info, domains, topics |
| tool | `read_topic` | Study notes (marks read) |
| tool | `search_content` | Keyword search |
| tool | `set_progress_mode` | Track progress (nickname/email) or guest |
| tool | `get_progress_mode` | Current mode and user |
| tool | `start_practice` | Start quiz session |
| tool | `submit_answer` | Answer current question |
| tool | `get_current_question` | Re-show current question |
| tool | `end_session` | Score report + review |
| tool | `get_progress` | Accuracy per domain, weakest areas |
| tool | `reset_progress` | Clear saved progress |
| resource | `cert://{certId}` | Overview JSON |
| resource | `cert://{certId}/topics/{topicId}` | Topic markdown |
| resource | `ui://certs/app.html` | MCP App UI (`text/html;profile=mcp-app`) |
| prompt | `list` | Pick a certification from a numbered list, then choose an activity |
| prompt | `study_plan`, `quiz_me`, `explain_concept` | Guided workflows |

## Quick start

```bash
npm install
npm run build
npm test
```

Try it in the MCP Inspector:

```bash
npm run inspect
```

### Claude Code

```bash
claude mcp add certs -- node /absolute/path/to/certs-mcp/dist/index.js
```

### Claude Desktop / other clients

```json
{
  "mcpServers": {
    "certs": {
      "command": "node",
      "args": ["/absolute/path/to/certs-mcp/dist/index.js"],
      "env": { "CERTS_DATA_DIR": "/path/to/my/extra/certs" }
    }
  }
}
```

## Interactive UI (MCP Apps)

These tools carry `_meta.ui.resourceUri = "ui://certs/app.html"`, so MCP Apps hosts render their results in a sandboxed iframe:

| Tool | View |
|------|------|
| `list_certifications`, `get_certification` | Cert picker: domains, topics, progress choice (nickname or guest), practice/exam mode |
| `start_practice`, `submit_answer`, `get_current_question` | Quiz card: clickable options, feedback and explanation (practice mode only) |
| `end_session` | Results: score, per-domain breakdown, missed questions with explanations |
| `get_progress` | Progress dashboard: accuracy by domain, weakest area, recent sessions, reset |

Each result keeps its JSON `content` for the model and adds `structuredContent: { view, data, ... }` for the app. Buttons in the app call the same server tools through the host. Topic chips ask Claude to teach the topic (`ui/message`), and a finished session is shared with the model via `ui/update-model-context`.

The UI lives in `ui/` (plain TypeScript, no framework). `npm run build:ui` bundles it with esbuild into one self-contained `dist/ui/app.html` (no external requests, so no CSP allowances needed). `npm run build` and `npm test` run it automatically.

## Configuration

| Env var | Default | Meaning |
|---------|---------|---------|
| `CERTS_DATA_DIR` | — | Extra dirs (`:`-separated) with cert JSON files. Same `id` overrides built-in. |
| `CERTS_MCP_HOME` | `~/.certs-mcp` | Where `progress.json` lives. |
| `CERTS_MCP_PROFILE` | — | Skip the question: `guest` or a nickname/email to track under. |
| `CERTS_MCP_UI` | `auto` | `on` = host renders the app card, so tool results send the model a short note instead of the full data; `off` = always send full data; `auto` = detect from the host's MCP Apps capability. |

## Progress opt-in

Until the user chooses, `start_practice`, `get_progress` and `reset_progress` return
`status: "progress_choice_required"` with two options for the assistant to present:

1. **Yes, track my progress** – the assistant asks for a unique nickname (3-40 chars: letters, digits, `.` `_` `-`) or an email, then calls `set_progress_mode { trackProgress: true, userId }`. Ids are case-insensitive.
2. **No, practice as a guest** – `set_progress_mode { trackProgress: false }`; progress lives in memory only.

The nickname/email is self-declared and stored in plain text in the local progress file. That is fine for a
local, single-user server; a remote deployment should take the user's identity from authentication instead.
Progress files from before this feature are kept under the `default` profile.

## Adding a certification

Create `data/certs/<id>.md` (or put it in `CERTS_DATA_DIR`). The file is plain Markdown, so it reads as a study guide
and answer key on its own:

````markdown
---
id: cka
name: Certified Kubernetes Administrator
vendor: CNCF
code: CKA
durationMinutes: 120
questionCount: 17
passingScore: 66%
format: Performance-based
officialUrl: https://example.com/cka
---

# Certified Kubernetes Administrator (CKA)

Description of the exam.

## Domains

| ID | Name | Weight |
|---|---|---|
| troubleshooting | Troubleshooting | 30% |
| workloads | Workloads & Scheduling | 15-20% |

## Topics

### pod-debugging: Debugging pods

**Domain:** troubleshooting

Topic content in Markdown. Use `####` or deeper for headings inside a topic.

**Key points:**
- Check events first

**References:**
- https://kubernetes.io/docs/tasks/debug/

## Questions

### cka-001

**Domain:** troubleshooting | **Difficulty:** medium

A pod is stuck in CrashLoopBackOff. What do you check first?

- [ ] a) The node's kernel version
- [x] b) `kubectl logs --previous` for the container
- [ ] c) The cluster's DNS add-on

**Explanation:** The previous container's logs show why it exited.

**References:**
- https://kubernetes.io/docs/tasks/debug/debug-application/
````

Rules:
- Front matter is `key: value` lines; `questionCount` and `officialUrl` are optional.
- Weight is `N%` or a range `A-B%` (stored as its midpoint).
- Mark correct options with `- [x]`. Two or more marked → multiple choice; add `**Type:** multi` only for a
  multi-response question with one answer. `**Difficulty:**` defaults to `medium`.
- `**Explanation:**` may run over several lines; `**Key points:**` and `**References:**` lists are optional.

JSON banks (the older format, same fields as `src/schema.ts`) still load. Convert one with:

```bash
npm run json-to-md -- path/to/bank.json
```

Validate with:

```bash
npm run validate-data
```

Write original questions or use content you have rights to. Do not paste real exam questions (exam NDAs).

## Project layout

```
src/
  index.ts              stdio entry point
  server.ts             McpServer wiring
  schema.ts             Zod schema for cert files
  config.ts             env/config
  store/                cert loader, progress persistence
  practice/             session engine, stats
  tools/                tool registrations
  resources.ts, prompts.ts
data/certs/             question banks (Markdown)
test/                   vitest, runs every case against both protocol eras
```
