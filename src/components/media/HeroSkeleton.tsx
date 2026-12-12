import { Skeleton } from "@/components/ui/Skeleton";
import { HeroFrame } from "./HeroFrame";
import styles from "./Hero.module.scss";

interface Props {
  label: string;
  titleId?: string;
  withBackLink?: boolean;
}

// Home and Browse keep their live search field mounted while the title loads.
export function HeroPlaceholder({ label, titleId, withBackLink }: Props) {
  return (
    <>
      <span id={titleId} role="status" className="visually-hidden">
        {label}
      </span>
      <Skeleton className={styles.detailCover} />
      {withBackLink && <Skeleton className={styles.skeletonEyebrow} />}
      <Skeleton className={styles.skeletonEyebrow} />
      <Skeleton className={styles.skeletonTitle} />
      <span className={styles.underline} aria-hidden />
      <Skeleton className={styles.skeletonLine} />
      <div className={styles.skeletonSummary} aria-hidden>
        <Skeleton />
        <Skeleton />
        <Skeleton />
      </div>
      <div className={styles.actions} aria-hidden>
        <Skeleton className={styles.skeletonButton} />
        <Skeleton className={styles.skeletonButton} />
      </div>
    </>
  );
}

export function HeroSkeleton(props: Props) {
  return (
    <HeroFrame seed="Aureole" poster={undefined} aria-label={props.label}>
      <HeroPlaceholder {...props} />
    </HeroFrame>
  );
}
