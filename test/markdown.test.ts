import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CertificationSchema } from "../src/schema.js";
import { certToMarkdown, parseCertMarkdown } from "../src/store/markdown.js";

const sample = `---
id: demo
name: Demo: Cert
vendor: Acme
code: DEMO-1
durationMinutes: 60
questionCount: 20
passingScore: 70%
format: Multiple choice
---

# Demo: Cert (DEMO-1)

A demo bank.

## Domains

| ID | Name | Weight |
|---|---|---|
| core | Core | 60-80% |
| extra | Extra | 30% |

## Topics

### basics: The basics

**Domain:** core

Some **markdown**.

\`\`\`md
## not a section heading
\`\`\`

**Key points:**
- one
- two

**References:**
- https://example.com/a

## Questions

### demo-001

**Domain:** core | **Difficulty:** easy

Pick the right one.

- [ ] a) Wrong
- [x] b) Right

**Explanation:** Because b
is right.

### demo-002

**Domain:** extra | **Difficulty:** hard

Pick two.

- [x] a) Yes
- [ ] b) No
- [X] c) Also yes

**Explanation:** a and c.

**References:**
- https://example.com/q
`;

describe("markdown banks", () => {
  it("parses the documented format", () => {
    const cert = CertificationSchema.parse(parseCertMarkdown(sample));
    expect(cert).toMatchObject({
      id: "demo",
      name: "Demo: Cert",
      description: "A demo bank.",
      examInfo: { durationMinutes: 60, questionCount: 20, passingScore: "70%" },
      domains: [
        { id: "core", weight: 70, weightRange: "60-80%" },
        { id: "extra", weight: 30 },
      ],
    });
    expect(cert.topics[0]).toMatchObject({ id: "basics", title: "The basics", keyPoints: ["one", "two"], references: ["https://example.com/a"] });
    expect(cert.topics[0]!.content).toContain("## not a section heading");
    expect(cert.questions[0]).toMatchObject({ type: "single", answer: ["b"], explanation: "Because b\nis right." });
    expect(cert.questions[1]).toMatchObject({ type: "multi", answer: ["a", "c"], difficulty: "hard", references: ["https://example.com/q"] });
  });

  it.each(["gh-600.md", "aws-clf-c02.md"])("bundled bank %s is valid and round-trips", async (file) => {
    const cert = CertificationSchema.parse(parseCertMarkdown(await readFile(join("data", "certs", file), "utf8")));
    expect(cert.questions.length).toBeGreaterThan(0);
    expect(CertificationSchema.parse(parseCertMarkdown(certToMarkdown(cert)))).toEqual(cert);
  });
});
