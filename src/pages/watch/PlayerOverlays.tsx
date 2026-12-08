import { ArrowLeft, Check, Play, RotateCw, SkipForward } from "lucide-react";
import { Link } from "react-router";
import { Button, ButtonLink } from "@/components/ui/Button";
import { cx } from "@/lib/cx";
import { formatClock } from "@/lib/format";
import type { LibraryItem } from "@/lib/library";
import type { Phase } from "./playback";
import styles from "./Player.module.scss";

export interface ResolutionBadge {
  label: string;
  is4K: boolean;
}

export interface SeekFlash {
  side: "left" | "right";
  delta: number;
  seq: number;
}

interface PlayerOverlaysProps {
  title: string;
  subtitle: string | null;
  backTo: string;
  phase: Phase;
  paused: boolean;
  buffering: boolean;
  savedAtSecs: number;
  resolution: ResolutionBadge | null;
  streamBadge: string | null;
  seekFlash: SeekFlash | null;
  resumedAtSecs: number;
  subNotice: string | null;
  next: LibraryItem | null;
  showUpNext: boolean;
  nextCountdown: number | null;
  onTogglePlay: () => void;
  onSkip: (deltaSecs: number) => void;
  onStartOver: () => void;
  onRetry: () => void;
  onPlayNext: () => void;
  onCancelNext: () => void;
}

export function PlayerOverlays({
  title,
  subtitle,
  backTo,
  phase,
  paused,
  buffering,
  savedAtSecs,
  resolution,
  streamBadge,
  seekFlash,
  resumedAtSecs,
  subNotice,
  next,
  showUpNext,
  nextCountdown,
  onTogglePlay,
  onSkip,
  onStartOver,
  onRetry,
  onPlayNext,
  onCancelNext,
}: PlayerOverlaysProps) {
  const isError = phase.kind === "busy" || phase.kind === "failed";
  const isStarting = phase.kind === "starting";

  return (
    <>
      <header className={styles.topHud} onClick={(e) => e.stopPropagation()}>
        <div className={styles.topLeft}>
          <Link to={backTo} className={styles.back} aria-label="Back">
            <ArrowLeft aria-hidden />
          </Link>
          <div className={styles.heading}>
            <h1 className={styles.title}>{title}</h1>
            {subtitle && <span className={styles.badge}>{subtitle}</span>}
          </div>
        </div>

        <div className={styles.topRight}>
          {savedAtSecs > 5 && (
            <span className={cx(styles.badge, styles.savedBadge)}>
              <Check aria-hidden />
              Saved {formatClock(savedAtSecs)}
            </span>
          )}
          {resolution && (
            <span className={cx(styles.badge, resolution.is4K && styles.badge4k)} title={streamBadge ?? undefined}>
              {resolution.label}
            </span>
          )}
          {streamBadge && !resolution && <span className={styles.badge}>{streamBadge}</span>}
        </div>
      </header>

      {seekFlash && (
        <div
          key={seekFlash.seq}
          className={cx(styles.flash, seekFlash.side === "left" ? styles.flashLeft : styles.flashRight)}
          aria-hidden
        >
          <span>{seekFlash.delta > 0 ? `+${seekFlash.delta}s` : `${seekFlash.delta}s`}</span>
        </div>
      )}

      {resumedAtSecs > 5 && !isError && (
        <div className={styles.resumePill} onClick={(e) => e.stopPropagation()}>
          <span>Resumed from {formatClock(resumedAtSecs)}</span>
          <button type="button" className={styles.resumeReset} onClick={onStartOver}>
            Start over
          </button>
        </div>
      )}

      {(isStarting || buffering) && !isError ? (
        <div className={styles.centerBusy} role="status" aria-live="polite">
          <span aria-hidden className={styles.ring} />
          <span className={isStarting ? styles.busyLabel : "visually-hidden"}>
            {isStarting ? "Starting stream…" : "Buffering"}
          </span>
        </div>
      ) : !isError ? (
        <div className={styles.centerControls} onClick={(e) => e.stopPropagation()}>
          <button type="button" className={styles.fabSm} aria-label="Rewind 10 seconds" onClick={() => onSkip(-10)}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
              <path d="M3 3v5h5" />
              <text x="12" y="15" textAnchor="middle" fill="currentColor" stroke="none" fontSize="7.5" fontWeight="700">
                10
              </text>
            </svg>
          </button>

          <button type="button" className={styles.fab} aria-label={paused ? "Play" : "Pause"} onClick={onTogglePlay}>
            {paused ? (
              <svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor" aria-hidden="true">
                <path d="M8 5.14v13.72a1 1 0 0 0 1.53.85l11-6.86a1 1 0 0 0 0-1.7l-11-6.86A1 1 0 0 0 8 5.14z" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor" aria-hidden="true">
                <rect x="6" y="5" width="4.5" height="14" rx="1.2" />
                <rect x="13.5" y="5" width="4.5" height="14" rx="1.2" />
              </svg>
            )}
          </button>

          <button type="button" className={styles.fabSm} aria-label="Forward 10 seconds" onClick={() => onSkip(10)}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
              <path d="M21 3v5h-5" />
              <text x="12" y="15" textAnchor="middle" fill="currentColor" stroke="none" fontSize="7.5" fontWeight="700">
                10
              </text>
            </svg>
          </button>
        </div>
      ) : null}

      {subNotice && (
        <div className={styles.toast} role="status" aria-live="polite">
          {subNotice}
        </div>
      )}

      {isError && (
        <div className={styles.overlay} onClick={(e) => e.stopPropagation()}>
          <div className={styles.card} role="alert">
            <p className={styles.cardTitle}>
              {phase.kind === "busy" ? "The server is busy, try again in a moment." : "Playback stopped."}
            </p>
            <p className={styles.cardText}>
              {phase.kind === "busy"
                ? "Every stream slot is in use by someone else watching right now."
                : phase.message}
            </p>
            <div className={styles.cardActions}>
              <Button icon={RotateCw} onClick={onRetry}>
                Try again
              </Button>
              <ButtonLink to={backTo} variant="secondary">
                Back
              </ButtonLink>
            </div>
          </div>
        </div>
      )}

      {next && showUpNext && !isError && (
        <aside className={styles.upNext} aria-label="Next episode" onClick={(e) => e.stopPropagation()}>
          <div className={styles.upNextMeta}>
            <span className={styles.upNextKicker}>
              {nextCountdown !== null ? `Up next in ${nextCountdown}s` : "Up next"}
            </span>
            <strong className={styles.upNextName}>
              {next.episodeCode} · {next.name}
            </strong>
          </div>
          <div className={styles.upNextActions}>
            <Button size="sm" icon={Play} trailingIcon={SkipForward} onClick={onPlayNext}>
              Play now
            </Button>
            <button type="button" className={styles.upNextCancel} onClick={onCancelNext}>
              Cancel
            </button>
          </div>
        </aside>
      )}
    </>
  );
}
