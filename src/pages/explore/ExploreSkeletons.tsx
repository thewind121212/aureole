import { useLayoutEffect, useRef, useState } from "react";
import { HeroSkeleton } from "@/components/media/HeroSkeleton";
import catalog from "./ExplorePage.module.scss";
import { Skeleton } from "@/components/ui/Skeleton";
import { cx } from "@/lib/cx";
import styles from "./ExploreSkeletons.module.scss";

/** Mirrors the frameless `MediaCard size="lg"` 1:1 (rounded-xl poster + 2-line caption) for zero layout shift. */
export function ExploreCardSkeleton({ className }: { className?: string }) {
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

/** Matches one horizontal `MediaRail` shelf + header + `See all` / arrow controls. */
export function ExploreRailSkeleton({ withSubtitle = false, count = 7 }: { withSubtitle?: boolean; count?: number }) {
  return (
    <div className={styles.rail} aria-hidden>
      <div className={styles.railHead}>
        <div className={styles.railHeadLeft}>
          <Skeleton className={styles.railTitle} />
          {withSubtitle && <Skeleton className={styles.railSubtitle} />}
        </div>
        <div className={styles.railControls}>
          <Skeleton className={styles.seeAllPill} />
          <Skeleton className={styles.circleBtn} />
          <Skeleton className={styles.circleBtn} />
        </div>
      </div>

      <div className={styles.railTrack}>
        {Array.from({ length: count }, (_, i) => (
          <ExploreCardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}

/** Full skeleton for `/explore` Recommended tab: 3 horizontal rails + Pick a mood atmospheric grid. */
export function ExploreRecommendedSkeleton() {
  return (
    <div className={styles.recommendedWrap} role="status" aria-label="Loading recommendations">
      <span className="visually-hidden">Loading recommendations</span>
      <ExploreRailSkeleton withSubtitle count={7} />
      <ExploreRailSkeleton count={7} />
      <ExploreRailSkeleton count={7} />

      <div className={styles.moodSection} aria-hidden>
        <div className={styles.railHeadLeft}>
          <Skeleton className={styles.moodHeading} />
          <Skeleton className={styles.railSubtitle} />
        </div>
        <div className={styles.moodGrid}>
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className={styles.moodCard}>
              <Skeleton className={styles.moodPill} />
              <div className={styles.moodCopy}>
                <Skeleton className={styles.moodTitle} />
                <Skeleton className={styles.moodSub} />
              </div>
              <Skeleton className={styles.moodCta} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// Read the actual auto-fill tracks so skeletons follow the same breakpoints as posters.
export function ExploreGridPlaceholders({ existing = 0 }: { existing?: number }) {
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
      <ExploreCardSkeleton />
    </li>
  ));
}

export function ExploreGridSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label}>
      <span className="visually-hidden">{label}</span>
      <ul className={catalog.grid}>
        <ExploreGridPlaceholders />
      </ul>
    </div>
  );
}

export function ExploreDetailSkeleton() {
  return (
    <>
      <HeroSkeleton label="Loading title details" withBackLink />
      <div className={cx("container", styles.detailPage)}>
        <section className={styles.detailSeasons} aria-hidden>
          <div className={styles.railHeadLeft}>
            <Skeleton className={styles.sectionTitle} />
            <Skeleton className={styles.sectionSubtitle} />
          </div>
          <div className={styles.seasonsGrid}>
            {Array.from({ length: 2 }, (_, i) => (
              <div key={i} className={styles.seasonCard}>
                <Skeleton className={styles.seasonPoster} />
                <div className={styles.seasonBody}>
                  <Skeleton className={styles.seasonPill} />
                  <Skeleton className={styles.seasonTitle} />
                  <Skeleton className={styles.seasonStatus} />
                  <Skeleton className={styles.seasonCta} />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className={styles.detailRadio} aria-hidden>
          <div className={styles.railHeadLeft}>
            <Skeleton className={styles.radioHeading} />
            <Skeleton className={styles.radioSubtitle} />
          </div>
          <div className={styles.grid}>
            {Array.from({ length: 8 }, (_, i) => (
              <ExploreCardSkeleton key={i} />
            ))}
          </div>
        </section>
      </div>
    </>
  );
}

/** Realistic episode-row skeletons when expanding a season accordion on `/explore/:slug`. */
export function ExploreEpisodesSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className={styles.episodesGrid} role="status" aria-label="Loading episodes">
      <span className="visually-hidden">Loading episodes</span>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={styles.episodeCard} aria-hidden>
          <Skeleton className={styles.episodeThumb} />
          <div className={styles.episodeBody}>
            <div className={styles.episodeHead}>
              <Skeleton className={styles.episodeBadge} />
              <Skeleton className={styles.episodeTitle} />
            </div>
            <Skeleton className={styles.episodeDescLong} />
            <Skeleton className={styles.episodeDescShort} />
          </div>
          <Skeleton className={styles.episodeAction} />
        </div>
      ))}
    </div>
  );
}
