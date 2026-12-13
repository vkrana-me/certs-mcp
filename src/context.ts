import { VIEW_META_KEY, type ViewName } from "./apps.js";
import type { SessionManager } from "./practice/sessionManager.js";
import type { CertStore } from "./store/certStore.js";
import { ProgressStore, type ProfileProgress } from "./store/progressStore.js";

export type ProgressMode =
  | { kind: "undecided" }
  | { kind: "guest"; progress: ProfileProgress }
  | { kind: "tracked"; progress: ProfileProgress };

/**
 * Who progress belongs to for this server process. Over stdio a process serves one user,
 * so a single choice is enough. (A remote deployment should derive this from auth instead.)
 */
export class ProgressChoice {
  private mode: ProgressMode = { kind: "undecided" };

  constructor(private readonly store: ProgressStore) {}

  get current(): ProgressMode {
    return this.mode;
  }

  chooseGuest(): ProfileProgress {
    const progress = ProgressStore.guest();
    this.mode = { kind: "guest", progress };
    return progress;
  }

  chooseTracked(userId: string): { progress: ProfileProgress; returning: boolean } {
    const returning = this.store.hasProfile(userId);
    const progress = this.store.profile(userId);
    this.mode = { kind: "tracked", progress };
    return { progress, returning };
  }

  /** Active progress, or null when the user has not chosen yet. */
  active(): ProfileProgress | null {
    return this.mode.kind === "undecided" ? null : this.mode.progress;
  }
}

export interface AppContext {
  certs: CertStore;
  store: ProgressStore;
  choice: ProgressChoice;
  sessions: SessionManager;
}

export const json = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
});

/**
 * Tool result for tools linked to the UI app. By default the text is the JSON the model reads and
 * `structuredContent` tells the app which view to render plus any extra header data.
 *
 * With `modelText` (the host renders the app card) the model gets only that note. Some hosts show
 * `structuredContent` to the model too, so the payload moves to `_meta`, which only the app reads.
 * Some hosts show the model `structuredContent` *instead of* the text, so the note (which carries
 * the sessionId the model needs for submit_answer) is repeated there.
 */
export const view = (name: ViewName, data: unknown, extra: Record<string, unknown> = {}, modelText?: string) => {
  const payload = { view: name, data, ...extra };
  if (modelText === undefined) return { ...json(data), structuredContent: payload };
  return {
    content: [{ type: "text" as const, text: modelText }],
    structuredContent: { view: name, note: modelText },
    _meta: { [VIEW_META_KEY]: payload },
  };
};

/** Returned instead of running a progress-dependent tool until the user picks a mode. */
export const choiceRequired = () =>
  view("choice", {
    status: "progress_choice_required",
    askUser: {
      question: "Do you want to save your practice progress?",
      options: [
        {
          option: 1,
          label: "Yes, track my progress",
          followUp: "Ask for a unique nickname or email address to save progress under.",
        },
        { option: 2, label: "No, practice as a guest", followUp: "Nothing is saved after this session ends." },
      ],
    },
    next: "Show the user these two options and wait for their answer. Then call set_progress_mode " +
      "(trackProgress=true with userId, or trackProgress=false), and retry the original request.",
  });
