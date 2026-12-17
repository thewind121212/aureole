import { streamKey as key } from "@/lib/series";
import Hls, { Events, M3U8Parser } from "hls.js";
import { api, type MaxQuality, type ProgressResponse } from "@/api";
import type { LibraryItem } from "@/lib/library";
import { maxHeight } from "@/app/permissions";
import type { Phase } from "./playback";
import type { QualityPreset } from "./playerPrefs";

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

type Variant = { width?: number; height?: number; bitrate: number };

function lines(level: Pick<Variant, "width" | "height">): number {
  return Math.max(level.height ?? 0, Math.round(((level.width ?? 0) * 9) / 16));
}

// Match by resolution, not playlist order or bitrate. For a missing tier,
// prefer the nearest smaller picture. A single-size source may have no choice.
function preferredLevel(variants: Variant[], quality: QualityPreset): number {
  if (quality === "auto") return -1;
  const target = quality === "original" ? Infinity : Number.parseInt(quality, 10);
  const sorted = variants.map((variant, index) => ({ index, height: lines(variant), bitrate: variant.bitrate }))
    .filter((v) => v.height > 0)
    .sort((a, b) => b.height - a.height || b.bitrate - a.bitrate);
  return (sorted.find((v) => v.height <= target) ?? sorted.at(-1))?.index ?? -1;
}

type StreamOptions = {
  quality: QualityPreset;
  maxQuality: MaxQuality;
  phase: (p: Phase) => void;
  levels: (options: StreamLevel[]) => void;
  selected: (level: number) => void;
  saved: (at: number) => void;
};

// RoPhim supplies a browser-playable playlist. No local session or download job.
export function streamPlayback(
  video: HTMLVideoElement,
  item: LibraryItem,
  url: string,
  user: number | undefined,
  start: number,
  options: StreamOptions,
) {
  const { phase, levels, selected, saved } = options;
  let { quality, maxQuality } = options;
  const external = item.explore!;
  let hls: Hls | null = null;
  let controller = new AbortController();
  let position = start;
  let lastSave = 0;
  let currentUrl = url;
  let manual: number | null = null;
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
  function unavailable() {
    dispose();
    phase({ kind: "failed", message: "No stream fits your quality limit." });
  }

  // Native HLS has no level cap API. When a choice or cap applies, give
  // Safari the matching rendition instead of the unrestricted master.
  async function nativeSource(src: string, signal: AbortSignal) {
    if (quality === "auto" && maxQuality === "original") return src;
    const response = await fetch(src, { signal });
    if (!response.ok) throw new Error("Stream unavailable");
    const body = await response.text();
    if (M3U8Parser.isMediaPlaylist(body)) return src;
    const variants = M3U8Parser.parseMasterPlaylist(body, response.url).levels;
    const allowed = variants.filter((v) => lines(v) <= maxHeight(maxQuality));
    if (quality === "auto" && allowed.length === variants.length) return src;
    const index = preferredLevel(allowed, quality === "auto" ? "original" : quality);
    return (allowed[index] ?? allowed[0])?.url;
  }

  function attach(src: string, autoplay = true) {
    currentUrl = src;
    const signal = controller.signal;
    // Some playlists omit RESOLUTION. Check the actual decoded dimensions too.
    const oversized = () => lines({ width: video.videoWidth, height: video.videoHeight }) > maxHeight(maxQuality);
    video.addEventListener("resize", () => { if (oversized()) unavailable(); }, { signal });
    video.addEventListener(
      "loadedmetadata",
      () => {
        if (oversized()) return unavailable();
        if (position > 0 && position < video.duration) video.currentTime = position;
        phase({ kind: "playing" });
        if (autoplay) void video.play().catch(() => undefined);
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
      const player = new Hls({ autoStartLoad: false, startPosition: position, maxBufferLength: 30, backBufferLength: 30 });
      hls = player;
      player.on(Events.MANIFEST_PARSED, () => {
        // Remove disallowed variants before the first fragment, so Auto,
        // manual changes and HLS error recovery all see the same choices.
        const limit = maxHeight(maxQuality);
        if (!player.levels.some((v) => lines(v) <= limit)) return unavailable();
        for (let i = player.levels.length - 1; i >= 0; i--) {
          if (lines(player.levels[i]!) > limit) player.removeLevel(i);
        }
        const choices = player.levels.map((level, value) => {
          const height = lines(level);
          const label = height
            ? height >= 2000
              ? "4K"
              : height >= 1000
                ? "1080p"
                : height >= 680
                  ? "720p"
                  : height >= 460
                    ? "480p"
                    : `${height}p`
            : "Stream " + (value + 1);
          const detail = level.bitrate > 0 ? Math.round(level.bitrate / 1000) + " kbps" : "Adaptive HLS";
          return { value, label, shortLabel: label, detail };
        });
        levels([automatic, ...choices.reverse()]);
        const index = manual !== null && manual < choices.length ? manual : preferredLevel(player.levels, quality);
        selected(index);
        player.startLevel = index;
        player.loadLevel = index;
        player.startLoad(position);
      });
      player.on(Events.ERROR, (_, error) => {
        if (error.fatal) fail();
      });
      player.attachMedia(video);
      player.loadSource(src);
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.addEventListener("error", fail, { signal });
      void nativeSource(src, signal).then((source) => {
        if (signal.aborted) return;
        if (!source) return unavailable();
        video.src = source;
      }).catch(() => { if (!signal.aborted) fail(); });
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
      if (!hls || level < -1 || level >= hls.levels.length) return;
      manual = level;
      selected(level);
      hls.currentLevel = level;
    },
    configure(preset: QualityPreset, limit: MaxQuality) {
      if (quality === preset && maxQuality === limit) return;
      const autoplay = !video.paused || !video.readyState;
      dispose();
      quality = preset;
      maxQuality = limit;
      manual = null;
      selected(-1);
      levels([automatic]);
      phase({ kind: "starting" });
      controller = new AbortController();
      attach(currentUrl, autoplay);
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
