import { PosterSkeleton } from "./PosterSkeleton";
import { Skeleton } from "@/components/ui/Skeleton";
import { cx } from "@/lib/cx";
import styles from "./RailSkeleton.module.scss";

/** Stands in for a MediaRail while the library loads. */
export function RailSkeleton({ shape = "poster", count = 6 }: { shape?: "poster" | "wide"; count?: number }) {
  return (
    <div className={styles.rail} aria-hidden>
      <Skeleton className={styles.title} />
      <div className={cx(styles.track, styles[shape])}>
        {Array.from({ length: count }, (_, i) =>
          shape === "poster" ? <PosterSkeleton key={i} /> : <Skeleton key={i} className={styles.card} />,
        )}
      </div>
    </div>
  );
}
