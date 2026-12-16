import { isIPhone, useIPhoneBackground } from "@/components/player/iphone";
import type Hls from "hls.js";
import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { api, type TrailerItem, type TrailerResponse } from "@/api";
import { cx } from "@/lib/cx";
import styles from "./BannerTrailer.module.scss";

export interface BannerTrailerHandle {
  togglePlay: () => void;
  setPaused: (paused: boolean) => void;
  seekTo: (seconds: number) => void;
  seekBy: (delta: number) => void;
  setQuality: (height: number | null) => void;
}

export interface TrailerPlaybackState {
  currentTime: number;
  duration: number;
  buffered: number;
  paused: boolean;
}

export interface TrailerQualityOption {
  height: number;
  label: string;
  levelIndex: number;
}

export interface TrailerQualityState {
  options: TrailerQualityOption[];
  selectedHeight: number | null;
  activeHeight: number | null;
}

interface BannerTrailerProps {
  titleId: number | string;
  fallbackKey?: string | null;
  selectedKey?: string | null;
  active: boolean;
  manual?: boolean;
  expanded?: boolean;
  muted: boolean;
  volume: number;
  controlRef?: MutableRefObject<BannerTrailerHandle | null>;
  onProgress?: (state: TrailerPlaybackState) => void;
  onQuality?: (state: TrailerQualityState) => void;
  onAutoplayMuted?: () => void;
  onAlternateError?: (key: string) => void;
  onReady?: () => void;
  onUnavailable?: () => void;
}

function qualityLabel(height: number) {
  if (height >= 2160) return "4K";
  if (height >= 1440) return "1440p";
  return `${height}p`;
}

function codecRank(codecs?: string) {
  const c = (codecs ?? "").toLowerCase();
  if (c.includes("avc1")) return 0;
  if (c.includes("hvc1") || c.includes("hev1")) return 1;
  if (c.includes("vp09") || c.includes("vp9")) return 2;
  return 3;
}

/** Deduplicate HLS levels by height, picking the cleanest fast-decode stream (avc1 + highest bitrate) for each tier. */
function buildQualityOptions(hls: Hls): TrailerQualityOption[] {
  const bestByHeight = new Map<number, { index: number; rank: number; bitrate: number }>();
  hls.levels.forEach((level, index) => {
    const height = level.height;
    if (!height || height < 144) return;
    const rank = codecRank(level.videoCodec || level.attrs?.CODECS);
    const bitrate = level.bitrate || 0;
    const prev = bestByHeight.get(height);
    if (!prev || rank < prev.rank || (rank === prev.rank && bitrate > prev.bitrate)) {
      bestByHeight.set(height, { index, rank, bitrate });
    }
  });
  return [...bestByHeight.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([height, info]) => ({ height, label: qualityLabel(height), levelIndex: info.index }));
}

function pickPreferredLevel(options: readonly TrailerQualityOption[], expanded: boolean, selectedHeight: number | null): number {
  if (options.length === 0) return -1;
  if (selectedHeight !== null) {
    const exact = options.find((o) => o.height === selectedHeight);
    if (exact) return exact.levelIndex;
  }
  if (expanded) return options[0]!.levelIndex;
  // Default to crisp 1080p (universal hardware decode + instant start), falling back to highest available.
  const fhd = options.find((o) => o.height <= 1152 && o.height >= 900);
  return (fhd ?? options[0]!).levelIndex;
}

function selectOriginalAudio(hls: Hls) {
  const tracks = hls.audioTracks;
  if (!tracks || tracks.length < 2) return;
  const original = tracks.findIndex((t) => /original/i.test(t.name || ""));
  if (original >= 0 && hls.audioTrack !== original) {
    hls.audioTrack = original;
  }
}

let hlsModulePromise: Promise<typeof import("hls.js")> | null = null;
export function preloadHls() {
  if (!hlsModulePromise) hlsModulePromise = import("hls.js");
  return hlsModulePromise;
}

const TRAILER_CACHE_TTL_MS = 5 * 60_000;
const trailerCache = new Map<string, { data: TrailerResponse; at: number }>();
const trailerInFlight = new Map<string, Promise<TrailerResponse>>();
const trailerAlternatesCache = new Map<string, { items: TrailerItem[]; primaryKey: string | null; at: number }>();
const trailerAlternatesInFlight = new Map<string, Promise<{ items: TrailerItem[]; primaryKey: string | null }>>();

function trailerCacheKey(titleId: number | string) {
  return `${typeof titleId}:${titleId}`;
}

