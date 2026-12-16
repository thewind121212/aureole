import { useEffect, useState } from "react";
import { isIPhone } from "./iphone";

const sideways = "(orientation: landscape) and (pointer: coarse) and (max-height: 540px)";

type NativeVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };
const phone = isIPhone || /Android.+Mobile/i.test(navigator.userAgent);
const hasWebKitPlayer = typeof (HTMLVideoElement.prototype as NativeVideo).webkitEnterFullscreen === "function";
const nativePhone = phone && (hasWebKitPlayer || typeof HTMLVideoElement.prototype.requestFullscreen === "function");
/** Full screen on this device is the phone's own player, where the page's controls don't show. */
export const hasPhonePlayer = nativePhone;

// Enter synchronously from the tap so WebKit keeps the user activation.
// Stay on the same video element to retain position and subtitle selection.
export async function openPhonePlayer(video: NativeVideo | null) {
  if (!nativePhone || !video) return false;
  const previous = video.controls;
  try {
    if (video.webkitEnterFullscreen) {
      video.webkitEnterFullscreen();
    } else {
      video.controls = true;
      await video.requestFullscreen();
      const restore = () => {
        if (document.fullscreenElement === video) return;
        video.controls = previous;
        document.removeEventListener("fullscreenchange", restore);
      };
      document.addEventListener("fullscreenchange", restore);
      restore();
    }
    if (video.paused && !document.hidden) void video.play().catch(() => undefined);
    return true;
  } catch {
    video.controls = previous;
    return false;
  }
}

export function useExpandedPlayer(followRotation = !nativePhone) {
  const [expanded, setExpanded] = useState(() => followRotation && matchMedia(sideways).matches);

  useEffect(() => {
    if (!followRotation) return;
    const query = matchMedia(sideways);
    function rotate() {
      // Keep the wide player until Exit is tapped on iPhone.
      if (query.matches || !isIPhone) setExpanded(query.matches);
    }
    query.addEventListener("change", rotate);
    return () => query.removeEventListener("change", rotate);
  }, [followRotation]);

  useEffect(() => {
    if (!expanded) return;
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    return () => { root.style.overflow = before; };
  }, [expanded]);

  return [expanded, setExpanded] as const;
}

// A 90-degree clockwise rotation maps the timeline's left edge to screen top.
export function playerRatio(el: HTMLElement, point: { clientX: number; clientY: number }) {
  const rect = el.getBoundingClientRect();
  const rotated = isIPhone && el.closest("[data-landscape-player]") && matchMedia("(orientation: portrait)").matches;
  const span = rotated ? rect.height : rect.width;
  const offset = rotated ? point.clientY - rect.top : point.clientX - rect.left;
  return span ? Math.min(1, Math.max(0, offset / span)) : 0;
}
