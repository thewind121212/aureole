import { createContext, use, useEffect, useState, type ReactNode } from "react";
import { api, type ActivityResponse } from "@/api";

/** The server checks HolyArrs on its own clock; this only reads its last answer. */
const POLL_MS = 15_000;

const ActivityContext = createContext<ActivityResponse | null>(null);

/**
 * What HolyArrs is downloading and the library's revision, from GET
 * /api/activity. It is asked again while the tab is open and at once when the
 * tab comes back, so new episodes appear without a reload.
 */
export function ActivityProvider({ children }: { children: ReactNode }) {
  const [activity, setActivity] = useState<ActivityResponse | null>(null);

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
      try {
        const next = await api.getActivity(current.signal);
        // Most answers are the same as the last one; skipping them keeps
        // the pages from drawing again for nothing.
        const text = JSON.stringify(next);
        if (!stopped && text !== last) {
          last = text;
          setActivity(next);
        }
      } catch {
        // Keep the last answer; the next poll tries again.
      }
      if (!stopped && !current.signal.aborted && document.visibilityState === "visible") {
        timer = window.setTimeout(poll, POLL_MS);
      }
    };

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

  return <ActivityContext value={activity}>{children}</ActivityContext>;
}

/** The last activity answer, or null before the first one. */
export function useActivity(): ActivityResponse | null {
  return use(ActivityContext);
}
