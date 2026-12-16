/**
 * Small, pure rules behind the Watch Room UI, kept free of DOM and React so they
 * can be unit-tested.
 */

import type { RoomNotifications, UserId } from "@/api/types";

/**
 * Whether a playback change came from this very tab. Another tab or device of the
 * same account is someone else here and must be followed, so tabs are told apart
 * by connection; only a server without connection ids falls back to the account.
 */
export function isOwnEcho(
  actorConnectionId: number | null | undefined,
  myConnectionId: number | null,
  actorUserId: UserId,
  myUserId: UserId | null | undefined,
): boolean {
  if (actorConnectionId != null && myConnectionId != null) return actorConnectionId === myConnectionId;
  return actorUserId === myUserId;
}

/** A ping with no pong for this long means the socket is open but dead. */
export const PONG_TIMEOUT_MS = 10_000;

/** Detects a socket that still looks open but no longer delivers anything. */
export class PongWatchdog {
  private awaitingSinceMs: number | null = null;

  notePing(nowMs: number): void {
    if (this.awaitingSinceMs === null) this.awaitingSinceMs = nowMs;
  }

  notePong(): void {
    this.awaitingSinceMs = null;
  }

  isDead(nowMs: number): boolean {
    return this.awaitingSinceMs !== null && nowMs - this.awaitingSinceMs >= PONG_TIMEOUT_MS;
  }

  reset(): void {
    this.awaitingSinceMs = null;
  }
}

/** A chat line the server has not echoed back within this is treated as lost. */
export const CHAT_ECHO_TIMEOUT_MS = 6_000;

/** Chat lines sent but not yet echoed; lost ones go back into the input box. */
export class PendingChat {
  private pending: { text: string; sentAtMs: number }[] = [];

  sent(text: string, nowMs: number): void {
    this.pending.push({ text, sentAtMs: nowMs });
  }

  confirmed(text: string): void {
    const index = this.pending.findIndex((line) => line.text === text);
    if (index >= 0) this.pending.splice(index, 1);
  }

  takeExpired(nowMs: number): string[] {
    const expired = this.pending.filter((line) => nowMs - line.sentAtMs >= CHAT_ECHO_TIMEOUT_MS);
    this.pending = this.pending.filter((line) => nowMs - line.sentAtMs < CHAT_ECHO_TIMEOUT_MS);
    return expired.map((line) => line.text);
  }

  takeAll(): string[] {
    const all = this.pending.map((line) => line.text);
    this.pending = [];
    return all;
  }
}

/**
 * Pauses that happen while the page is hidden, or right after it comes back
 * (iOS may deliver the lock-screen pause late), are the browser's, not the user's:
 * they must never pause the room for everyone.
 */
export function isSystemPause(hidden: boolean, msSinceVisible: number): boolean {
  return hidden || msSinceVisible < 1_500;
}

export type RoomTap = "play_locally" | "command";

/**
 * A member taps play/pause. If the room is playing but their own video is stuck
 * (autoplay blocked, Low Power Mode, back from the lock screen), the tap starts it
 * locally at the room's spot: sending "play" would drag everyone back to where this
 * video got stuck. Anything else is a room command, which needs playback control.
 * A finished video is never "stuck": play on it means watch again.
 */
export function tapInRoom(roomPlaying: boolean, videoPaused: boolean, videoEnded = false): RoomTap {
  return roomPlaying && videoPaused && !videoEnded ? "play_locally" : "command";
}

/**
 * Only a blocked autoplay earns the muted retry. An interrupted play() (a seek
 * reloading the stream rejects it with AbortError) must not silence the viewer.
 */
export function isAutoplayBlocked(error: unknown): boolean {
  return (error as { name?: unknown } | null)?.name === "NotAllowedError";
}

export const FULLSCREEN_HINT_KEY = "aureole.room.fullscreenHint";

/** One-time note before a phone's own full-screen player, where room controls don't show. */
export function shouldShowFullscreenHint(storage: Pick<Storage, "getItem">, canControl: boolean): boolean {
  if (canControl) return false;
  try {
    return storage.getItem(FULLSCREEN_HINT_KEY) !== "1";
  } catch {
    return false;
  }
}

export function markFullscreenHintShown(storage: Pick<Storage, "setItem">): void {
  try {
    storage.setItem(FULLSCREEN_HINT_KEY, "1");
  } catch {
    // Private mode: the hint may show again; harmless.
  }
}

/** Whether a scrolled list shows its last lines (so new ones may scroll into view). */
export function isNearBottom(
  el: { scrollTop: number; clientHeight: number; scrollHeight: number },
  thresholdPx = 80,
): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= thresholdPx;
}

export interface NotificationItem {
  key: string;
  kind: "invite" | "friend" | "knock";
  text: string;
  roomId?: string;
}

export function notificationItems(n: RoomNotifications): NotificationItem[] {
  return [
    ...n.room_invites.map((invite) => ({
      key: `invite:${invite.room_id}`,
      kind: "invite" as const,
      text: `${invite.host_name} invited you to ${invite.room_name}`,
      roomId: invite.room_id,
    })),
    ...n.friend_requests.map((request) => ({
      key: `friend:${request.user_id}`,
      kind: "friend" as const,
      text: `${request.username} sent you a friend request`,
    })),
    ...n.knocks.map((knock) => ({
      key: `knock:${knock.room_id}:${knock.user_id}`,
      kind: "knock" as const,
      text: `${knock.username} is knocking on ${knock.room_name}`,
      roomId: knock.room_id,
    })),
  ];
}

/** Items that appeared since `seen` (none on the first check, so a reload never toasts). */
export function newNotifications(seen: ReadonlySet<string> | null, items: NotificationItem[]): NotificationItem[] {
  if (seen === null) return [];
  return items.filter((item) => !seen.has(item.key));
}
