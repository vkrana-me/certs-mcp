import { McpServer } from "@modelcontextprotocol/server";
import { registerApp } from "./apps.js";
import type { Config } from "./config.js";
import type { AppContext } from "./context.js";
import { SessionManager } from "./practice/sessionManager.js";
import { registerPrompts } from "./prompts.js";
import { registerResources } from "./resources.js";
import { CertStore } from "./store/certStore.js";
import { ProgressStore } from "./store/progressStore.js";
import { ProgressChoice } from "./context.js";
import { registerProfileTools } from "./tools/profile.js";
import { registerCatalogTools } from "./tools/catalog.js";
import { registerPracticeTools } from "./tools/practice.js";
import { registerProgressTools } from "./tools/progress.js";

export const SERVER_NAME = "certs-mcp";
export const SERVER_VERSION = "0.1.0";

export function createServer(ctx: AppContext): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        "Study and practice tech certifications. Start with list_certifications, then get_certification. " +
        "Before practicing, offer the user two options: save progress under a nickname or email, or practice as a guest; " +
        "record the answer with set_progress_mode. Use read_topic to study and start_practice/submit_answer to quiz. During quizzes never reveal the answer " +
        "before the user responds. After each answer, show only whether it was right, the correct option(s) and the " +
        "explanation from the result, word for word; add no explanation, tips or commentary of your own unless the user asks.",
    },
  );
  registerCatalogTools(server, ctx);
  registerProfileTools(server, ctx);
  registerPracticeTools(server, ctx);
  registerProgressTools(server, ctx);
  registerResources(server, ctx);
  registerPrompts(server, ctx);
  registerApp(server);
  return server;
}

export async function createContext(config: Config): Promise<AppContext> {
  const certs = await CertStore.load(config.dataDirs);
  const store = await ProgressStore.open(config.progressFile);
  const choice = new ProgressChoice(store);
  if (config.profile) {
    if (config.profile.toLowerCase() === "guest") choice.chooseGuest();
    else choice.chooseTracked(config.profile);
  }
  return { certs, store, choice, sessions: new SessionManager(certs) };
}
