import type Hls from "hls.js";
import { useEffect, useRef, useState } from "react";
import { api, type TrailerResponse } from "@/api";
import { cx } from "@/lib/cx";
import styles from "./BannerTrailer.module.scss";

interface BannerTrailerProps {
  titleId: number | string;
  fallbackKey?: string | null;
  active: boolean;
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
export function BannerTrailer({ titleId, fallbackKey, active, expanded = false, muted, onReady, onUnavailable }: BannerTrailerProps) {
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

  // Attach HLS trailer to native <video> when HolyArrs provides a direct stream.
  useEffect(() => {
    const hlsUrl = active ? source?.hls_url : null;
    const video = videoRef.current;
    if (!hlsUrl || !video) return;

    let cancelled = false;
    let destroy: (() => void) | undefined;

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
          if (data.fatal && source?.youtube_key) {
            // Fall back to YouTube embed if HLS stream fails.
            setSource((prev) => (prev ? { hls_url: null, youtube_key: prev.youtube_key } : prev));
          }
        });
        hls.loadSource(hlsUrl);
        hls.attachMedia(video);
        destroy = () => {
          hlsRef.current = null;
          hls.destroy();
        };
      } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = hlsUrl;
        void video.play().catch(() => undefined);
        destroy = () => {
          video.removeAttribute("src");
          video.load();
        };
      } else if (source?.youtube_key) {
        setSource((prev) => (prev ? { hls_url: null, youtube_key: prev.youtube_key } : prev));
      }
    });

    return () => {
      cancelled = true;
      destroy?.();
    };
  }, [active, source?.hls_url, source?.youtube_key]);

  // Live mute toggle without restarting the video or reloading the iframe.
  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted;
    const win = iframeRef.current?.contentWindow;
    if (win) {
      win.postMessage(JSON.stringify({ event: "command", func: muted ? "mute" : "unMute", args: [] }), "*");
    }
  }, [muted]);

  if (!active || !source) return null;

  if (source.hls_url) {
    return (
      <div className={cx(styles.layer, visible && styles.visible)}>
        <video
          ref={videoRef}
          className={styles.video}
          autoPlay
          muted={muted}
          playsInline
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
          allow="autoplay; encrypted-media; picture-in-picture"
          tabIndex={-1}
          onLoad={() => {
            setVisible(true);
            onReadyRef.current?.();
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
