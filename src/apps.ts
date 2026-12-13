import { readFile } from "node:fs/promises";
import { EXTENSION_ID, getUiCapability, registerAppResource, RESOURCE_MIME_TYPE, RESOURCE_URI_META_KEY } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import type { Certification } from "./schema.js";

/** One HTML bundle serves every view; the tool result's `structuredContent.view` picks which. */
export const APP_URI = "ui://certs/app.html";

/** `_meta` for tools whose results render in the app (modern key plus the legacy one older hosts read). */
export const appMeta = { ui: { resourceUri: APP_URI }, [RESOURCE_URI_META_KEY]: APP_URI };

export type ViewName = "picker" | "choice" | "quiz" | "results" | "progress";

/** Built by `npm run build:ui`. Resolves to <root>/dist/ui/app.html from both src/ (tsx) and dist/. */
const HTML_URL = new URL("../dist/ui/app.html", import.meta.url);

const MISSING_HTML = `<!doctype html><html><body style="font-family:system-ui;padding:16px">
<p>certs-mcp UI bundle not built. Run <code>npm run build:ui</code>.</p></body></html>`;

let cached: string | undefined;
async function appHtml(): Promise<string> {
  if (cached) return cached;
  try {
    cached = await readFile(HTML_URL, "utf8");
    return cached;
  } catch {
    return MISSING_HTML;
  }
}

export function registerApp(server: McpServer) {
  registerAppResource(
    server,
    "Certs practice app",
    APP_URI,
    { description: "Interactive certification picker, quiz, results and progress views" },
    async () => ({
      contents: [{ uri: APP_URI, mimeType: RESOURCE_MIME_TYPE, text: await appHtml() }],
    }),
  );
}

/**
 * True when the connected host declared MCP Apps support, so linked tool results render as the app.
 * Hosts that don't (or whose capabilities are unknown) get the full text result instead.
 */
export function hostRendersApp(server: McpServer): boolean {
  const override = process.env.CERTS_MCP_UI?.trim().toLowerCase();
  const caps = server.server.getClientCapabilities() as
    | (Parameters<typeof getUiCapability>[0] & { experimental?: Record<string, unknown> })
    | undefined;
  // Spec location is `capabilities.extensions`; some hosts still advertise it under `experimental`.
  const cap = (getUiCapability(caps) ?? caps?.experimental?.[EXTENSION_ID]) as { mimeTypes?: string[] } | undefined;
  const detected = Boolean(cap && (!cap.mimeTypes || cap.mimeTypes.includes(RESOURCE_MIME_TYPE)));
  const yes = override === "on" ? true : override === "off" ? false : detected;
  if (!loggedUi) {
    loggedUi = true;
    console.error(
      `[certs-mcp] client capabilities: ${JSON.stringify(caps ?? null)}; ` +
        `MCP Apps detected: ${detected}; CERTS_MCP_UI=${override ?? "auto"}; card-only results: ${yes}`,
    );
  }
  return yes;
}
let loggedUi = false;

/** Result `_meta` key carrying the app's view payload, kept out of the model's context. */
export const VIEW_META_KEY = "certs-mcp/view";

/** Small cert summary the views need for headers (code, domain names, pass line). */
export function certInfo(cert: Certification) {
  const m = /^(\d+)\s*\/\s*(\d+)$/.exec(cert.examInfo.passingScore);
  return {
    id: cert.id,
    code: cert.code,
    name: cert.name,
    passPct: m ? Math.round((Number(m[1]) / Number(m[2])) * 100) : null,
    domains: Object.fromEntries(cert.domains.map((d) => [d.id, d.name])),
  };
}
