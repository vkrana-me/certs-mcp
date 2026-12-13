/**
 * Markdown format for certification banks: one human-readable `<cert-id>.md` per certification.
 *
 *   ---                                 front matter: `key: value` lines (exam info included)
 *   id: gh-600
 *   ...
 *   ---
 *   # Name                              title (informational; `name` comes from front matter)
 *   Description paragraph(s).
 *   ## Domains                          table: | ID | Name | Weight |  ("15-20%" or "24%")
 *   ## Topics
 *   ### <topic-id>: <title>
 *   **Domain:** <domain-id>
 *   Markdown content (use #### or deeper for headings inside).
 *   **Key points:**                     bullet list (optional)
 *   **References:**                     bullet list of URLs (optional)
 *   ## Questions
 *   ### <question-id>
 *   **Domain:** <id> | **Difficulty:** easy | **Type:** multi   (Type optional: inferred)
 *   Question text.
 *   - [ ] a) Option text
 *   - [x] b) Correct option text
 *   **Explanation:** text (may continue on following lines)
 *   **References:**                     bullet list of URLs (optional)
 *
 * The parser returns a plain object; CertificationSchema validates it like a JSON bank.
 */
import type { Certification } from "../schema.js";

const EXAM_KEYS = ["durationMinutes", "questionCount", "passingScore", "format", "officialUrl"] as const;
const NUMERIC_KEYS = new Set(["durationMinutes", "questionCount"]);

interface Section {
  heading: string;
  lines: string[];
}

/** Split lines into sections at `prefix` headings, ignoring headings inside code fences. */
function splitSections(lines: string[], prefix: string): { preamble: string[]; sections: Section[] } {
  const preamble: string[] = [];
  const sections: Section[] = [];
  let inFence = false;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (!inFence && line.startsWith(prefix)) {
      sections.push({ heading: line.slice(prefix.length).trim(), lines: [] });
    } else if (sections.length) {
      sections[sections.length - 1]!.lines.push(line);
    } else {
      preamble.push(line);
    }
  }
  return { preamble, sections };
}

const trimBlock = (lines: string[]) => lines.join("\n").trim();

/** `**Domain:** x | **Type:** y` → { domain: "x", type: "y" } */
function parseMetaLine(line: string): Record<string, string> | undefined {
  const re = /\*\*([A-Za-z ]+):\*\*\s*([^|]*)/g;
  const out: Record<string, string> = {};
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out[m[1]!.trim().toLowerCase()] = m[2]!.trim();
  return Object.keys(out).length ? out : undefined;
}

/** Pull `**Label:**` followed by a bullet list out of `lines`. Returns the items and the remaining lines. */
function takeList(lines: string[], label: string): { items: string[]; rest: string[] } {
  const start = lines.findIndex((l) => l.trim().toLowerCase() === `**${label.toLowerCase()}:**`);
  if (start < 0) return { items: [], rest: lines };
  let end = start + 1;
  const items: string[] = [];
  while (end < lines.length) {
    const l = lines[end]!.trim();
    if (l.startsWith("- ")) items.push(l.slice(2).trim());
    else if (l !== "") break;
    end++;
  }
  return { items, rest: [...lines.slice(0, start), ...lines.slice(end)] };
}

function parseWeight(cell: string): { weight: number; weightRange?: string } {
  const range = cell.match(/^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*%?$/);
  if (range) return { weight: (Number(range[1]) + Number(range[2])) / 2, weightRange: cell.replace(/\s+/g, "") };
  return { weight: Number(cell.replace("%", "").trim()) };
}

const tableCells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());

function parseDomains(lines: string[]) {
  const rows = lines.filter((l) => l.trim().startsWith("|")).map(tableCells);
  // rows[0] = header, rows[1] = separator
  return rows.slice(2).map(([id, name, weight]) => ({ id, name, ...parseWeight(weight ?? "") }));
}

function parseTopic(section: Section) {
  const sep = section.heading.indexOf(":");
  const id = sep < 0 ? section.heading : section.heading.slice(0, sep).trim();
  const title = sep < 0 ? "" : section.heading.slice(sep + 1).trim();
  let lines = section.lines;
  const metaIdx = lines.findIndex((l) => l.trim() !== "");
  const meta = metaIdx >= 0 ? parseMetaLine(lines[metaIdx]!) : undefined;
  if (meta) lines = lines.slice(metaIdx + 1);
  const refs = takeList(lines, "References");
  const keys = takeList(refs.rest, "Key points");
  return {
    id,
    domain: meta?.domain,
    title,
    content: trimBlock(keys.rest),
    keyPoints: keys.items,
    references: refs.items,
  };
}

