import { Local } from "@/app/Language";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import styles from "./SectionHeader.module.scss";

interface SectionHeaderProps {
  title: string;
  eyebrow?: string;
  subtitle?: string;
  leading?: ReactNode;
  /** Lets the section use aria-labelledby. */
  titleId?: string;
  /** Right-hand controls: switches, arrows, a "see all" link. */
  actions?: ReactNode;
  className?: string;
}

export function SectionHeader({ title, eyebrow, subtitle, leading, titleId, actions, className }: SectionHeaderProps) {
  return (
    <header className={cx(styles.header, className)}>
      <div className={styles.identity}>
        {leading && <div className={styles.leading}>{leading}</div>}
        <div className={styles.text}>
          {eyebrow && (
            <p className={styles.eyebrow}>
              <Local text={eyebrow} />
            </p>
          )}
          <h2 id={titleId} className={styles.title}>
            <Local text={title} />
          </h2>
          {subtitle && (
            <p className={styles.subtitle}>
              <Local text={subtitle} />
            </p>
          )}
        </div>
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}
