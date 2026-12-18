import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { RoomStandbyArt } from "./RoomStandbyArt";
import styles from "./RoomStatusCard.module.scss";

export type RoomStatusTone = "danger" | "warning" | "muted" | "accent" | "cyan";

interface RoomStatusCardProps {
  tone: RoomStatusTone;
  icon: ReactNode;
  roomLabel?: string | null;
  title: string;
  body?: string;
  actions?: ReactNode;
}

/**
 * Centered cinematic status card for room exit, rejection, closure, and
 * connection error states — replaces the plain full-width notice banner.
 */
export function RoomStatusCard({ tone, icon, roomLabel, title, body, actions }: RoomStatusCardProps) {
  const toneClass =
    tone === "danger"
      ? styles.toneDanger
      : tone === "warning"
        ? styles.toneWarning
        : tone === "muted"
          ? styles.toneMuted
          : tone === "cyan"
            ? styles.toneCyan
            : styles.toneAccent;

  return (
    <section className={cx(styles.stage, toneClass)}>
      <RoomStandbyArt className={styles.art} />
      <div className={styles.card} role="status">
        <div className={styles.orbWrap} aria-hidden>
          <span className={styles.orbRing} />
          <span className={styles.orb}>{icon}</span>
        </div>
        {roomLabel && <span className={styles.roomChip}>{roomLabel}</span>}
        <h1 className={styles.title}>{title}</h1>
        {body && <p className={styles.body}>{body}</p>}
        {actions && <div className={styles.actions}>{actions}</div>}
      </div>
    </section>
  );
}
