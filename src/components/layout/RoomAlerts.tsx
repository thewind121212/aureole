import { useEffect, useState } from "react";
import { useLanguage } from "@/app/Language";
import { api } from "@/api";
import { FRIENDS_CHANGED_EVENT, notificationItems, type NotificationItem } from "@/pages/rooms/roomHelpers";

const POLL_MS = 20_000;

export interface RoomAlerts {
  items: NotificationItem[];
  /** False until the first check answers: what it finds then was already waiting. */
  loaded: boolean;
}

/**
 * Room invites, friend requests and knocks on the user's rooms, checked about
 * every 20 seconds while the page is shown.
 */
export function useRoomAlerts(signedIn: boolean): RoomAlerts {
  const vi = useLanguage().language === "vi";
  const [alerts, setAlerts] = useState<RoomAlerts>({ items: [], loaded: false });

  useEffect(() => {
    if (!signedIn) return;
    let controller: AbortController | null = null;
    let last = "";
    const check = async () => {
      if (document.hidden) return;
      controller?.abort();
      const current = new AbortController();
      controller = current;
      try {
        const items = notificationItems(await api.getNotifications(current.signal), vi);
        if (current.signal.aborted) return;
        // Same answer as last time: keep the same object so nothing re-renders.
        const text = JSON.stringify(items);
        if (text === last) return;
        last = text;
        setAlerts({ items, loaded: true });
      } catch {
        // Offline or signed out: the next check tries again.
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), POLL_MS);
    const shown = () => {
      if (!document.hidden) void check();
    };
    document.addEventListener("visibilitychange", shown);
    window.addEventListener(FRIENDS_CHANGED_EVENT, check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", shown);
      window.removeEventListener(FRIENDS_CHANGED_EVENT, check);
      controller?.abort();
    };
  }, [signedIn, vi]);

  return alerts;
}
