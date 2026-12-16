import { useId } from "react";
import { cx } from "@/lib/cx";
import styles from "./RoomStandbyArt.module.scss";

interface RoomStandbyArtProps {
  compact?: boolean;
  className?: string;
}

/**
 * Aureole dark-cinema standby illustration: a luminous violet-to-cyan halo
 * projected onto a theater screen while the room waits for a title.
 */
export function RoomStandbyArt({ compact = false, className }: RoomStandbyArtProps) {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const haloGrad = `standby-halo-${rawId}`;
  const beamGrad = `standby-beam-${rawId}`;
  const screenGrad = `standby-screen-${rawId}`;
  const floorGrad = `standby-floor-${rawId}`;

  return (
    <div
      aria-hidden="true"
      className={cx(styles.canvas, compact && styles.compact, className)}
    >
      <svg
        viewBox="0 0 640 360"
        preserveAspectRatio="xMidYMid slice"
        className={styles.svg}
      >
        <defs>
          <linearGradient id={haloGrad} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#55e6ff" />
            <stop offset="55%" stopColor="#9565f8" />
            <stop offset="100%" stopColor="#a77dff" />
          </linearGradient>

          <linearGradient id={beamGrad} x1="50%" y1="0%" x2="50%" y2="100%">
            <stop offset="0%" stopColor="#9565f8" stopOpacity="0.26" />
            <stop offset="55%" stopColor="#55e6ff" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#07080b" stopOpacity="0" />
          </linearGradient>

          <radialGradient id={screenGrad} cx="50%" cy="50%" r="60%">
            <stop offset="0%" stopColor="#1e1b38" />
            <stop offset="58%" stopColor="#121422" />
            <stop offset="100%" stopColor="#0a0c14" />
          </radialGradient>

          <radialGradient id={floorGrad} cx="50%" cy="0%" r="70%">
            <stop offset="0%" stopColor="#9565f8" stopOpacity="0.28" />
            <stop offset="45%" stopColor="#55e6ff" stopOpacity="0.1" />
            <stop offset="100%" stopColor="#07080b" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Projector light cone */}
        <polygon points="320,0 110,270 530,270" fill={`url(#${beamGrad})`} />

        {/* Ambient stage reflection */}
        <ellipse cx="320" cy="316" rx="250" ry="38" fill={`url(#${floorGrad})`} />

        {/* Widescreen theater frame */}
        <rect
          x="132"
          y="58"
          width="376"
          height="198"
          rx="18"
          fill={`url(#${screenGrad})`}
          stroke={`url(#${haloGrad})`}
          strokeOpacity="0.42"
          strokeWidth="1.6"
        />
        <rect
          x="142"
          y="68"
          width="356"
          height="178"
          rx="12"
          fill="none"
          stroke="#ffffff"
          strokeOpacity="0.06"
          strokeWidth="1"
        />

        {/* Aureole concentric luminous halo */}
        <g className={styles.haloGroup}>
          <circle
            cx="320"
            cy="157"
            r="62"
            fill="none"
            stroke="#55e6ff"
            strokeOpacity="0.18"
            strokeWidth="1.2"
            strokeDasharray="6 8"
            className={styles.orbit}
          />
          <circle
            cx="320"
            cy="157"
            r="44"
            fill="none"
            stroke={`url(#${haloGrad})`}
            strokeWidth="3.5"
          />
          <circle
            cx="320"
            cy="157"
            r="26"
            fill="none"
            stroke="#55e6ff"
            strokeOpacity="0.42"
            strokeWidth="1.4"
          />
          <circle cx="320" cy="157" r="9.5" fill="#eaeaea" />
        </g>

        {/* Subtle starlight accents */}
        {!compact && (
          <g fill="#55e6ff" opacity="0.55">
            <circle cx="192" cy="108" r="1.6" />
            <circle cx="452" cy="116" r="1.4" />
            <circle cx="218" cy="208" r="1.2" />
            <circle cx="428" cy="198" r="1.8" />
          </g>
        )}

        {/* Theater seating silhouettes along the bottom edge */}
        {!compact && (
          <g fill="#08090e" stroke="#232634" strokeWidth="1" opacity="0.88">
            <rect x="136" y="308" width="52" height="36" rx="12" />
            <rect x="198" y="304" width="56" height="40" rx="13" />
            <rect x="264" y="300" width="52" height="44" rx="13" />
            <rect x="324" y="300" width="52" height="44" rx="13" />
            <rect x="386" y="304" width="56" height="40" rx="13" />
            <rect x="452" y="308" width="52" height="36" rx="12" />
          </g>
        )}
      </svg>
    </div>
  );
}
