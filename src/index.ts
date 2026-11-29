#!/usr/bin/env node
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { loadConfig } from "./config.js";
import { createContext, createServer } from "./server.js";

async function main() {
  const config = loadConfig();
  // Shared state (cert bank, progress, practice sessions) lives in ctx so it survives
  // across the per-connection / per-request McpServer instances the factory produces.
  const ctx = await createContext(config);
  const handle = serveStdio(() => createServer(ctx), {
    onerror: (err) => console.error("[certs-mcp] transport error:", err.message),
  });
  // stdout is the protocol channel; log to stderr only
  console.error(`[certs-mcp] ready: ${ctx.certs.list().length} certification(s), progress at ${config.progressFile}`);

  const shutdown = async () => {
    await ctx.progress.flush();
    await handle.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[certs-mcp] fatal:", err);
  process.exit(1);
});
