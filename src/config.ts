import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");

export interface Config {
  /** Directories containing `<cert-id>.md` (or `.json`) bank files. Later dirs override earlier ones. */
  dataDirs: string[];
  /** Where progress is persisted. */
  progressFile: string;
  /** Preselected progress mode: "guest" or a nickname/email. Unset = ask the user. */
  profile?: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const builtIn = join(packageRoot, "data", "certs");
  const extra = (env.CERTS_DATA_DIR ?? "")
    .split(process.platform === "win32" ? ";" : ":")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => resolve(p));
  const home = env.CERTS_MCP_HOME ? resolve(env.CERTS_MCP_HOME) : join(homedir(), ".certs-mcp");
  return {
    dataDirs: [builtIn, ...extra],
    progressFile: join(home, "progress.json"),
    profile: env.CERTS_MCP_PROFILE?.trim() || undefined,
  };
}
