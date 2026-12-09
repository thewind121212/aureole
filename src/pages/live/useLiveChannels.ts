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
    const timer = window.setInterval(refresh, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    const timer = window.setInterval(() => setTick((n) => n + 1), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  const serverNow = state.data?.now;
  useEffect(() => {
    if (serverNow) setSkew(serverNow - Date.now() / 1000);
  }, [serverNow]);

  const now = Date.now() / 1000 + skew;
  return { ...state, now };
}
