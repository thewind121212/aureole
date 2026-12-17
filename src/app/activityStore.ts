import { createStore, type StoreApi } from "zustand/vanilla";
import type { ActivityResponse, ExploreDownloadJob } from "@/api";

/** Idle poll interval; tightens automatically while background work is active. */
export const IDLE_POLL_MS = 15_000;
export const ACTIVE_POLL_MS = 3_000;

export type DownloadRequests = Record<string, "starting" | "failed">;

export interface ActivityState {
  /** The last activity answer, or null before the first one. */
  activity: ActivityResponse | null;
  /** The last poll failed; `activity` is older than it looks. */
  stale: boolean;
  /** Download starts in flight or refused, by `slug:index`. */
  requests: DownloadRequests;
}

/** What the store needs from the browser and the server, so tests can stand in for both. */
export interface ActivityDeps {
  getActivity(signal: AbortSignal): Promise<ActivityResponse>;
  exploreDownload(payload: { slug: string; episode_idx?: number }): Promise<ExploreDownloadJob>;
  setTimeout(run: () => void, ms: number): number;
  clearTimeout(id: number | undefined): void;
  visible(): boolean;
  /** Calls `listener` when the page is shown or hidden; returns how to stop. */
  onVisibilityChange(listener: () => void): () => void;
}

export interface ActivityStore {
  store: StoreApi<ActivityState>;
  /** Poll until the returned function is called. Running it again restarts from a clean slate. */
  poll(): () => void;
  /** Ask now, without waiting for the next poll. Does nothing while not polling. */
  refresh(): void;
  /** Queue an Explore download once, even when the hero and the episode row both ask. */
  startDownload(slug: string, index?: number): Promise<void>;
}

/**
 * What HolyArrs is downloading, the background chapter scan queue, active
 * subtitle translations, and the library's revision, from GET /api/activity.
 */
export function createActivityStore(deps: ActivityDeps): ActivityStore {
  const store = createStore<ActivityState>()(() => ({ activity: null, stale: false, requests: {} }));
  // The JSON of the last answer: an answer that has not changed keeps the old object.
  let last = "";
  let pollNow: () => void = () => undefined;
  const inFlight = new Set<string>();

  function poll(): () => void {
    let timer: number | undefined;
    let controller: AbortController | null = null;
    last = "";
    let stopped = false;

    const run = async () => {
      deps.clearTimeout(timer);
      controller?.abort();
      const current = new AbortController();
      controller = current;
      let nextDelay = IDLE_POLL_MS;
      try {
        const next = await deps.getActivity(current.signal);
        if (stopped || current.signal.aborted) return;
        store.setState({ stale: false });
        const scanActive = next.chapter_scan?.phase === "scanning";
        const translateActive =
          Boolean(next.subtitle_translate?.active) || (next.subtitle_translate?.queue.length ?? 0) > 0;
        if (
          scanActive ||
          translateActive ||
          next.downloads.length ||
          next.explore_downloads?.active ||
          next.explore_downloads?.queued.length
        ) {
          nextDelay = ACTIVE_POLL_MS;
        }
        const text = JSON.stringify(next);
        if (!stopped && text !== last) {
          last = text;
          store.setState({ activity: next });
        }
      } catch {
        if (!stopped && !current.signal.aborted) store.setState({ stale: true });
      }
      if (!stopped && !current.signal.aborted && deps.visible()) {
        timer = deps.setTimeout(run, nextDelay);
      }
    };

    pollNow = () => void run();

    const stopListening = deps.onVisibilityChange(() => {
      if (deps.visible()) void run();
      else deps.clearTimeout(timer);
    });
    void run();

    return () => {
      stopped = true;
      deps.clearTimeout(timer);
      controller?.abort();
      stopListening();
    };
  }

  function refresh() {
    pollNow();
  }

  async function startDownload(slug: string, index?: number) {
    const key = slug + ":" + (index ?? "");
    // A whole-title download covers every episode of it.
    if (inFlight.has(key) || inFlight.has(slug + ":")) return;
    inFlight.add(key);
    store.setState(({ requests }) => ({ requests: { ...requests, [key]: "starting" } }));
    try {
      const job = await deps.exploreDownload({ slug, episode_idx: index });
      last = "";
      store.setState(({ activity: prev }) => {
        const queue = prev?.explore_downloads;
        if (!prev || !queue || queue.active?.id === job.id || queue.queued.some((j) => j.id === job.id)) return {};
        const updated = job.status === "done" ? { ...queue, recent: [job, ...queue.recent] }
          : { ...queue, queued: [...queue.queued, job] };
        return { activity: { ...prev, explore_downloads: updated } };
      });
      store.setState(({ requests }) => {
        const next = { ...requests };
        delete next[key];
        return { requests: next };
      });
      refresh();
    } catch {
      store.setState(({ requests }) => ({ requests: { ...requests, [key]: "failed" } }));
    } finally {
      inFlight.delete(key);
    }
  }

  return { store, poll, refresh, startDownload };
}
