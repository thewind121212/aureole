import { useLayoutEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { cx } from "@/lib/cx";
import styles from "./PosterSkeleton.module.scss";

export function PosterSkeleton({ className }: { className?: string }) {
  return (
    <div className={cx(styles.card, className)} aria-hidden>
      <div className={styles.cardArt}>
        <Skeleton className={styles.cardPoster} />
        <Skeleton className={styles.cardBadge} />
      </div>
      <div className={styles.cardBody}>
        <Skeleton className={styles.cardTitle} />
        <Skeleton className={styles.cardMeta} />
      </div>
    </div>
  );
}

// Read the actual grid tracks so skeletons follow the same breakpoints as posters.
export function PosterPlaceholders({ existing = 0 }: { existing?: number }) {
  const first = useRef<HTMLLIElement>(null);
  const [columns, setColumns] = useState(1);

  useLayoutEffect(() => {
    const grid = first.current?.parentElement;
    if (!grid) return;
    const measure = () => setColumns(getComputedStyle(grid).gridTemplateColumns.split(" ").length);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);

  const count = existing ? columns - (existing % columns) : columns * 2;
  return Array.from({ length: count }, (_, i) => (
    <li key={i} ref={i === 0 ? first : undefined} aria-hidden>
      <PosterSkeleton />
    </li>
  ));
}
