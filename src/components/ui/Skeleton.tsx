import type { CSSProperties } from "react";
import { cx } from "@/lib/cx";
import styles from "./Skeleton.module.scss";

interface SkeletonProps {
  className?: string;
  style?: CSSProperties;
}

/** A shimmering block that holds the place of content still loading. */
export function Skeleton({ className, style }: SkeletonProps) {
  return <div aria-hidden className={cx(styles.skeleton, className)} style={style} />;
}
