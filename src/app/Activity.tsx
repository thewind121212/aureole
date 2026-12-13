import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api, type ActivityResponse } from "@/api";

/** Idle poll interval; tightens automatically while background work is active. */
const IDLE_POLL_MS = 15_000;
const ACTIVE_POLL_MS = 3_000;

interface ActivityContextValue {
  activity: ActivityResponse | null;
  stale: boolean;
  refresh: () => void;
}

const ActivityContext = createContext<ActivityContextValue>({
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
  const pollRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    let timer: number | undefined;
    let controller: AbortController | null = null;
    let last = "";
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
        if (!stopped && text !== last) {
          last = text;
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

  return <ActivityContext value={{ activity, refresh, stale }}>{children}</ActivityContext>;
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