export function readTrailerAlternatesCache(titleId: number | string): { items: TrailerItem[]; primaryKey: string | null } | null {
  const key = trailerCacheKey(titleId);
  const entry = trailerAlternatesCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at <= TRAILER_CACHE_TTL_MS) return { items: entry.items, primaryKey: entry.primaryKey };
  trailerAlternatesCache.delete(key);
  return null;
}

/** Lazily fetches alternate trailers (seasons + TMDB trailers/teasers) when entering fullscreen. */
export function fetchTrailerAlternates(
  titleId: number | string,
): Promise<{ items: TrailerItem[]; primaryKey: string | null }> {
  const cached = readTrailerAlternatesCache(titleId);
  if (cached) return Promise.resolve(cached);
  const key = trailerCacheKey(titleId);
  const existing = trailerAlternatesInFlight.get(key);
  if (existing) return existing;
  const promise = api
    .getTrailer(titleId, undefined, true)
    .then((res) => {
      if (res.hls_url || res.youtube_key) writeTrailerCache(titleId, res);
      const result = { items: res.alternates ?? [], primaryKey: res.youtube_key ?? null };
      if (trailerAlternatesCache.size >= 64) {
        const oldest = trailerAlternatesCache.keys().next().value;
        if (oldest) trailerAlternatesCache.delete(oldest);
      }
      trailerAlternatesCache.set(key, { ...result, at: Date.now() });
      return result;
    })
    .finally(() => {
      if (trailerAlternatesInFlight.get(key) === promise) trailerAlternatesInFlight.delete(key);
    });
  trailerAlternatesInFlight.set(key, promise);
  return promise;
}

function readTrailerCache(titleId: number | string): TrailerResponse | null {
  const key = trailerCacheKey(titleId);
  const entry = trailerCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at <= TRAILER_CACHE_TTL_MS) return entry.data;
  trailerCache.delete(key);
  return null;
}

function writeTrailerCache(titleId: number | string, data: TrailerResponse) {
  const key = trailerCacheKey(titleId);
  if (trailerCache.size >= 64) {
    const oldest = trailerCache.keys().next().value;
    if (oldest) trailerCache.delete(oldest);
  }
  trailerCache.set(key, { data, at: Date.now() });
}

function evictTrailerCache(titleId: number | string) {
  trailerCache.delete(trailerCacheKey(titleId));
}

/** Prefetches trailer info immediately (also triggering server-side HLS RAM warm-up). */
export function prefetchTrailer(titleId: number | string): Promise<TrailerResponse> {
  const cached = readTrailerCache(titleId);
  if (cached) return Promise.resolve(cached);
  const key = trailerCacheKey(titleId);
  const existing = trailerInFlight.get(key);
  if (existing) return existing;
  const promise = api
    .getTrailer(titleId)
    .then((res) => {
      if (res.hls_url || res.youtube_key) writeTrailerCache(titleId, res);
      return res;
    })
    .finally(() => {
      if (trailerInFlight.get(key) === promise) trailerInFlight.delete(key);
    });
  trailerInFlight.set(key, promise);
  return promise;
}

/**
 * Full-bleed Netflix-style background trailer inside a Hero/Movie/Show banner.
 * Uses HolyArrs' same-origin HLS trailer stream when available, else falls back
 * to a borderless YouTube embed with live postMessage mute/unmute control.
 */
