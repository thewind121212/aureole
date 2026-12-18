import { useId } from "react";
import { cx } from "@/lib/cx";
import styles from "./RoomAmbientBackdrop.module.scss";

export interface RoomAmbientTheme {
  id: string;
  c1: string;
  c2: string;
  accent: string;
}

export const ROOM_AMBIENT_THEMES: readonly RoomAmbientTheme[] = [
  { id: "emerald", c1: "#0d1f21", c2: "#070b10", accent: "#38e8b0" },
  { id: "ocean", c1: "#0b1829", c2: "#060910", accent: "#55e6ff" },
  { id: "aurora", c1: "#18102a", c2: "#07080f", accent: "#a77dff" },
  { id: "amber", c1: "#21150c", c2: "#09080c", accent: "#f5a642" },
  { id: "rose", c1: "#241018", c2: "#09070d", accent: "#ff6b8b" },
  { id: "indigo", c1: "#0f142c", c2: "#070810", accent: "#6c8cff" },
] as const;

/**
 * Deterministic per-room color palette: every room gets its own random-feeling
 * cinema color, and everyone in that room sees the exact same theme.
 */
export function roomThemeFor(seed: string): RoomAmbientTheme {
  if (!seed) return ROOM_AMBIENT_THEMES[0]!;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ROOM_AMBIENT_THEMES[(hash >>> 0) % ROOM_AMBIENT_THEMES.length]!;
}

/**
 * Minimal glowing cinema ambient backdrop with concentric halos and no text,
 * tinted dynamically per room for standby, waiting lobby, and guest entry screens.
 */
export function RoomAmbientBackdrop({
  seed,
  theme: explicitTheme,
  className,
}: {
  seed?: string;
  theme?: RoomAmbientTheme;
  className?: string;
}) {
  const theme = explicitTheme ?? roomThemeFor(seed ?? "");
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const bgId = `room-amb-bg-${uid}`;
  const glowId = `room-amb-glow-${uid}`;
  const subGlowId = `room-amb-sub-${uid}`;

  return (
    <div aria-hidden="true" className={cx(styles.canvas, className)}>
      <svg viewBox="0 0 640 360" preserveAspectRatio="xMidYMid slice" className={styles.svg}>
        <defs>
          <linearGradient id={bgId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={theme.c1} />
            <stop offset="100%" stopColor={theme.c2} />
          </linearGradient>
          <radialGradient id={glowId} cx="68%" cy="32%" r="58%">
            <stop offset="0%" stopColor={theme.accent} stopOpacity="0.44" />
            <stop offset="55%" stopColor={theme.accent} stopOpacity="0.1" />
            <stop offset="100%" stopColor={theme.accent} stopOpacity="0" />
          </radialGradient>
          <radialGradient id={subGlowId} cx="20%" cy="80%" r="48%">
            <stop offset="0%" stopColor={theme.accent} stopOpacity="0.14" />
            <stop offset="100%" stopColor={theme.accent} stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width="640" height="360" fill={`url(#${bgId})`} />
        <rect width="640" height="360" fill={`url(#${glowId})`} />
        <rect width="640" height="360" fill={`url(#${subGlowId})`} />

        <g className={styles.rings}>
          <circle
            cx="460"
            cy="122"
            r="134"
            fill="none"
            stroke={theme.accent}
            strokeOpacity="0.14"
            strokeWidth="1.2"
          />
          <circle
            cx="460"
            cy="122"
            r="88"
            fill="none"
            stroke={theme.accent}
            strokeOpacity="0.34"
            strokeWidth="2"
          />
          <circle
            cx="460"
            cy="122"
            r="52"
            fill={theme.accent}
            fillOpacity="0.15"
            stroke={theme.accent}
            strokeOpacity="0.24"
            strokeWidth="1"
          />
        </g>
      </svg>
    </div>
  );
}
