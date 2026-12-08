import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import styles from "./SectionHeader.module.scss";

interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  /** Lets the section use aria-labelledby. */
  titleId?: string;
  /** Right-hand controls: switches, arrows, a "see all" link. */
  actions?: ReactNode;
  className?: string;
}

export function SectionHeader({ title, subtitle, titleId, actions, className }: SectionHeaderProps) {
  return (
    <header className={cx(styles.header, className)}>
      <div className={styles.text}>
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}
