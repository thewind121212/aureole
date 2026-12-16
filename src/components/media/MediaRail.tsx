import { useEffect, useId, useRef, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { useScrollRail } from "@/hooks/useScrollRail";
import { cx } from "@/lib/cx";
import styles from "./MediaRail.module.scss";

interface MediaRailProps {
  title: string;
  eyebrow?: string;
  subtitle?: string;
  leading?: ReactNode;
  /** Number of children, for the "5 / 23" counter. */
  total: number;
  /** Controls placed before the counter and arrows. */
  actions?: ReactNode;
  /** Anything between the header and the row, such as filter tabs. */
  toolbar?: ReactNode;
  shape?: "poster" | "poster-lg" | "wide";
  /** Scrolls back to the first card whenever this value changes, e.g. a filter. */
  resetKey?: string;
  id?: string;
  children: ReactNode;
}

/** A titled, horizontally scrolling row of cards with header and floating edge paging arrows. */
export function MediaRail({
  title,
  eyebrow,
  subtitle,
  leading,
  total,
  actions,
  toolbar,
  shape = "poster",
  resetKey,
  id,
  children,
}: MediaRailProps) {
  const titleId = useId();
  const trackRef = useRef<HTMLDivElement>(null);
  const { shown, atStart, atEnd, page } = useScrollRail(trackRef, total);

  useEffect(() => {
    trackRef.current?.scrollTo({ left: 0, behavior: "instant" });
  }, [resetKey]);

  return (
    <section id={id} aria-labelledby={titleId} className={styles.rail}>
      <SectionHeader
        title={title}
        eyebrow={eyebrow}
        subtitle={subtitle}
        leading={leading}
        titleId={titleId}
        actions={
          <>
            {actions}
            {total > 0 && (
              <span className={styles.counter} aria-hidden>
                <strong>{shown}</strong> / {total}
              </span>
            )}
            <IconButton size="sm" icon={ArrowLeft} label="Scroll back" className={styles.pager} disabled={atStart} onClick={() => page(-1)} />
            <IconButton size="sm" icon={ArrowRight} label="Scroll forward" className={styles.pager} disabled={atEnd} onClick={() => page(1)} />
          </>
        }
      />
      {toolbar}
      <div className={styles.trackWrap}>
        {!atStart && (
          <button
            type="button"
            className={cx(styles.edgeBtn, styles.edgePrev)}
            aria-label={`Scroll ${title} left`}
            onClick={() => page(-1)}
          >
            <ChevronLeft aria-hidden />
          </button>
        )}

        <div
          ref={trackRef}
          className={cx(
            styles.track,
            shape === "poster-lg" ? styles.posterLg : styles[shape],
          )}
        >
          {children}
        </div>

        {!atEnd && (
          <button
            type="button"
            className={cx(styles.edgeBtn, styles.edgeNext)}
            aria-label={`Scroll ${title} right`}
            onClick={() => page(1)}
          >
            <ChevronRight aria-hidden />
          </button>
        )}
      </div>
    </section>
  );
}
