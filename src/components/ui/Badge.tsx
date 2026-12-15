import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cx } from "@/lib/cx";
import styles from "./Badge.module.scss";

export type BadgeTone = "neutral" | "accent" | "country" | "glow" | "success" | "warning" | "danger";

interface BadgeProps {
  tone?: BadgeTone;
  icon?: LucideIcon;
  /** `overlay` gets a dark backing for use on top of artwork. */
  surface?: "plain" | "overlay";
  children: ReactNode;
  className?: string;
}

export function Badge({ tone = "neutral", icon: Icon, surface = "plain", children, className }: BadgeProps) {
  return (
    <span className={cx(styles.badge, styles[tone], surface === "overlay" && styles.overlay, className)}>
      {Icon && <Icon aria-hidden />}
      <span className={styles.label}>{children}</span>
    </span>
  );
}
