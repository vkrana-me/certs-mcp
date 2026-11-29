import type { SessionManager } from "./practice/sessionManager.js";
import type { CertStore } from "./store/certStore.js";
import type { ProgressStore } from "./store/progressStore.js";

export interface AppContext {
  certs: CertStore;
  progress: ProgressStore;
  sessions: SessionManager;
}

export const json = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
});
