import { isIPhone, useIPhoneBackground } from "@/components/player/iphone";
import type Hls from "hls.js";
import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { api, type TrailerResponse } from "@/api";
import { cx } from "@/lib/cx";
import styles from "./BannerTrailer.module.scss";

export interface BannerTrailerHandle {
  togglePlay: () => void;
  setPaused: (paused: boolean) => void;
  seekTo: (seconds: number) => void;
  seekBy: (delta: number) => void;
}

export interface TrailerPlaybackState {
  currentTime: number;
  duration: number;
  buffered: number;
  paused: boolean;
}

interface BannerTrailerProps {
  titleId: number | string;
  fallbackKey?: string | null;
  active: boolean;
  manual?: boolean;
  expanded?: boolean;
  muted: boolean;
  volume: number;
  controlRef?: MutableRefObject<BannerTrailerHandle | null>;
  onProgress?: (state: TrailerPlaybackState) => void;
  onReady?: () => void;
  onUnavailable?: () => void;
}

// Switch at a segment boundary, preserving the playing fragment and audio.
function selectQuality(hls: Hls, expanded: boolean) {
  const levels = hls.levels;
  if (levels.length < 2) return;
  if (!expanded) {
    hls.nextLevel = -1;
    return;
  }
  let best = 0;
  levels.forEach((level, index) => {
    const current = levels[best]!;
    const pixels = level.width * level.height;
    const bestPixels = current.width * current.height;
    if (pixels > bestPixels || (pixels === bestPixels && level.bitrate > current.bitrate)) best = index;
  });
  hls.nextLevel = best;
}

/**
 * Full-bleed Netflix-style background trailer inside a Hero/Movie/Show banner.
 * Uses HolyArrs' same-origin HLS trailer stream when available, else falls back
 * to a borderless YouTube embed with live postMessage mute/unmute control.
 */
export function BannerTrailer({
  titleId,
  fallbackKey,
  active,
  manual = false,
  expanded = false,
  muted,
  volume,
  controlRef,
  onProgress,
  onReady,
  onUnavailable,
}: BannerTrailerProps) {
  const [source, setSource] = useState<TrailerResponse | null>(null);
  const [visible, setVisible] = useState(false);
  const hlsRef = useRef<Hls | null>(null);
  const expandedRef = useRef(expanded);
  const mutedRef = useRef(muted);
  const volumeRef = useRef(volume);
  const onProgressRef = useRef(onProgress);
  const playbackRef = useRef<TrailerPlaybackState>({ currentTime: 0, duration: 0, buffered: 0, paused: false });
  mutedRef.current = muted;
  volumeRef.current = volume;
  onProgressRef.current = onProgress;
  useEffect(() => {
    expandedRef.current = expanded;
    if (hlsRef.current) selectQuality(hlsRef.current, expanded);
    if (expanded) {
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
    };
    controlRef.current = handle;
    return () => {
      if (controlRef.current === handle) controlRef.current = null;
    };
  }, [controlRef, source?.hls_url, source?.youtube_key]);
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
    const controller = new AbortController();
    api
      .getTrailer(titleId, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.hls_url || res.youtube_key) {
          setSource(res);
        } else if (fallbackKey) {
          setSource({ hls_url: null, youtube_key: fallbackKey });
        } else {
          onUnavailableRef.current?.();
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        if (fallbackKey) setSource({ hls_url: null, youtube_key: fallbackKey });
        else onUnavailableRef.current?.();
      });
    return () => controller.abort();
  }, [active, titleId, fallbackKey]);

  // Reduced motion keeps playback opt-in. Resolve the source without starting a player.
  useEffect(() => {
    if (manual && source) onReadyRef.current?.();
  }, [manual, source]);

  // A blocked embed or stalled stream may never emit a player error.
  useEffect(() => {
    if (!active || manual || !source || visible) return;
    const timeout = window.setTimeout(() => onUnavailableRef.current?.(), 15000);
    return () => window.clearTimeout(timeout);
  }, [active, manual, source, visible]);

  // An embed can finish loading even when the video is blocked or unavailable.
  useEffect(() => {
    if (manual || !source?.youtube_key || source.hls_url) return;
    function receive(event: MessageEvent) {
      if (event.source !== iframeRef.current?.contentWindow || event.origin !== "https://www.youtube-nocookie.com") return;
      if (typeof event.data !== "string") return;
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message?.event === "onError") onUnavailableRef.current?.();
      else if (message?.info?.playerState === 1 || (message?.event === "onStateChange" && message.info === 1)) {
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
  }, [manual, source]);

  // Attach HLS trailer to native <video> when HolyArrs provides a direct stream.
  useEffect(() => {
    const hlsUrl = active && !manual ? source?.hls_url : null;
    const video = videoRef.current;
    if (!hlsUrl || !video) return;

    let cancelled = false;
    let destroy: (() => void) | undefined;

    function fail() {
      if (cancelled) return;
      const key = source?.youtube_key || fallbackKey;
      if (key) setSource({ hls_url: null, youtube_key: key });
      else onUnavailableRef.current?.();
    }
    video.muted = mutedRef.current || volumeRef.current === 0;
    try {
      video.volume = Math.min(1, Math.max(0, volumeRef.current));
    } catch {
      // iOS Safari keeps volume hardware-controlled.
    }
    void import("hls.js").then(({ default: Hls, Events }) => {
      if (cancelled) return;
      if (Hls.isSupported()) {
        const hls = new Hls({ maxBufferLength: 16, maxMaxBufferLength: 24 });
        hls.on(Events.MANIFEST_PARSED, () => {
          hlsRef.current = hls;
          if (expandedRef.current) selectQuality(hls, true);
          void video.play().catch(() => undefined);
        });
        hls.on(Events.ERROR, (_ev, data) => {
          if (data.fatal) fail();
        });
        hls.loadSource(hlsUrl);
        hls.attachMedia(video);
        destroy = () => {
          hlsRef.current = null;
          hls.destroy();
        };
      } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.addEventListener("error", fail);
        video.src = hlsUrl;
        void video.play().catch(() => undefined);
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
  }, [active, manual, source?.hls_url, source?.youtube_key]);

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

  if (!active || !source || manual) return null;

  if (source.hls_url) {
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
            setVisible(true);
            onReadyRef.current?.();
          }}
        />
      </div>
    );
  }

  if (source.youtube_key) {
    const key = encodeURIComponent(source.youtube_key);
    const embedSrc = `https://www.youtube-nocookie.com/embed/${key}?autoplay=1&mute=1&controls=0&playsinline=1&loop=1&playlist=${key}&rel=0&modestbranding=1&iv_load_policy=3&enablejsapi=1`;
    return (
      <div className={cx(styles.layer, visible && styles.visible)}>
        <iframe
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
