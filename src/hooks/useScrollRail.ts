import { useCallback, useEffect, useState, type RefObject } from "react";

interface RailPosition {
  /** How many items are fully or mostly in view from the start: the "5" in "5 / 23". */
  shown: number;
  atStart: boolean;
  atEnd: boolean;
}

/** Tracks a horizontal scroller and pages it by one view width. */
export function useScrollRail(ref: RefObject<HTMLElement | null>, total: number) {
  const [position, setPosition] = useState<RailPosition>({ shown: 0, atStart: true, atEnd: true });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const measure = () => {
      const first = el.firstElementChild as HTMLElement | null;
      const gap = Number.parseFloat(getComputedStyle(el).columnGap) || 0;
      const step = first ? first.offsetWidth + gap : 1;
      const visibleEnd = el.scrollLeft + el.clientWidth + gap;
      setPosition({
        shown: Math.min(total, Math.max(total > 0 ? 1 : 0, Math.round(visibleEnd / step))),
        atStart: el.scrollLeft <= 2,
        atEnd: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2,
      });
    };

    measure();
    const raf = requestAnimationFrame(measure);
    el.addEventListener("scroll", measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, [ref, total]);

  const page = useCallback(
    (direction: 1 | -1) => {
      const el = ref.current;
      if (!el) return;
      el.scrollBy({ left: direction * Math.max(el.clientWidth * 0.85, 320), behavior: "smooth" });
    },
    [ref],
  );

  return { ...position, page };
}
