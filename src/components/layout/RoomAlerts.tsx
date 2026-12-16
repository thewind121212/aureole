import { BellRing, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { api } from "@/api";
import { paths } from "@/app/paths";
import { newNotifications, notificationItems, type NotificationItem } from "@/pages/rooms/roomHelpers";
import styles from "./RoomAlerts.module.scss";

const POLL_MS = 20_000;
const TOAST_MS = 12_000;

/**
 * Room invites, friend requests and knocks on the user's rooms, checked about
 * every 20 seconds while the page is shown. Returns how many are waiting and the
 * newest one that appeared since the last check, for a toast.
 */
export function useRoomAlerts(signedIn: boolean) {
  const [count, setCount] = useState(0);
  const [fresh, setFresh] = useState<NotificationItem | null>(null);
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!signedIn) return;
    let controller: AbortController | null = null;
    const check = async () => {
      if (document.hidden) return;
      controller?.abort();
      const current = new AbortController();
      controller = current;
      try {
        const items = notificationItems(await api.getNotifications(current.signal));
        if (current.signal.aborted) return;
        const appeared = newNotifications(seen.current, items);
        seen.current = new Set(items.map((item) => item.key));
        setCount(items.length);
        if (appeared.length > 0) setFresh(appeared[0]!);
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
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", shown);
      controller?.abort();
    };
  }, [signedIn]);

  useEffect(() => {
    if (!fresh) return;
    const timer = window.setTimeout(() => setFresh(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [fresh]);

  return { count, fresh, dismiss: () => setFresh(null) };
}

export function RoomAlertToast({ item, onDismiss }: { item: NotificationItem; onDismiss: () => void }) {
  const { pathname } = useLocation();
  // Inside that very room the room's own panel already shows it.
  if (item.roomId && pathname.startsWith(paths.room(item.roomId))) return null;
  const to = item.roomId ? paths.room(item.roomId) : paths.rooms;
  const action = item.kind === "invite" ? "Join" : item.kind === "knock" ? "Open room" : "View";
  return (
    <aside className={styles.toast} role="status" data-testid="room-alert-toast">
      <BellRing aria-hidden />
      <Link to={to} onClick={onDismiss}>
        <span>{item.text}</span>
        <b>{action} →</b>
      </Link>
      <button type="button" onClick={onDismiss} aria-label="Dismiss notification">
        <X aria-hidden />
      </button>
    </aside>
  );
}
