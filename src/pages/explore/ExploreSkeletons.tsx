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
export function ExploreRailSkeleton({
  withSubtitle = false,
  count = 7,
}: {
  withSubtitle?: boolean;
  count?: number;
}) {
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

/** Matches the responsive Browse All / Collection poster grid. */
export function ExploreGridSkeleton({ count = 10, label = "Loading titles" }: { count?: number; label?: string }) {
  return (
    <div className={styles.grid} role="status" aria-label={label}>
      <span className="visually-hidden">{label}</span>
      {Array.from({ length: count }, (_, i) => (
        <ExploreCardSkeleton key={i} />
      ))}
    </div>
  );
}

/** Full cinema skeleton for `/explore/:slug`: NavBar + Hero (poster + meta + actions) + Seasons + Radio grid. */
export function ExploreDetailSkeleton() {
  return (
    <div className={cx("container", styles.detailPage)} role="status" aria-label="Loading title details">
      <span className="visually-hidden">Loading title details</span>

      <div className={styles.detailNav}>
        <Skeleton className={styles.backPill} />
      </div>

      <section className={styles.detailHero} aria-hidden>
        <div className={styles.detailHeroBody}>
          <Skeleton className={styles.detailPoster} />

          <div className={styles.detailMeta}>
            <div className={styles.detailBadges}>
              <Skeleton className={styles.badgePillSm} />
              <Skeleton className={styles.badgePillXs} />
              <Skeleton className={styles.badgePillSm} />
              <Skeleton className={styles.badgePillMd} />
            </div>

            <div className={styles.detailTitles}>
              <Skeleton className={styles.detailTitle} />
              <Skeleton className={styles.detailOrigin} />
            </div>

            <div className={styles.detailTags}>
              <Skeleton className={styles.tagPillA} />
              <Skeleton className={styles.tagPillB} />
              <Skeleton className={styles.tagPillC} />
              <Skeleton className={styles.tagPillB} />
              <Skeleton className={styles.tagPillA} />
            </div>

            <div className={styles.detailOverview}>
              <Skeleton className={styles.lineFull} />
              <Skeleton className={styles.lineLong} />
              <Skeleton className={styles.lineMid} />
            </div>

            <Skeleton className={styles.detailCredits} />

            <div className={styles.detailActions}>
              <Skeleton className={styles.actionPrimary} />
              <Skeleton className={styles.actionSecondary} />
            </div>
          </div>
        </div>
      </section>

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
