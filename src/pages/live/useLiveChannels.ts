import { useEffect, useState } from "react";
import { api } from "@/api";
import { useAsync } from "@/hooks/useAsync";

/** What is on changes every few minutes; a quiet reload keeps it current. */
const REFRESH_MS = 60_000;
const TICK_MS = 15_000;

/**
 * The channel list, reloaded quietly every minute, and the server's clock
 * ticking along so progress bars move between reloads.
 */
export function useLiveChannels() {
  const state = useAsync((signal) => api.liveChannels(signal), []);
  const { refresh } = state;
  const [skew, setSkew] = useState(0);
  const [, setTick] = useState(0);

  useEffect(() => {
    let timer: number | undefined;
    let tick: number | undefined;
    const schedule = () => {
      window.clearInterval(timer);
      window.clearInterval(tick);
      if (document.hidden) return;
      timer = window.setInterval(refresh, REFRESH_MS);
      tick = window.setInterval(() => setTick((n) => n + 1), TICK_MS);
    };
    const visibilityChanged = () => {
      schedule();
      if (!document.hidden) refresh();
    };
    schedule();
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, [refresh]);

  const serverNow = state.data?.now;
  useEffect(() => {
    if (serverNow) setSkew(serverNow - Date.now() / 1000);
  }, [serverNow]);

  const now = Date.now() / 1000 + skew;
  return { ...state, now };
}
