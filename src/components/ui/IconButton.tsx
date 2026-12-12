import type { ButtonHTMLAttributes } from "react";
import type { LucideIcon } from "lucide-react";
import { cx } from "@/lib/cx";
import styles from "./IconButton.module.scss";

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  icon: LucideIcon;
  /** Read by screen readers and shown as the tooltip. */
  label: string;
  variant?: "outline" | "ghost" | "scrim";
  size?: "sm" | "md" | "lg";
}

export function IconButton({ icon: Icon, label, variant = "outline", size = "md", className, ...rest }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={cx(styles.iconButton, styles[variant], styles[size], className)}
    >
      <Icon aria-hidden />
    </button>
  );
}
