import { isIPhone, useIPhoneBackground } from "@/components/player/iphone";
import type Hls from "hls.js";
import { useEffect, useRef, useState } from "react";
import { api, type TrailerResponse } from "@/api";
import { cx } from "@/lib/cx";
import styles from "./BannerTrailer.module.scss";

interface BannerTrailerProps {
  titleId: number | string;
  fallbackKey?: string | null;
  active: boolean;
  manual?: boolean;
  expanded?: boolean;
  muted: boolean;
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
export function BannerTrailer({ titleId, fallbackKey, active, manual = false, expanded = false, muted, onReady, onUnavailable }: BannerTrailerProps) {
  const [source, setSource] = useState<TrailerResponse | null>(null);
  const [visible, setVisible] = useState(false);
  const hlsRef = useRef<Hls | null>(null);
  const expandedRef = useRef(expanded);
  useEffect(() => {
    expandedRef.current = expanded;
    if (hlsRef.current) selectQuality(hlsRef.current, expanded);
  }, [expanded]);

  const videoRef = useRef<HTMLVideoElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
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
    video.muted = muted;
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

    return () => {
      cancelled = true;
      destroy?.();
    };
  }, [active, manual, source?.hls_url, source?.youtube_key]);

  // Live mute toggle without restarting the video or reloading the iframe.
  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted;
    const win = iframeRef.current?.contentWindow;
    if (win) {
      win.postMessage(JSON.stringify({ event: "command", func: muted ? "mute" : "unMute", args: [] }), "*");
    }
  }, [muted]);

  if (!active || !source || manual) return null;

  if (source.hls_url) {
    return (
      <div className={cx(styles.layer, visible && styles.visible)}>
        <video
          ref={videoRef}
          className={styles.video}
          autoPlay
          muted={muted}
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
            if (!muted) {
              window.setTimeout(() => {
                iframeRef.current?.contentWindow?.postMessage(
                  JSON.stringify({ event: "command", func: "unMute", args: [] }),
                  "*",
                );
              }, 350);
            }
          }}
        />
      </div>
    );
  }

  return null;
}
