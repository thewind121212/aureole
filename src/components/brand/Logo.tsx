import { useId } from "react";
import { cx } from "@/lib/cx";
import styles from "./Logo.module.scss";

interface LogoProps {
  /** Hide the word and keep only the mark. */
  markOnly?: boolean;
  className?: string;
}

/** The halo mark that gives Aureole its name, with the word beside it. */
export function Logo({ markOnly = false, className }: LogoProps) {
  const gradientId = useId();
  return (
    <span className={cx(styles.logo, className)}>
      <svg viewBox="0 0 32 32" aria-hidden className={styles.mark}>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#55e6ff" />
            <stop offset="1" stopColor="#9565f8" />
          </linearGradient>
        </defs>
        <rect width="32" height="32" rx="8" className={styles.tile} />
        <circle cx="16" cy="16" r="9" fill="none" stroke={`url(#${gradientId})`} strokeWidth="3" />
        <circle cx="16" cy="16" r="3.2" className={styles.core} />
      </svg>
      {markOnly ? <span className="visually-hidden">Aureole</span> : <span className={styles.word}>Aureole</span>}
    </span>
  );
}
