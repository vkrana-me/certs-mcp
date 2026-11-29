import { McpServer } from "@modelcontextprotocol/server";
import type { Config } from "./config.js";
import type { AppContext } from "./context.js";
import { SessionManager } from "./practice/sessionManager.js";
import { registerPrompts } from "./prompts.js";
import { registerResources } from "./resources.js";
import { CertStore } from "./store/certStore.js";
import { ProgressStore } from "./store/progressStore.js";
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
        "Use read_topic to study and start_practice/submit_answer to quiz. During quizzes never reveal the answer " +
        "before the user responds.",
    },
  );
  registerCatalogTools(server, ctx);
  registerPracticeTools(server, ctx);
  registerProgressTools(server, ctx);
  registerResources(server, ctx);
  registerPrompts(server, ctx);
  return server;
}

export async function createContext(config: Config): Promise<AppContext> {
  const certs = await CertStore.load(config.dataDirs);
  const progress = await ProgressStore.open(config.progressFile);
  return { certs, progress, sessions: new SessionManager(certs, progress) };
}