function parseQuestion(section: Section) {
  let lines = section.lines;
  const metaIdx = lines.findIndex((l) => l.trim() !== "");
  const meta = (metaIdx >= 0 ? parseMetaLine(lines[metaIdx]!) : undefined) ?? {};
  if (Object.keys(meta).length) lines = lines.slice(metaIdx + 1);

  const refs = takeList(lines, "References");
  lines = refs.rest;

  const options: { id: string; text: string }[] = [];
  const answer: string[] = [];
  const questionLines: string[] = [];
  const explanationLines: string[] = [];
  let inExplanation = false;
  for (const line of lines) {
    const opt = line.match(/^\s*- \[( |x|X)\]\s+([A-Za-z0-9]+)[.)]\s+(.*)$/);
    const expl = line.match(/^\*\*Explanation:\*\*\s*(.*)$/);
    if (expl) {
      inExplanation = true;
      explanationLines.push(expl[1]!);
    } else if (inExplanation) {
      explanationLines.push(line);
    } else if (opt) {
      options.push({ id: opt[2]!, text: opt[3]!.trim() });
      if (opt[1] !== " ") answer.push(opt[2]!);
    } else if (!options.length) {
      questionLines.push(line);
    }
  }
  return {
    id: section.heading,
    domain: meta.domain,
    type: meta.type ?? (answer.length > 1 ? "multi" : "single"),
    difficulty: meta.difficulty,
    question: trimBlock(questionLines),
    options,
    answer,
    explanation: trimBlock(explanationLines),
    references: refs.items,
  };
}

/** Parse a Markdown bank into a raw object for CertificationSchema. */
export function parseCertMarkdown(text: string): Record<string, unknown> {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const front: Record<string, string> = {};
  let body = lines;
  if (lines[0]?.trim() === "---") {
    const end = lines.indexOf("---", 1);
    if (end < 0) throw new Error("front matter is not closed with ---");
    for (const l of lines.slice(1, end)) {
      const i = l.indexOf(":");
      if (i > 0 && l.trim()) front[l.slice(0, i).trim()] = l.slice(i + 1).trim();
    }
    body = lines.slice(end + 1);
  }

  const { preamble, sections } = splitSections(body, "## ");
  const description = trimBlock(preamble.filter((l) => !/^# /.test(l)));
  const find = (name: string) => sections.find((s) => s.heading.toLowerCase() === name);

  const examInfo: Record<string, unknown> = {};
  for (const k of EXAM_KEYS) {
    if (front[k] !== undefined) examInfo[k] = NUMERIC_KEYS.has(k) ? Number(front[k]) : front[k];
  }

  return {
    id: front.id,
    name: front.name,
    vendor: front.vendor,
    code: front.code,
    description,
    examInfo,
    domains: parseDomains(find("domains")?.lines ?? []),
    topics: splitSections(find("topics")?.lines ?? [], "### ").sections.map(parseTopic),
    questions: splitSections(find("questions")?.lines ?? [], "### ").sections.map(parseQuestion),
  };
}

/** Render a certification as Markdown (inverse of parseCertMarkdown). */
export function certToMarkdown(cert: Certification): string {
  const out: string[] = ["---"];
  out.push(`id: ${cert.id}`, `name: ${cert.name}`, `vendor: ${cert.vendor}`, `code: ${cert.code}`);
  for (const k of EXAM_KEYS) {
    const v = cert.examInfo[k];
    if (v !== undefined) out.push(`${k}: ${v}`);
  }
  out.push("---", "", `# ${cert.name} (${cert.code})`, "", cert.description, "");

  out.push("## Domains", "", "| ID | Name | Weight |", "|---|---|---|");
  for (const d of cert.domains) out.push(`| ${d.id} | ${d.name} | ${d.weightRange ?? `${d.weight}%`} |`);
  out.push("");

  const list = (label: string, items: string[]) => (items.length ? [`**${label}:**`, ...items.map((i) => `- ${i}`), ""] : []);

  out.push("## Topics", "");
  for (const t of cert.topics) {
    out.push(`### ${t.id}: ${t.title}`, "", `**Domain:** ${t.domain}`, "", t.content, "");
    out.push(...list("Key points", t.keyPoints), ...list("References", t.references));
  }

  out.push("## Questions", "");
  for (const q of cert.questions) {
    const inferred = q.answer.length > 1 ? "multi" : "single";
    const meta = [`**Domain:** ${q.domain}`, `**Difficulty:** ${q.difficulty}`];
    if (q.type !== inferred) meta.push(`**Type:** ${q.type}`);
    out.push(`### ${q.id}`, "", meta.join(" | "), "", q.question, "");
    for (const o of q.options) out.push(`- [${q.answer.includes(o.id) ? "x" : " "}] ${o.id}) ${o.text}`);
    out.push("", `**Explanation:** ${q.explanation}`, "", ...list("References", q.references));
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}
