import { PosterPlaceholders, PosterSkeleton } from "@/components/media/PosterSkeleton";
import { CastRailSkeleton } from "@/components/media/CastRail";
import detail from "./ExploreDetailPage.module.scss";
import { HeroSkeleton } from "@/components/media/HeroSkeleton";
import catalog from "./ExplorePage.module.scss";
import { Skeleton } from "@/components/ui/Skeleton";
import { cx } from "@/lib/cx";
import styles from "./ExploreSkeletons.module.scss";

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
          <PosterSkeleton key={i} />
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

export function ExploreGridSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label}>
      <span className="visually-hidden">{label}</span>
      <ul className={catalog.grid}>
        <PosterPlaceholders />
      </ul>
    </div>
  );
}

export function ExploreDetailSkeleton() {
  return (
    <>
      <HeroSkeleton label="Loading title details" withBackLink />
      <div className={cx("container", detail.page)}>
        <CastRailSkeleton />
        <section className={styles.detailRadio} aria-hidden>
          <div className={styles.railHeadLeft}>
            <Skeleton className={styles.radioHeading} />
            <Skeleton className={styles.radioSubtitle} />
          </div>
          <ul className={detail.radioGrid}>
            <PosterPlaceholders />
          </ul>
        </section>
      </div>
    </>
  );
}

/** Realistic episode-row skeletons when expanding a season accordion on `/explore/:slug`. */
export function ExploreEpisodesSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className={detail.episodesList} role="status" aria-label="Loading episodes">
      <span className="visually-hidden">Loading episodes</span>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={detail.episodeRow} aria-hidden>
          <Skeleton className={cx(detail.episodeStill, styles.episodeThumb)} />
          <div className={detail.episodeText}>
            <div className={styles.episodeHead}>
              <Skeleton className={styles.episodeBadge} />
              <Skeleton className={styles.episodeTitle} />
            </div>
            <Skeleton className={styles.episodeDescLong} />
            <Skeleton className={styles.episodeDescShort} />
          </div>
          <Skeleton className={cx(detail.episodeAction, styles.episodeAction)} />
        </div>
      ))}
    </div>
  );
}
