import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api, type ActivityResponse } from "@/api";

/** Idle poll interval; tightens automatically while background work is active. */
const IDLE_POLL_MS = 15_000;
const ACTIVE_POLL_MS = 3_000;

type Requests = Record<string, "starting" | "failed">;
interface ActivityContextValue {
  requests: Requests;
  start: (slug: string, index?: number) => Promise<void>;
  activity: ActivityResponse | null;
  stale: boolean;
  refresh: () => void;
}

const ActivityContext = createContext<ActivityContextValue>({
  requests: {},
  start: async () => {},
  activity: null,
  stale: false,
  refresh: () => undefined,
});

/**
 * What HolyArrs is downloading, the background chapter scan queue, active
 * subtitle translations, and the library's revision, from GET /api/activity.
 */
export function ActivityProvider({ children }: { children: ReactNode }) {
  const [activity, setActivity] = useState<ActivityResponse | null>(null);
  const [stale, setStale] = useState(false);
  const last = useRef("");
  const pollRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    let timer: number | undefined;
    let controller: AbortController | null = null;
    last.current = "";
    let stopped = false;

    const poll = async () => {
      window.clearTimeout(timer);
      controller?.abort();
      const current = new AbortController();
      controller = current;
      let nextDelay = IDLE_POLL_MS;
      try {
        const next = await api.getActivity(current.signal);
        if (stopped || current.signal.aborted) return;
        setStale(false);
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
        if (!stopped && text !== last.current) {
          last.current = text;
          setActivity(next);
        }
      } catch {
        if (!stopped && !current.signal.aborted) setStale(true);
      }
      if (!stopped && !current.signal.aborted && document.visibilityState === "visible") {
        timer = window.setTimeout(poll, nextDelay);
      }
    };

    pollRef.current = () => void poll();

    const onVisibility = () => {
      if (document.visibilityState === "visible") void poll();
      else window.clearTimeout(timer);
    };

    void poll();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const refresh = useCallback(() => {
    pollRef.current();
  }, []);

  // The hero and the episode row can start the same download.
  const [requests, setRequests] = useState<Requests>({});
  const inFlight = useRef(new Set<string>());
  const start = useCallback(async (slug: string, index?: number) => {
    const key = slug + ":" + (index ?? "");
    if (inFlight.current.has(key) || inFlight.current.has(slug + ":")) return;
    inFlight.current.add(key);
    setRequests(prev => ({ ...prev, [key]: "starting" }));
    try {
      const job = await api.exploreDownload({ slug, episode_idx: index });
      last.current = "";
      setActivity(prev => {
        const queue = prev?.explore_downloads;
        if (!prev || !queue || queue.active?.id === job.id || queue.queued.some(j => j.id === job.id)) return prev;
        const updated = job.status === "done" ? { ...queue, recent: [job, ...queue.recent] }
          : { ...queue, queued: [...queue.queued, job] };
        return { ...prev, explore_downloads: updated };
      });
      setRequests(prev => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      refresh();
    } catch {
      setRequests(prev => ({ ...prev, [key]: "failed" }));
    } finally {
      inFlight.current.delete(key);
    }
  }, [refresh]);

  return <ActivityContext value={{ activity, refresh, stale, requests, start }}>{children}</ActivityContext>;
}

/** The last activity answer, or null before the first one. */
export function useActivity(): ActivityResponse | null {
  return use(ActivityContext).activity;
}

/** Trigger an immediate refresh of /api/activity (e.g. after queueing a translation). */
export function useRefreshActivity(): () => void {
  return use(ActivityContext).refresh;
}

export function useActivityStatus() {
  return use(ActivityContext);
}
