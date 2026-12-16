import { useEffect, useMemo, useRef, useState } from "react";
import type { ActivityResponse, UserResponse } from "@/api";
import { useActivity } from "@/app/Activity";
import { filmKey, pending, useFilmSearches } from "@/app/FilmSearches";
import { useLanguage } from "@/app/Language";
import { paths } from "@/app/paths";
import { formatBytes } from "@/lib/format";
import {
  downloadGroupDetail,
  downloadGroupProgress,
  downloadGroupStatus,
  downloadTimeLeft,
  downloadTone,
  groupDownloads,
} from "@/lib/library";
import {
  formatEpisodeCode,
  hasChapterScanActivity,
  overallScanProgress,
  translateStageLabel,
} from "@/pages/queue/chapterScan";
import { Arrivals, isUnread, parseStore, remember, type Notice, type NoticeSource, type NoticeStore } from "./notices";
import type { RoomAlerts } from "./RoomAlerts";

/** Work still going on: listed under "Running now", counted on the bell, never "unread". */
export interface RunningJob {
  id: string;
  kind: "download" | "subtitles" | "picks" | "scan";
  title: string;
  detail: string;
  /** From 0 to 1; left out for work that is only waiting its turn. */
  progress?: number;
  /** Working, with no way to tell how far along. */
  indeterminate?: boolean;
  paused?: boolean;
  to: string;
  state?: unknown;
  /** Stops it from here: only a taste search can be. */
  cancel?: () => void;
}

const TOAST_MS = 12_000;

type Search = ReturnType<typeof useFilmSearches>["jobs"][number];
const picksId = (job: Search) => `picks:${filmKey(job.prompt, job.format)}:${job.started}`;

