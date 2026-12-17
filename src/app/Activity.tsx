import { createContext, use, useEffect, useState, type ReactNode } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { api, type ActivityResponse } from "@/api";
import { createActivityStore, type ActivityDeps, type ActivityState, type ActivityStore } from "./activityStore";

const browser: ActivityDeps = {
  getActivity: (signal) => api.getActivity(signal),
  exploreDownload: (payload) => api.exploreDownload(payload),
  setTimeout: (run, ms) => window.setTimeout(run, ms),
  clearTimeout: (id) => window.clearTimeout(id),
  visible: () => document.visibilityState === "visible",
  onVisibilityChange: (listener) => {
    document.addEventListener("visibilitychange", listener);
    return () => document.removeEventListener("visibilitychange", listener);
  },
};

type ActivityContextValue = Pick<ActivityStore, "store" | "refresh" | "startDownload">;

// Outside a provider, as for a link guest, there is no activity and nothing to start.
const ActivityContext = createContext<ActivityContextValue>({
  store: createStore<ActivityState>()(() => ({ activity: null, stale: false, requests: {} })),
  refresh: () => undefined,
  startDownload: async () => {},
});

/**
 * Polls GET /api/activity for everything inside it. It sits under RequireAccount's
 * per-account key, so each account gets a fresh store and never sees the last one's answer.
 */
export function ActivityProvider({ children }: { children: ReactNode }) {
  const [activity] = useState(() => createActivityStore(browser));
  useEffect(() => activity.poll(), [activity]);
  return <ActivityContext value={activity}>{children}</ActivityContext>;
}

/** The last activity answer, or null before the first one. */
export function useActivity(): ActivityResponse | null {
  return useStore(use(ActivityContext).store, (state) => state.activity);
}

/** Trigger an immediate refresh of /api/activity (e.g. after queueing a translation). */
export function useRefreshActivity(): () => void {
  return use(ActivityContext).refresh;
}

export function useActivityStatus() {
  const { store, refresh, startDownload } = use(ActivityContext);
  const activity = useStore(store, (state) => state.activity);
  const stale = useStore(store, (state) => state.stale);
  const requests = useStore(store, (state) => state.requests);
  return { activity, stale, requests, start: startDownload, refresh };
}
