import { Local } from "@/app/Language";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode, Ref } from "react";
import type { LucideIcon } from "lucide-react";
import { Link, type LinkProps } from "react-router";
import { cx } from "@/lib/cx";
import styles from "./Button.module.scss";

export interface ButtonLook {
  variant?: "primary" | "secondary" | "ghost" | "light" | "danger" | "rose" | "transfer";
  size?: "sm" | "md" | "lg";
  /** Fill the width of the parent. */
  block?: boolean;
  icon?: LucideIcon;
  trailingIcon?: LucideIcon;
}

function lookClass({ variant = "primary", size = "md", block }: ButtonLook, className?: string) {
  return cx(styles.button, styles[variant], styles[size], block && styles.block, className);
}

function Content({ icon: Icon, trailingIcon: Trailing, children }: ButtonLook & { children: ReactNode }) {
  return (
    <>
      {Icon && <Icon aria-hidden />}
      <span>{typeof children === "string" ? <Local text={children} /> : children}</span>
      {Trailing && <Trailing aria-hidden className={styles.trailing} />}
    </>
  );
}

type ButtonProps = ButtonLook & ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement> };

export function Button({ variant, size, block, icon, trailingIcon, className, children, ...rest }: ButtonProps) {
  return (
    <button type="button" {...rest} className={lookClass({ variant, size, block }, className)}>
      <Content icon={icon} trailingIcon={trailingIcon}>
        {children}
      </Content>
    </button>
  );
}

type ButtonAnchorProps = ButtonLook & AnchorHTMLAttributes<HTMLAnchorElement> & { href: string };

/** A plain link that looks like a Button, for pages outside this app. */
export function ButtonAnchor({
  variant,
  size,
  block,
  icon,
  trailingIcon,
  className,
  children,
  ...rest
}: ButtonAnchorProps) {
  return (
    <a {...rest} className={lookClass({ variant, size, block }, className)}>
      <Content icon={icon} trailingIcon={trailingIcon}>
        {children}
      </Content>
    </a>
  );
}

type ButtonLinkProps = ButtonLook & LinkProps;

/** A router link that looks like a Button. */
export function ButtonLink({
  variant,
  size,
  block,
  icon,
  trailingIcon,
  className,
  children,
  ...rest
}: ButtonLinkProps) {
  return (
    <Link {...rest} className={lookClass({ variant, size, block }, className)}>
      <Content icon={icon} trailingIcon={trailingIcon}>
        {children as ReactNode}
      </Content>
    </Link>
  );
}
