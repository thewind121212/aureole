import { useCallback, useEffect, useRef, useState } from "react";
import { api, type FriendsOverview } from "@/api";
import { FRIENDS_CHANGED_EVENT } from "./roomHelpers";

/** Keep the badge, panel and invite lists current when a request is answered in the bell. */
export function useFriends(enabled = true) {
  const [overview, setOverview] = useState<FriendsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    try {
      const result = await api.listFriends(controller.signal);
      if (controller.signal.aborted) return;
      setOverview(result);
      setError(null);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    window.addEventListener(FRIENDS_CHANGED_EVENT, refresh);
    return () => {
      window.removeEventListener(FRIENDS_CHANGED_EVENT, refresh);
      active.current?.abort();
    };
  }, [enabled, refresh]);

  return { overview, error, refresh };
}