function readStore(key: string): NoticeStore | null {
  try {
    return parseStore(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function activityNotices(activity: ActivityResponse | null, vi: boolean): Notice[] {
  const list: Notice[] = [];
  for (const job of activity?.subtitle_translate?.recent ?? []) {
    const done = job.status === "done";
    list.push({
      id: `subs:${job.job_id}`,
      source: "activity",
      kind: "subtitles",
      failed: !done,
      title: done
        ? vi ? "Phụ đề tiếng Việt đã sẵn sàng" : "Vietnamese subtitles ready"
        : vi ? "Dịch phụ đề thất bại" : "Subtitle translation failed",
      detail: done ? job.title : `${job.title} · ${job.error ?? (vi ? "Lỗi" : "Failed")}`,
      to: done ? paths.watch(job.movie_id) : paths.status,
      action: done ? (vi ? "Xem" : "Watch") : vi ? "Chi tiết" : "Details",
      clearable: true,
    });
  }
  for (const job of activity?.explore_downloads?.recent ?? []) {
    // Cancelled by someone on purpose: nothing to tell.
    if (job.status === "cancelled") continue;
    const done = job.status === "done";
    list.push({
      id: `download:${job.id}`,
      source: "activity",
      kind: "download",
      failed: !done,
      title: done ? (vi ? "Đã lưu vào thư viện" : "Saved to your library") : vi ? "Tải xuống thất bại" : "Download failed",
      detail: done ? `${job.title} · ${formatBytes(job.bytes_written)}` : `${job.title} · ${job.error ?? job.status}`,
      to: done ? (job.kind === "movie" ? paths.movies : paths.shows) : paths.status,
      action: done ? (vi ? "Mở" : "Open") : vi ? "Chi tiết" : "Details",
      clearable: true,
    });
  }
  return list;
}

function runningJobs(activity: ActivityResponse | null, searches: ReturnType<typeof useFilmSearches>, owner: boolean, vi: boolean) {
  const list: RunningJob[] = [];
  const queued = vi ? "Đang chờ" : "Queued";

  for (const group of groupDownloads(activity?.downloads ?? [])) {
    const timeLeft = group.downloads.length === 1 ? downloadTimeLeft(group.lead, vi) : null;
    list.push({
      id: `library:${group.titleId}`,
      kind: "download",
      title: group.name,
      detail: [downloadGroupDetail(group), downloadGroupStatus(group), timeLeft].filter(Boolean).join(" · "),
      progress: downloadGroupProgress(group),
      paused: downloadTone(group.lead) === "stuck",
      to: paths.status,
    });
  }

  const direct = activity?.explore_downloads;
  if (direct?.active) {
    const job = direct.active;
    const episode = job.episode_total > 1 ? `${job.episode_label} (${job.episode_done + 1}/${job.episode_total})` : job.episode_label;
    list.push({
      id: `direct:${job.id}`,
      kind: "download",
      title: job.title,
      detail: [episode, job.bytes_written > 0 && formatBytes(job.bytes_written)].filter(Boolean).join(" · "),
      progress: job.progress,
      to: paths.status,
    });
  }
  for (const job of direct?.queued ?? []) {
    list.push({ id: `direct:${job.id}`, kind: "download", title: job.title, detail: queued, to: paths.status });
  }

  const translate = activity?.subtitle_translate;
  if (translate?.active) {
    const job = translate.active;
    list.push({
      id: `subs:${job.job_id}`,
      kind: "subtitles",
      title: job.title,
      detail: translateStageLabel(job.stage, job.progress_text),
      progress: job.progress,
      to: paths.status,
    });
  }
  for (const job of translate?.queue ?? []) {
    list.push({
      id: `subs:${job.job_id}`,
      kind: "subtitles",
      title: job.title,
      detail: vi ? "Chờ dịch phụ đề" : "Queued for translation",
      to: paths.status,
    });
  }

  for (const job of searches.jobs.filter(pending)) {
    list.push({
      id: `picks:${filmKey(job.prompt, job.format)}`,
      kind: "picks",
      title: job.prompt,
      detail: vi ? "Đang tìm phim theo gu…" : "Finding picks…",
      indeterminate: true,
      to: paths.tasteSearch,
      state: { owner: searches.owner, prompt: job.prompt, format: job.format },
      cancel: () => searches.dismiss(job),
    });
  }

  // Server upkeep: only the owner is shown it.
  const scan = activity?.chapter_scan;
  if (owner && hasChapterScanActivity(scan)) {
    const paused = scan.paused_for_playback || scan.phase === "paused";
    const current = scan.active ?? scan.queue[0];
    const where = current ? `${current.show} ${formatEpisodeCode(current.season, current.episode)}` : null;
    list.push({
      id: "scan",
      kind: "scan",
      title: vi ? "Quét intro và credits" : "Intro & credits scan",
      detail: paused
        ? vi ? "Tạm dừng khi đang phát video" : "Paused while something plays"
        : [`${scan.completed_episodes} / ${scan.total_episodes} ${vi ? "tập" : "episodes"}`, where].filter(Boolean).join(" · "),
      progress: overallScanProgress(scan) / 100,
      paused,
      to: paths.status,
    });
  }
  return list;
}

/**
 * Everything the bell shows: notices (room requests, picks, finished or failed
 * jobs) with what this browser has seen of them, the work still running, and
 * the newest notice to toast.
 */
export function useNotifications(user: UserResponse, rooms: RoomAlerts) {
  const vi = useLanguage().language === "vi";
  const activity = useActivity();
  const searches = useFilmSearches();
  const owner = user.role === "super_admin";

  const storageKey = `aureole.notices.${user.id}`;
  const [store, setStore] = useState<NoticeStore | null>(() => readStore(storageKey));

  useEffect(() => {
    if (!store) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(store));
    } catch {
      // Private browsing can disable storage: read state lasts for this visit.
    }
  }, [store, storageKey]);

  const all = useMemo(() => {
    const list: Notice[] = rooms.items.map((item) => ({
      id: `room:${item.key}`,
      source: "rooms",
      kind: item.kind,
      title: item.text,
      detail:
        item.kind === "invite"
          ? vi ? "Lời mời vào phòng" : "Room invite"
          : item.kind === "friend"
            ? vi ? "Lời mời kết bạn" : "Friend request"
            : vi ? "Đang chờ vào phòng" : "Waiting to join",
      to: item.roomId ? paths.room(item.roomId) : `${paths.rooms}?friends=1`,
      friendRequest: item.friendRequest,
      action:
        item.kind === "invite" ? (vi ? "Vào phòng" : "Join") : item.kind === "knock" ? (vi ? "Mở phòng" : "Open room") : vi ? "Xem" : "View",
      clearable: false,
      roomId: item.roomId,
    }));
    for (const job of searches.jobs) {
      if (pending(job)) continue;
      const ready = job.result?.status === "ready";
      list.push({
        id: picksId(job),
        source: "picks",
        kind: "picks",
        failed: !ready,
        title: ready ? (vi ? "Gợi ý đã sẵn sàng" : "Your picks are ready") : vi ? "Chưa lấy được gợi ý" : "Search failed",
        detail: job.prompt,
        to: paths.tasteSearch,
        state: { owner: searches.owner, prompt: job.prompt, format: job.format },
        action: ready ? (vi ? "Xem kết quả" : "View results") : vi ? "Chi tiết" : "Details",
        read: !job.unread,
        clearable: true,
      });
    }
    list.push(...activityNotices(activity, vi));
    return list;
  }, [rooms.items, searches.jobs, searches.owner, activity, vi]);

  const seen = useMemo(() => new Set(store?.seen), [store]);
  const notices = useMemo(() => {
    const cleared = new Set(store?.cleared);
    const shown = all.filter((notice) => !cleared.has(notice.id));
    // Unread first; each source keeps its own order (newest first from the server).
    const unread = (notice: Notice) => isUnread(notice, store, seen);
    return [...shown.filter(unread), ...shown.filter((notice) => !unread(notice))];
  }, [all, store, seen]);
  const unread = useMemo(() => notices.filter((notice) => isUnread(notice, store, seen)), [notices, store, seen]);
  const running = useMemo(() => runningJobs(activity, searches, owner, vi), [activity, searches, owner, vi]);

  // The first visit from this browser: what the server already finished is old news.
  useEffect(() => {
    if (store || !activity) return;
    setStore({ seen: all.filter((notice) => notice.source === "activity").map((notice) => notice.id), cleared: [] });
  }, [store, activity, all]);

  const [toast, setToast] = useState<Notice | null>(null);
  const arrivals = useRef(new Arrivals());
  useEffect(() => {
    const answered: NoticeSource[] = ["picks"];
    if (activity) answered.push("activity");
    if (rooms.loaded) answered.push("rooms");
    const fresh = arrivals.current.take(notices, answered).find((notice) => isUnread(notice, store, seen));
    if (fresh) setToast(fresh);
  }, [notices, activity, rooms.loaded, store, seen]);
  // Its result deleted (a search removed from history) or cleared: the toast goes too.
  const shownToast = toast && notices.some((notice) => notice.id === toast.id) ? toast : null;

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  /**
   * Takes notices out of the bell. A picks notice is the search's result, so it
   * deletes the search, as removing it on the Status page does.
   */
  function drop(list: readonly Notice[]) {
    for (const job of searches.jobs) {
      if (list.some((notice) => notice.id === picksId(job))) searches.dismiss(job);
    }
    const ids = list.filter((notice) => notice.source !== "picks").map((notice) => notice.id);
    if (ids.length) update((s) => ({ seen: remember(s.seen, ids), cleared: remember(s.cleared, ids) }));
  }

  function update(change: (store: NoticeStore) => NoticeStore) {
    setStore((current) => {
      const base = current ?? { seen: [], cleared: [] };
      const next = change(base);
      return next.seen === base.seen && next.cleared === base.cleared && current ? current : next;
    });
  }

  return {
    notices,
    unread,
    running,
    /** What the bell's number counts. */
    count: unread.length + running.length,
    toast: shownToast,
    dismissToast: () => setToast(null),
    markSeen: (ids: Iterable<string>) => update((s) => ({ ...s, seen: remember(s.seen, ids) })),
    /** One notice; a room request can't be removed: it is answered in Rooms. */
    remove: (notice: Notice) => drop([notice]),
    /** Every finished one. */
    clear: () => drop(notices.filter((notice) => notice.clearable)),
  };
}

export type Notifications = ReturnType<typeof useNotifications>;
