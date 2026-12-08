import { cx } from "@/lib/cx";
import styles from "./ProgressBar.module.scss";

interface ProgressBarProps {
  /** 0 to 100 */
  value: number;
  label: string;
  className?: string;
}

export function ProgressBar({ value, label, className }: ProgressBarProps) {
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      className={cx(styles.track, className)}
    >
      <div className={styles.fill} style={{ width: `${clamped}%` }} />
    </div>
  );
}
