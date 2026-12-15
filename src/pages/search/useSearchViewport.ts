import { useLayoutEffect, useSyncExternalStore, type RefObject } from "react";

const phone = window.matchMedia("(max-width: 767px), (pointer: coarse) and (max-height: 500px)");
function subscribe(update: () => void) {
  phone.addEventListener("change", update);
  return () => phone.removeEventListener("change", update);
}

export function useSearchViewport(root: RefObject<HTMLDivElement | null>, open: boolean, suggestions: boolean) {
  const mobile = useSyncExternalStore(subscribe, () => phone.matches);
  useLayoutEffect(() => {
    const field = root.current;
    if (mobile || !field || !suggestions) return;
    const frame = requestAnimationFrame(() => field.scrollIntoView({ block: "center", behavior: "instant" }));
    return () => cancelAnimationFrame(frame);
  }, [root, mobile, suggestions]);

  useLayoutEffect(() => {
    const field = root.current;
    if (!mobile || !open || !field) return;

    // Align once on focus. Safari also resizes its viewport during a swipe as its
    // toolbar moves. Re-aligning then would cancel the user's scroll momentum.
    const viewport = window.visualViewport;
    const nav = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--nav-bottom")) || 0;
    const top = Math.max(nav, viewport?.offsetTop ?? 0) + 12;
    const offset = field.getBoundingClientRect().top - top;
    if (offset > 48 || offset < -1) window.scrollBy({ top: offset, behavior: "instant" });

    // Size from the original focus position. Reading the moving field's bottom
    // after a swipe would resize the list and reset its own scroll position.
    const anchor = field.getBoundingClientRect().top - (viewport?.offsetTop ?? 0);
    const measure = () => {
      const height = viewport?.height ?? window.innerHeight;
      const available = Math.floor(height - anchor - field.offsetHeight - 16);
      const size = Math.max(52, Math.min(390, available)) + "px";
      if (field.style.getPropertyValue("--suggestion-space") !== size) {
        field.style.setProperty("--suggestion-space", size);
      }
    };
    let timer: number;
    const onResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(measure, 120);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(field);
    measure();
    viewport?.addEventListener("resize", onResize);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      viewport?.removeEventListener("resize", onResize);
      field.style.removeProperty("--suggestion-space");
    };
  }, [root, open, mobile]);
  return mobile;
}
