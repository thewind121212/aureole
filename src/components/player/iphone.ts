import { useEffect, useEffectEvent, useRef, type RefObject } from "react";

// Include Safari's desktop-site mode without changing iPad or desktop playback.
export const isIPhone = /iPhone|iPod/.test(navigator.userAgent + navigator.platform) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1 &&
    Math.min(screen.width, screen.height) <= 540);

/**
 * iPhone Safari has no MediaSource: it plays through ManagedMediaSource or its own player,
 * and both hiccup on every playback-speed change. Watch Rooms keep its speed alone.
 */
export const stutterOnRateChange = isIPhone || typeof window.MediaSource === "undefined";

export function useIPhoneBackground(onHide: () => void) {
  const hide = useEffectEvent(onHide);
  useEffect(() => {
    if (!isIPhone) return;
    function visibilityChanged() {
      if (document.hidden) hide();
    }
    document.addEventListener("visibilitychange", visibilityChanged);
    window.addEventListener("pagehide", hide);
    visibilityChanged();
    return () => {
      document.removeEventListener("visibilitychange", visibilityChanged);
      window.removeEventListener("pagehide", hide);
    };
  }, []);
}

// Only a player that actually produced frames may publish Now Playing metadata.
// Keep the poster on pause, release it on end, navigation or player teardown.
export function useIPhonePlayer(
  ref: RefObject<HTMLVideoElement | null>,
  title: string,
  artist: string,
  image?: string | null,
  cancelNext?: () => void,
) {
  const published = useRef(false);
  useIPhoneBackground(() => {
    ref.current?.pause();
    // iOS may suspend the document before it dispatches the queued pause event.
    if (published.current) navigator.mediaSession.playbackState = "paused";
    cancelNext?.();
  });
  useEffect(() => {
    const video = ref.current;
    if (!isIPhone || !video) return;
    const session = navigator.mediaSession;
    const controller = new AbortController();
    const { signal } = controller;

    function release() {
      if (!published.current) return;
      published.current = false;
      session.metadata = null;
      session.playbackState = "none";
    }
    function pause() {
      if (published.current) session.playbackState = "paused";
    }
    // Captured screens and cameras have no associated movie.
    const captured = () => typeof MediaStream !== "undefined" && video.srcObject instanceof MediaStream;
    const guard = () => {
      if (document.hidden) video.pause();
    };
    const playing = () => {
      if (captured()) return release();
      if (document.hidden) return guard();
      if (video.paused || !session || typeof MediaMetadata === "undefined") return;
      if (!published.current) {
        const artwork = image ? [{ src: new URL(image, document.baseURI).href }] : [];
        session.metadata = new MediaMetadata({ title, artist, artwork });
        published.current = true;
      }
      session.playbackState = "playing";
    };

    // A late stream attach or a system play command can arrive after locking.
    video.addEventListener("play", guard, { signal });
    video.addEventListener("playing", playing, { signal });
    video.addEventListener("pause", pause, { signal });
    video.addEventListener("ended", release, { signal });
    video.addEventListener("emptied", release, { signal });
    video.addEventListener("error", release, { signal });
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) playing();
    return () => {
      controller.abort();
      release();
    };
  }, [ref, title, artist, image]);
}