export function BannerTrailer({
  titleId,
  fallbackKey,
  selectedKey = null,
  active,
  manual = false,
  expanded = false,
  muted,
  volume,
  controlRef,
  onProgress,
  onQuality,
  onAutoplayMuted,
  onAlternateError,
  onReady,
  onUnavailable,
}: BannerTrailerProps) {
  const [source, setSource] = useState<TrailerResponse | null>(() => readTrailerCache(titleId));
  const [visible, setVisible] = useState(false);
  const hlsRef = useRef<Hls | null>(null);
  const optionsRef = useRef<TrailerQualityOption[]>([]);
  const selectedHeightRef = useRef<number | null>(null);
  const activeHeightRef = useRef<number | null>(null);
  const expandedRef = useRef(expanded);
  const mutedRef = useRef(muted);
  const volumeRef = useRef(volume);
  const onProgressRef = useRef(onProgress);
  const onQualityRef = useRef(onQuality);
  const onAutoplayMutedRef = useRef(onAutoplayMuted);
  const onAlternateErrorRef = useRef(onAlternateError);
  const playbackRef = useRef<TrailerPlaybackState>({ currentTime: 0, duration: 0, buffered: 0, paused: false });
  mutedRef.current = muted;
  volumeRef.current = volume;
  onProgressRef.current = onProgress;
  onQualityRef.current = onQuality;
  onAutoplayMutedRef.current = onAutoplayMuted;
  onAlternateErrorRef.current = onAlternateError;

  const isAlternate = Boolean(selectedKey && selectedKey !== source?.youtube_key);
  const activeSource: TrailerResponse | null = isAlternate
    ? { hls_url: null, youtube_key: selectedKey! }
    : source;

  function emitQuality() {
    onQualityRef.current?.({
      options: optionsRef.current,
      selectedHeight: selectedHeightRef.current,
      activeHeight: activeHeightRef.current,
    });
  }

  function applyQuality(immediate: boolean) {
    const hls = hlsRef.current;
    if (!hls || optionsRef.current.length < 2) return;
    const locked = selectedHeightRef.current;
    if (locked !== null) {
      const target = pickPreferredLevel(optionsRef.current, true, locked);
      if (target >= 0) {
        if (immediate) hls.currentLevel = target;
        else hls.nextLevel = target;
      }
      return;
    }
    if (expandedRef.current) {
      const best = pickPreferredLevel(optionsRef.current, true, null);
      if (best >= 0 && hls.currentLevel !== best) {
        if (immediate) hls.currentLevel = best;
        else hls.nextLevel = best;
      }
    } else {
      // Keep ABR free to hold 1080p without flushing an already-crisp buffer.
      hls.nextLevel = -1;
    }
  }

  useEffect(() => {
    expandedRef.current = expanded;
    applyQuality(expanded);
    if (expanded) {
      emitQuality();
      const video = videoRef.current;
      if (video) {
        const duration = Number.isFinite(video.duration) ? video.duration : 0;
        const buffered = video.buffered.length > 0 ? video.buffered.end(video.buffered.length - 1) : 0;
        const snapshot = { currentTime: video.currentTime || 0, duration, buffered, paused: video.paused };
        playbackRef.current = snapshot;
        onProgressRef.current?.(snapshot);
      } else {
        onProgressRef.current?.(playbackRef.current);
      }
    } else if (playbackRef.current.paused) {
      // Resume background banner playback when exiting fullscreen while paused.
      if (videoRef.current?.paused) {
        void videoRef.current.play().catch(() => undefined);
      }
      if (iframeRef.current?.contentWindow) {
        iframeRef.current.contentWindow.postMessage(
          JSON.stringify({ event: "command", func: "playVideo", args: [] }),
          "https://www.youtube-nocookie.com",
        );
      }
      playbackRef.current = { ...playbackRef.current, paused: false };
    }
  }, [expanded]);

  const videoRef = useRef<HTMLVideoElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (!controlRef) return;
    function postYt(func: string, args: unknown[] = []) {
      iframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: "command", func, args }),
        "https://www.youtube-nocookie.com",
      );
    }
    const handle: BannerTrailerHandle = {
      togglePlay() {
        const video = videoRef.current;
        if (video) {
          if (video.paused) void video.play().catch(() => undefined);
          else video.pause();
          return;
        }
        if (iframeRef.current?.contentWindow) {
          const nextPaused = !playbackRef.current.paused;
          postYt(nextPaused ? "pauseVideo" : "playVideo");
          playbackRef.current = { ...playbackRef.current, paused: nextPaused };
          if (expandedRef.current) onProgressRef.current?.(playbackRef.current);
        }
      },
      setPaused(paused: boolean) {
        const video = videoRef.current;
        if (video) {
          if (paused) video.pause();
          else void video.play().catch(() => undefined);
          return;
        }
        if (iframeRef.current?.contentWindow) {
          postYt(paused ? "pauseVideo" : "playVideo");
          playbackRef.current = { ...playbackRef.current, paused };
          if (expandedRef.current) onProgressRef.current?.(playbackRef.current);
        }
      },
      seekTo(seconds: number) {
        const video = videoRef.current;
        if (video) {
          const max = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : seconds;
          const clamped = Math.min(max, Math.max(0, seconds));
          video.currentTime = clamped;
          const buffered = video.buffered.length > 0 ? video.buffered.end(video.buffered.length - 1) : 0;
          const snapshot = { currentTime: clamped, duration: max, buffered, paused: video.paused };
          playbackRef.current = snapshot;
          if (expandedRef.current) onProgressRef.current?.(snapshot);
          return;
        }
        if (iframeRef.current?.contentWindow) {
          const max = playbackRef.current.duration || seconds;
          const clamped = Math.min(max, Math.max(0, seconds));
          postYt("seekTo", [clamped, true]);
          playbackRef.current = { ...playbackRef.current, currentTime: clamped };
          if (expandedRef.current) onProgressRef.current?.(playbackRef.current);
        }
      },
      seekBy(delta: number) {
        const current = videoRef.current ? videoRef.current.currentTime : playbackRef.current.currentTime;
        handle.seekTo(current + delta);
      },
      setQuality(height: number | null) {
        selectedHeightRef.current = height;
        const hls = hlsRef.current;
        if (hls) {
          if (height === null) {
            const preferred = pickPreferredLevel(optionsRef.current, expandedRef.current, null);
            hls.currentLevel = expandedRef.current && preferred >= 0 ? preferred : -1;
          } else {
            const target = pickPreferredLevel(optionsRef.current, true, height);
            if (target >= 0) hls.currentLevel = target;
          }
        }
        emitQuality();
      },
    };
    controlRef.current = handle;
    return () => {
      if (controlRef.current === handle) controlRef.current = null;
    };
  }, [controlRef, activeSource?.hls_url, activeSource?.youtube_key]);
  useIPhoneBackground(() => {
    videoRef.current?.pause();
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func: "pauseVideo", args: [] }),
      "https://www.youtube-nocookie.com",
    );
  });
  const onReadyRef = useRef(onReady);
  const onUnavailableRef = useRef(onUnavailable);
  onReadyRef.current = onReady;
  onUnavailableRef.current = onUnavailable;

  useEffect(() => {
    if (!active) {
      setVisible(false);
      return;
    }
    const cached = readTrailerCache(titleId);
    if (cached && (cached.hls_url || cached.youtube_key)) {
      setSource(cached);
      return;
    }
    let cancelled = false;
    prefetchTrailer(titleId)
      .then((res) => {
        if (cancelled) return;
        if (res.hls_url || res.youtube_key) {
          setSource(res);
        } else if (fallbackKey) {
          setSource({ hls_url: null, youtube_key: fallbackKey });
        } else {
          onUnavailableRef.current?.();
        }
      })
      .catch(() => {
        if (cancelled) return;
        if (fallbackKey) setSource({ hls_url: null, youtube_key: fallbackKey });
        else onUnavailableRef.current?.();
      });
    return () => {
      cancelled = true;
    };
  }, [active, titleId, fallbackKey]);

  // Reduced motion keeps playback opt-in. Resolve the source without starting a player.
  useEffect(() => {
    if (manual && source) onReadyRef.current?.();
  }, [manual, source]);

  // Reset playback and quality telemetry cleanly when switching to a different trailer stream.
  useEffect(() => {
    playbackRef.current = { currentTime: 0, duration: 0, buffered: 0, paused: false };
    if (expandedRef.current) onProgressRef.current?.(playbackRef.current);
    if (!activeSource?.hls_url) {
      optionsRef.current = [];
      activeHeightRef.current = null;
      emitQuality();
    }
  }, [activeSource?.hls_url, activeSource?.youtube_key]);

  // A blocked embed or stalled stream may never emit a player error.
  useEffect(() => {
    if (!active || manual || !activeSource || visible) return;
    const timeout = window.setTimeout(() => {
      if (isAlternate && selectedKey) onAlternateErrorRef.current?.(selectedKey);
      else onUnavailableRef.current?.();
    }, 15000);
    return () => window.clearTimeout(timeout);
  }, [active, manual, activeSource, visible, isAlternate, selectedKey]);

  // An embed can finish loading even when the video is blocked or unavailable.
  useEffect(() => {
    if (manual || !activeSource?.youtube_key || activeSource.hls_url) return;
    function receive(event: MessageEvent) {
      if (event.source !== iframeRef.current?.contentWindow || event.origin !== "https://www.youtube-nocookie.com") return;
      if (typeof event.data !== "string") return;
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message?.event === "onError") {
        if (isAlternate && selectedKey) onAlternateErrorRef.current?.(selectedKey);
        else onUnavailableRef.current?.();
      } else if (message?.info?.playerState === 1 || (message?.event === "onStateChange" && message.info === 1)) {
        setVisible(true);
        onReadyRef.current?.();
        playbackRef.current = { ...playbackRef.current, paused: false };
        if (expandedRef.current) onProgressRef.current?.(playbackRef.current);
      } else if (message?.info?.playerState === 2 || (message?.event === "onStateChange" && message.info === 2)) {
        playbackRef.current = { ...playbackRef.current, paused: true };
        if (expandedRef.current) onProgressRef.current?.(playbackRef.current);
      }
      if (message?.event === "infoDelivery" && message.info && typeof message.info === "object") {
        const info = message.info as {
          currentTime?: number;
          duration?: number;
          videoLoadedFraction?: number;
          playerState?: number;
        };
        const duration = typeof info.duration === "number" && info.duration > 0 ? info.duration : playbackRef.current.duration;
        const currentTime = typeof info.currentTime === "number" ? info.currentTime : playbackRef.current.currentTime;
        const buffered =
          typeof info.videoLoadedFraction === "number" && duration > 0
            ? info.videoLoadedFraction * duration
            : playbackRef.current.buffered;
        const paused =
          typeof info.playerState === "number" ? info.playerState === 2 : playbackRef.current.paused;
        playbackRef.current = { currentTime, duration, buffered, paused };
        if (expandedRef.current) onProgressRef.current?.(playbackRef.current);
      }
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [manual, activeSource?.hls_url, activeSource?.youtube_key, isAlternate, selectedKey]);

  // Attach HLS trailer to native <video> when HolyArrs provides a direct stream.
  useEffect(() => {
    const hlsUrl = active && !manual ? activeSource?.hls_url : null;
    const video = videoRef.current;
    if (!hlsUrl || !video) return;

    let cancelled = false;
    let destroy: (() => void) | undefined;

    function fail() {
      if (cancelled) return;
      evictTrailerCache(titleId);
      const key = source?.youtube_key || fallbackKey;
      if (key) setSource({ hls_url: null, youtube_key: key });
      else onUnavailableRef.current?.();
    }
    function applyVideoAudio() {
      if (!video) return;
      const clamped = Math.min(1, Math.max(0, volumeRef.current));
      video.muted = mutedRef.current || clamped === 0;
      try {
        video.volume = clamped;
      } catch {
        // iOS Safari keeps volume hardware-controlled.
      }
    }
    function startPlay() {
      if (!video) return;
      applyVideoAudio();
      void video.play().catch(() => {
        if (!video || video.muted) return;
        // Browser blocked unmuted autoplay before first interaction; fall back to muted without erasing saved pref.
        video.muted = true;
        onAutoplayMutedRef.current?.();
        void video.play().catch(() => undefined);
      });
    }
    applyVideoAudio();
    void preloadHls().then(({ default: Hls, Events }) => {
      if (cancelled) return;
      if (Hls.isSupported()) {
        const hls = new Hls({
          autoStartLoad: false,
          abrEwmaDefaultEstimate: 10_000_000,
          abrBandWidthFactor: 0.95,
          abrBandWidthUpFactor: 0.85,
          capLevelToPlayerSize: false,
          maxBufferLength: 10,
          maxMaxBufferLength: 20,
        });
        hls.on(Events.MANIFEST_PARSED, () => {
          hlsRef.current = hls;
          optionsRef.current = buildQualityOptions(hls);
          const preferred = pickPreferredLevel(optionsRef.current, expandedRef.current, selectedHeightRef.current);
          if (preferred >= 0) {
            hls.startLevel = preferred;
            hls.loadLevel = preferred;
            if (selectedHeightRef.current !== null || expandedRef.current) {
              hls.currentLevel = preferred;
            }
            activeHeightRef.current = hls.levels[preferred]?.height ?? null;
          }
          selectOriginalAudio(hls);
          emitQuality();
          hls.startLoad(0);
          startPlay();
        });
        hls.on(Events.AUDIO_TRACKS_UPDATED, () => {
          selectOriginalAudio(hls);
        });
        hls.on(Events.LEVEL_SWITCHED, (_ev, data) => {
          activeHeightRef.current = hls.levels[data.level]?.height ?? activeHeightRef.current;
          emitQuality();
        });
        hls.on(Events.ERROR, (_ev, data) => {
          if (data.fatal) fail();
        });
        hls.loadSource(hlsUrl);
        hls.attachMedia(video);
        destroy = () => {
          hlsRef.current = null;
          optionsRef.current = [];
          activeHeightRef.current = null;
          hls.destroy();
        };
      } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.addEventListener("error", fail);
        video.src = hlsUrl;
        startPlay();
        destroy = () => {
          video.removeEventListener("error", fail);
          video.removeAttribute("src");
          video.load();
        };
      } else fail();
    }).catch(fail);

    function emitVideoState() {
      if (!video) return;
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      const buffered = video.buffered.length > 0 ? video.buffered.end(video.buffered.length - 1) : 0;
      const snapshot = { currentTime: video.currentTime || 0, duration, buffered, paused: video.paused };
      playbackRef.current = snapshot;
      if (expandedRef.current) onProgressRef.current?.(snapshot);
    }
    video.addEventListener("timeupdate", emitVideoState);
    video.addEventListener("durationchange", emitVideoState);
    video.addEventListener("progress", emitVideoState);
    video.addEventListener("play", emitVideoState);
    video.addEventListener("pause", emitVideoState);

    return () => {
      cancelled = true;
      video.removeEventListener("timeupdate", emitVideoState);
      video.removeEventListener("durationchange", emitVideoState);
      video.removeEventListener("progress", emitVideoState);
      video.removeEventListener("play", emitVideoState);
      video.removeEventListener("pause", emitVideoState);
      destroy?.();
    };
  }, [active, manual, activeSource?.hls_url, activeSource?.youtube_key]);

  // Live mute and volume updates without restarting the video or reloading the iframe.
  useEffect(() => {
    const clamped = Math.min(1, Math.max(0, volume));
    const effectiveMuted = muted || clamped === 0;
    const video = videoRef.current;
    if (video) {
      video.muted = effectiveMuted;
      try {
        video.volume = clamped;
      } catch {
        // iOS Safari keeps volume hardware-controlled.
      }
    }
    const win = iframeRef.current?.contentWindow;
    if (win) {
      const pct = Math.round(clamped * 100);
      win.postMessage(JSON.stringify({ event: "command", func: "setVolume", args: [pct] }), "*");
      win.postMessage(JSON.stringify({ event: "command", func: effectiveMuted ? "mute" : "unMute", args: [] }), "*");
    }
  }, [muted, volume]);

  if (!active || !activeSource || manual) return null;

  if (activeSource.hls_url) {
    return (
      <div className={cx(styles.layer, visible && styles.visible)}>
        <video
          ref={videoRef}
          className={styles.video}
          autoPlay
          muted={muted || volume === 0}
          playsInline
          disablePictureInPicture={isIPhone}
          loop
          onPlaying={() => {
            const video = videoRef.current;
            if (video) {
              try {
                video.volume = Math.min(1, Math.max(0, volumeRef.current));
              } catch {
                // iOS Safari keeps volume hardware-controlled.
              }
            }
            setVisible(true);
            onReadyRef.current?.();
          }}
        />
      </div>
    );
  }

  if (activeSource.youtube_key) {
    const key = encodeURIComponent(activeSource.youtube_key);
    const embedSrc = `https://www.youtube-nocookie.com/embed/${key}?autoplay=1&mute=1&controls=0&playsinline=1&loop=1&playlist=${key}&rel=0&modestbranding=1&iv_load_policy=3&enablejsapi=1&vq=hd1080`;
    return (
      <div className={cx(styles.layer, visible && styles.visible)}>
        <iframe
          key={activeSource.youtube_key}
          ref={iframeRef}
          className={styles.iframe}
          src={embedSrc}
          title="Trailer preview"
          allow={isIPhone ? "autoplay; encrypted-media; picture-in-picture 'none'" : "autoplay; encrypted-media; picture-in-picture"}
          tabIndex={-1}
          onLoad={() => {
            const send = (message: object) => iframeRef.current?.contentWindow?.postMessage(
              JSON.stringify(message), "https://www.youtube-nocookie.com",
            );
            send({ event: "listening", id: "trailer" });
            for (const name of ["onStateChange", "onError"]) {
              send({ event: "command", func: "addEventListener", args: [name] });
            }
            const pct = Math.round(Math.min(1, Math.max(0, volumeRef.current)) * 100);
            send({ event: "command", func: "setVolume", args: [pct] });
            if (!mutedRef.current && pct > 0) {
              window.setTimeout(() => {
                const currentPct = Math.round(Math.min(1, Math.max(0, volumeRef.current)) * 100);
                send({ event: "command", func: "setVolume", args: [currentPct] });
                if (!mutedRef.current && currentPct > 0) {
                  send({ event: "command", func: "unMute", args: [] });
                }
              }, 350);
            }
          }}
        />
      </div>
    );
  }

  return null;
}
