import { Skeleton } from "@/components/ui/Skeleton";
import { useLanguage } from "@/app/Language";
import { cx } from "@/lib/cx";
import { HeroFrame } from "./HeroFrame";
import styles from "./Hero.module.scss";

interface Props {
  label: string;
  titleId?: string;
  withEyebrow?: boolean;
  compact?: boolean;
  explore?: boolean;
}

// The compact version reserves the same three rows as the phone spotlight.
export function HeroPlaceholder({ label, titleId, withEyebrow = true, compact, explore }: Props) {
  const { language } = useLanguage();
  return (
    <>
      <span id={titleId} role="status" className="visually-hidden">
        {label}
      </span>
      {!compact && <Skeleton className={styles.detailCover} />}
      {!compact && withEyebrow && <Skeleton className={styles.skeletonEyebrow} />}
      {!compact && !withEyebrow ? (
        <div className={styles.skeletonHeading} aria-hidden>
          <Skeleton className={cx(styles.title, styles.skeletonTitle)} />
          {explore && language === "vi" && <Skeleton className={styles.skeletonOrigin} />}
        </div>
      ) : (
        <Skeleton className={styles.skeletonTitle} />
      )}
      {!compact && <span className={styles.underline} aria-hidden />}
      {explore ? (
        <>
          <div className={styles.skeletonFacts} aria-hidden>
            <Skeleton />
            <Skeleton />
            <Skeleton />
          </div>
          <div className={styles.skeletonTags} aria-hidden>
            <Skeleton />
            <Skeleton />
            <Skeleton />
            <Skeleton />
          </div>
        </>
      ) : (
        <Skeleton className={styles.skeletonLine} />
      )}
      {!compact && (
        <div className={styles.skeletonSummary} aria-hidden>
          {Array.from({ length: explore ? 6 : 3 }, (_, i) => <Skeleton key={i} />)}
        </div>
      )}
      <div className={cx(styles.actions, styles.skeletonActions)} aria-hidden>
        <Skeleton className={styles.skeletonButton} />
        <Skeleton className={explore ? styles.skeletonFavorite : styles.skeletonButton} />
      </div>
    </>
  );
}

export function HeroSkeleton(props: Props) {
  return (
    <HeroFrame seed="Aureole" poster={undefined} aria-label={props.label}>
      <HeroPlaceholder withEyebrow={false} {...props} />
    </HeroFrame>
  );
}
