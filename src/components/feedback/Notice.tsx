import type { ReactNode } from "react";
import { CircleX, SearchX, type LucideIcon } from "lucide-react";
import { cx } from "@/lib/cx";
import styles from "./Notice.module.scss";

interface NoticeProps {
  kind?: "error" | "empty";
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}

const icons: Record<NonNullable<NoticeProps["kind"]>, LucideIcon> = {
  error: CircleX,
  empty: SearchX,
};

/** The message shown in place of content that failed or found nothing. */
export function Notice({ kind = "empty", title, children, action, className }: NoticeProps) {
  const Icon = icons[kind];
  return (
    <div role={kind === "error" ? "alert" : "status"} className={cx(styles.notice, styles[kind], className)}>
      <Icon aria-hidden className={styles.icon} />
      <div>
        <p className={styles.title}>{title}</p>
        {children && <p className={styles.text}>{children}</p>}
      </div>
      {action && <div className={styles.action}>{action}</div>}
    </div>
  );
}
