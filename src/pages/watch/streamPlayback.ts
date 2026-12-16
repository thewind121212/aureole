import { streamKey as key } from "@/lib/series";
import Hls, { Events } from "hls.js";
import { api, type ProgressResponse } from "@/api";
import type { LibraryItem } from "@/lib/library";
import type { Phase } from "./playback";

export function readStreamProgress(items: LibraryItem[], user?: number) {
  const map = new Map<string, ProgressResponse>();
  for (const item of items) {
    try {
      const saved = JSON.parse(localStorage.getItem(key(item.id, user)) ?? "null");
      if (saved?.movie_id === item.id && Number.isFinite(saved.resume_secs)) map.set(item.id, saved);
    } catch {
      /* Storage may be disabled. */
    }
  }
  return map;
}

export type StreamLevel = { value: number; label: string; shortLabel: string; detail: string };
export const automatic: StreamLevel = { value: -1, label: "Auto", shortLabel: "Auto", detail: "Managed by the stream" };

// RoPhim supplies a browser-playable playlist. No local session or download job.
export function streamPlayback(
  video: HTMLVideoElement,
  item: LibraryItem,
  url: string,
  user: number | undefined,
  start: number,
  phase: (p: Phase) => void,
  levels: (options: StreamLevel[]) => void,
  saved: (at: number) => void,
) {
  const external = item.explore!;
  let hls: Hls | null = null;
  let controller = new AbortController();
  let position = start;
  let lastSave = 0;
  let selected = -1;
  function save() {
    if (!Number.isFinite(video.duration) || !video.duration || !video.currentTime) return;
    position = video.currentTime;
    const finished = video.ended || position >= video.duration * 0.95;
    const progress: ProgressResponse = {
      movie_id: item.id,
      position_secs: position,
      duration_secs: video.duration,
      resume_secs: finished ? 0 : Math.max(0, position - 5),
      finished,
      audio_track: null,
      subtitle_track: null,
      updated_at: Math.floor(Date.now() / 1000),
    };
    try {
      localStorage.setItem(key(item.id, user), JSON.stringify({ ...progress, episode_count: external.count }));
      saved(position);
    } catch {
      /* Optional browser progress. */
    }
    lastSave = Date.now();
  }
  function fail() {
    phase({ kind: "failed", message: "The RoPhim stream could not be loaded. Try again." });
  }
  function attach(src: string) {
    const signal = controller.signal;
    video.addEventListener(
      "loadedmetadata",
      () => {
        if (position > 0 && position < video.duration) video.currentTime = position;
        phase({ kind: "playing" });
        void video.play().catch(() => undefined);
      },
      { once: true, signal },
    );
    video.addEventListener(
      "timeupdate",
      () => {
        if (Date.now() - lastSave > 10000) save();
      },
      { signal },
    );
    for (const event of ["pause", "ended"]) video.addEventListener(event, save, { signal });
    window.addEventListener("pagehide", save, { signal });
    if (Hls.isSupported()) {
      const player = new Hls({ startPosition: position, maxBufferLength: 30, backBufferLength: 30 });
      hls = player;
      player.on(Events.MANIFEST_PARSED, () => {
        const options = player.levels.map((level, value) => {
          const lines =
            level.width && level.height
              ? Math.max(level.height, Math.round((level.width * 9) / 16))
              : level.height;
          const label = lines
            ? lines >= 2000
              ? "4K"
              : lines >= 1000
                ? "1080p"
                : lines >= 680
                  ? "720p"
                  : lines >= 460
                    ? "480p"
                    : `${lines}p`
            : "Stream " + (value + 1);
          const detail = level.bitrate > 0 ? Math.round(level.bitrate / 1000) + " kbps" : "Adaptive HLS";
          return { value, label, shortLabel: label, detail };
        });
        levels([automatic, ...options.reverse()]);
        if (selected >= 0 && selected < player.levels.length) player.currentLevel = selected;
      });
      player.on(Events.ERROR, (_, error) => {
        if (error.fatal) fail();
      });
      player.attachMedia(video);
      player.loadSource(src);
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.addEventListener("error", fail, { signal });
      video.src = src;
    } else fail();
  }
  function dispose() {
    save();
    controller.abort();
    hls?.destroy();
    hls = null;
    video.removeAttribute("src");
    video.load();
  }
  attach(url);
  return {
    dispose,
    select(level: number) {
      selected = level;
      if (hls) hls.currentLevel = level;
    },
    retry() {
      dispose();
      phase({ kind: "starting" });
      controller = new AbortController();
      const { signal } = controller;
      api
        .exploreStream(external.slug, external.index, signal)
        .then((data) => {
          if (!signal.aborted) attach(data.url);
        })
        .catch(() => {
          if (!signal.aborted) fail();
        });
    },
  };
}
