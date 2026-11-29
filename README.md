# certs-mcp

MCP server for **reading study material** and **practicing exam questions** for any tech certification.
Built with the official MCP TypeScript SDK **v2** (`@modelcontextprotocol/server` 2.4, Zod 4, TypeScript 7).
Serves both protocol eras over stdio (2026-07-28 and 2025-era `initialize` clients) via `serveStdio`.

## Features

- Pluggable question banks: one JSON file per certification (`data/certs/*.json`), validated with Zod at load.
- Study: certification overview, per-domain topics, keyword search.
- Practice: `practice` mode (instant feedback + explanation) or `exam` mode (results at the end).
- Smart selection: `focus` = `all` | `unseen` | `incorrect` | `weak`.
- Options shuffled and relabelled A, B, C… so answers never leak.
- Progress persisted to `~/.certs-mcp/progress.json` (per-question history, sessions, topics read, weak domains).

## MCP surface

| Kind | Name | Purpose |
|------|------|---------|
| tool | `list_certifications` | Available certs |
| tool | `get_certification` | Exam info, domains, topics |
| tool | `read_topic` | Study notes (marks read) |
| tool | `search_content` | Keyword search |
| tool | `start_practice` | Start quiz session |
| tool | `submit_answer` | Answer current question |
| tool | `get_current_question` | Re-show current question |
| tool | `end_session` | Score report + review |
| tool | `get_progress` | Accuracy per domain, weakest areas |
| tool | `reset_progress` | Clear saved progress |
| resource | `cert://{certId}` | Overview JSON |
| resource | `cert://{certId}/topics/{topicId}` | Topic markdown |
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

## Configuration

| Env var | Default | Meaning |
|---------|---------|---------|
| `CERTS_DATA_DIR` | — | Extra dirs (`:`-separated) with cert JSON files. Same `id` overrides built-in. |
| `CERTS_MCP_HOME` | `~/.certs-mcp` | Where `progress.json` lives. |

## Adding a certification

Create `data/certs/<id>.json` (or put it in `CERTS_DATA_DIR`):

```jsonc
{
  "id": "cka",                       // kebab-case, unique
  "name": "Certified Kubernetes Administrator",
  "vendor": "CNCF",
  "code": "CKA",
  "description": "…",
  "examInfo": { "durationMinutes": 120, "questionCount": 17, "passingScore": "66%", "format": "Performance-based" },
  "domains": [{ "id": "troubleshooting", "name": "Troubleshooting", "weight": 30 }],
  "topics": [{ "id": "…", "domain": "troubleshooting", "title": "…", "content": "markdown", "keyPoints": [] }],
  "questions": [{
    "id": "cka-001", "domain": "troubleshooting", "type": "single", "difficulty": "medium",
    "question": "…", "options": [{ "id": "a", "text": "…" }, { "id": "b", "text": "…" }],
    "answer": ["a"], "explanation": "…", "references": []
  }]
}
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
data/certs/             question banks
test/                   vitest, runs every case against both protocol eras
```
