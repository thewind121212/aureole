import type { FriendRequestView } from "@/api/types";

/**
 * The bell's model, kept free of React and of path aliases so `node --test` can
 * load it. A notice is something that happened (an invite, picks ready, a
 * translation done or failed); work still running is listed apart and never
 * becomes "unread".
 */

export type NoticeKind = "invite" | "friend" | "knock" | "picks" | "subtitles" | "download";
/** Where a notice comes from: each answers on its own schedule. */
export type NoticeSource = "rooms" | "activity" | "picks";

export interface Notice {
  /** Stable across polls and reloads: read state is kept by it. */
  id: string;
  source: NoticeSource;
  kind: NoticeKind;
  failed?: boolean;
  title: string;
  detail?: string;
  to: string;
  state?: unknown;
  action: string;
  /** Already read where it came from, e.g. picks opened on the results page. */
  read?: boolean;
  /** Finished work can be cleared; a room request stays until it is answered in Rooms. */
  clearable: boolean;
  /** The watch room it is about: no toast while inside that room. */
  roomId?: string;
  friendRequest?: FriendRequestView;
}

/** What this browser remembers per account: notices seen in the bell, and those cleared from it. */
export interface NoticeStore {
  readonly seen: readonly string[];
  readonly cleared: readonly string[];
}

/** Old ids drop off first; finished jobs leave the server's recent lists long before this. */
export const MAX_REMEMBERED = 300;

export function parseStore(raw: string | null): NoticeStore | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    const { seen, cleared } = value as Record<string, unknown>;
    if (!Array.isArray(seen) || !Array.isArray(cleared)) return null;
    const ids = (list: unknown[]) => list.filter((id): id is string => typeof id === "string").slice(-MAX_REMEMBERED);
    return { seen: ids(seen), cleared: ids(cleared) };
  } catch {
    return null;
  }
}

/** `list` with `ids` added at the end, oldest dropped past the cap; the same array when nothing is new. */
export function remember(list: readonly string[], ids: Iterable<string>): readonly string[] {
  const have = new Set(list);
  const added = [...new Set(ids)].filter((id) => !have.has(id));
  if (added.length === 0) return list;
  return [...list, ...added].slice(-MAX_REMEMBERED);
}

/**
 * Whether a notice still counts on the bell. With no store yet (a first visit
 * from this browser) the server's finished-job lists are old news, so they
 * start read; room requests and picks still count.
 */
export function isUnread(notice: Notice, store: NoticeStore | null, seen: ReadonlySet<string>): boolean {
  if (notice.read || seen.has(notice.id)) return false;
  return store !== null || notice.source !== "activity";
}

/**
 * Picks out notices that appeared since the last call, for a toast. Whatever a
 * source shows on its first answer was there before the page opened, so a
 * source starts toasting only after it has answered once: a reload never toasts.
 */
export class Arrivals {
  private known = new Set<string>();
  private settled = new Set<NoticeSource>();

  take(notices: readonly Notice[], answered: Iterable<NoticeSource>): Notice[] {
    const appeared: Notice[] = [];
    for (const notice of notices) {
      if (this.known.has(notice.id)) continue;
      this.known.add(notice.id);
      if (this.settled.has(notice.source)) appeared.push(notice);
    }
    for (const source of answered) this.settled.add(source);
    return appeared;
  }
}
