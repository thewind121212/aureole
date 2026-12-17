import { useLabel } from "@/app/Language";
import type { StreamLevel } from "./streamPlayback";
import { ArrowLeft, Check, ChevronDown, Play, RotateCw, SkipForward, SlidersHorizontal } from "lucide-react";
import { Link } from "react-router";
import type { ChapterResponse, MaxQuality } from "@/api";
import { Button, ButtonLink } from "@/components/ui/Button";
import { cx } from "@/lib/cx";
import { formatClock } from "@/lib/format";
import type { LibraryItem } from "@/lib/library";
import type { Phase } from "./playback";
import { offersQuality } from "@/app/permissions";
import { QUALITY_OPTIONS, type QualityPreset } from "./playerPrefs";
import { PlayerSheet, type SheetPlacement } from "./PlayerSheet";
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
  backTo: string | null;
  phase: Phase;
  paused: boolean;
  buffering: boolean;
  savedAtSecs: number;
  resolution: ResolutionBadge | null;
  sourceHeight: number;
  maxQuality: MaxQuality;
  streamBadge: string | null;
  streamLevels?: StreamLevel[];
  quality: QualityPreset | number;
  qualityOpen: boolean;
  onToggleQuality: () => void;
  onSelectQuality: (preset: QualityPreset | number) => void;
  /** Set when the player is too small for pop-ups: the quality list opens as a sheet. */
  sheet: SheetPlacement | null;
  seekFlash: SeekFlash | null;
  resumedAtSecs: number;
  subNotice: string | null;
  skipChapter: ChapterResponse | null;
  next: LibraryItem | null;
  showUpNext: boolean;
  nextCountdown: number | null;
  /** In a watch room without playback control: only the host starts the next one. */
  nextLocked?: boolean;
  /** A watch room's title finished and nothing follows it: who picks what's next. */
  roomEnd?: "host" | "guest" | null;
  onTogglePlay?: () => void;
  /** Left out for a room member who only watches: the ±10 s buttons go too. */
  onSkip?: (deltaSecs: number) => void;
  onSkipChapter: (chapter: ChapterResponse) => void;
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
  sourceHeight,
  maxQuality,
  streamBadge,
  quality,
  streamLevels,
  qualityOpen,
  onToggleQuality,
  onSelectQuality,
  sheet,
  seekFlash,
  resumedAtSecs,
  subNotice,
  skipChapter,
  next,
  showUpNext,
  nextCountdown,
  nextLocked = false,
  roomEnd = null,
  onTogglePlay,
  onSkip,
  onSkipChapter,
  onStartOver,
  onRetry,
  onPlayNext,
  onCancelNext,
}: PlayerOverlaysProps) {
  const local = useLabel();
  const isError = phase.kind === "busy" || phase.kind === "failed";
  const isStarting = phase.kind === "starting";

  const availableOptions = streamLevels ?? QUALITY_OPTIONS.filter(
    (opt) =>
      (opt.minSourceHeight === 0 || sourceHeight === 0 || sourceHeight >= opt.minSourceHeight) &&
      // Above the account's limit the server would play something smaller anyway.
      offersQuality(opt.value, maxQuality, sourceHeight),
  );
  const selectedOpt = availableOptions.find((opt) => opt.value === quality);
  // If a higher quality (e.g. 1080p) was saved in preferences than this source supports (e.g. 720p),
  // fall back to "original" for the menu checkmark and show the actual source resolution. Past the
  // account's limit the server picks for itself, as with Auto.
  const effectiveQuality = selectedOpt
    ? quality
    : availableOptions.some((opt) => opt.value === "original")
      ? "original"
      : "auto";
  const triggerLabel =
    quality === "auto" || quality === -1
      ? resolution
        ? `${local("Auto")} · ${resolution.label}`
        : "Auto"
      : (selectedOpt?.shortLabel ?? resolution?.label ?? "Original");

  return (
    <>
      <header className={styles.topHud} onClick={(e) => e.stopPropagation()}>
        <div className={styles.topLeft}>
          {backTo && (
            <Link to={backTo} className={styles.back} aria-label={local("Back")}>
              <ArrowLeft aria-hidden />
            </Link>
          )}
          <div className={styles.heading}>
            <p className={styles.title}>{title}</p>
            {subtitle && <span className={styles.badge}>{subtitle}</span>}
          </div>
        </div>

        <div className={styles.topRight}>
          {savedAtSecs > 5 && (
            <span className={cx(styles.badge, styles.savedBadge)}>
              <Check aria-hidden />
              {local("Saved")} {formatClock(savedAtSecs)}
            </span>
          )}

          <div className={styles.qualityWrap} data-menu-zone>
            <button
              type="button"
              className={cx(
                styles.qualityBtn,
                resolution?.is4K && styles.quality4k,
                qualityOpen && styles.qualityBtnOpen,
              )}
              aria-label={local("Streaming quality")}
              aria-haspopup="menu"
              aria-expanded={qualityOpen}
              onClick={onToggleQuality}
            >
              <SlidersHorizontal className={styles.qualityIcon} aria-hidden />
              <span>{local(triggerLabel)}</span>
              <ChevronDown className={cx(styles.qualityChev, qualityOpen && styles.qualityChevOpen)} aria-hidden />
            </button>

            {qualityOpen &&
              (sheet ? (
                <PlayerSheet
                  placement={sheet}
                  title={local("Streaming quality")}
                  aside={streamBadge && local(streamBadge)}
                  onClose={onToggleQuality}
                >
                  <div className={styles.qualityList} role="menu" aria-label={local("Streaming quality")}>
                    {availableOptions.map((opt) => {
                      const active = opt.value === effectiveQuality;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          className={cx(styles.qualityItem, active && styles.qualityItemActive)}
                          onClick={() => onSelectQuality(opt.value)}
                        >
                          <span className={styles.qualityCopy}>
                            <span className={styles.qualityLabel}>{local(opt.label)}</span>
                            <span className={styles.qualityDetail}>
                              {(opt.value === "auto" || opt.value === -1) && resolution ? `${local("Currently")} ${resolution.label}` : local(opt.detail)}
                            </span>
                          </span>
                          {active && <Check className={styles.qualityCheck} aria-hidden />}
                        </button>
                      );
                    })}
                  </div>
                </PlayerSheet>
              ) : (
                <div className={styles.qualityPopover} role="menu" aria-label={local("Streaming quality")} data-menu-panel>
                  <div className={styles.qualityHead}>
                    <span>{local("Streaming quality")}</span>
                    {streamBadge && <span className={styles.qualityStreamTag}>{local(streamBadge)}</span>}
                  </div>
                  <div className={styles.qualityList}>
                    {availableOptions.map((opt) => {
                      const active = opt.value === effectiveQuality;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          className={cx(styles.qualityItem, active && styles.qualityItemActive)}
                          onClick={() => onSelectQuality(opt.value)}
                        >
                          <span className={styles.qualityCopy}>
                            <span className={styles.qualityLabel}>{local(opt.label)}</span>
                            <span className={styles.qualityDetail}>
                              {(opt.value === "auto" || opt.value === -1) && resolution ? `${local("Currently")} ${resolution.label}` : local(opt.detail)}
                            </span>
                          </span>
                          {active && <Check className={styles.qualityCheck} aria-hidden />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
          </div>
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
          <span>{local("Resumed from")} {formatClock(resumedAtSecs)}</span>
          <button type="button" className={styles.resumeReset} onClick={onStartOver}>
            {local("Start over")}
          </button>
        </div>
      )}

      {(isStarting || buffering) && !isError ? (
        <div className={styles.centerBusy} role="status" aria-live="polite">
          <span aria-hidden className={styles.ring} />
          {/* Spoken only: the ring says enough on screen. */}
          <span className="visually-hidden">
            {isStarting ? local("Starting stream…") : local("Buffering")}
          </span>
        </div>
      ) : !isError && onTogglePlay ? (
        <div className={styles.centerControls} onClick={(e) => e.stopPropagation()}>
          {onSkip && (
            <button type="button" className={styles.fabSm} aria-label={local("Rewind 10 seconds")} onClick={() => onSkip(-10)}>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                <path d="M3 3v5h5" />
                <text x="12" y="15" textAnchor="middle" fill="currentColor" stroke="none" fontSize="7.5" fontWeight="700">
                  10
                </text>
              </svg>
            </button>
          )}

          <button type="button" className={styles.fab} aria-label={paused ? local("Play") : local("Pause")} onClick={onTogglePlay}>
            {paused ? (
              <svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor" aria-hidden="true">
                <path d="M6.5 5.14v13.72a1 1 0 0 0 1.53.85l11-6.86a1 1 0 0 0 0-1.7l-11-6.86A1 1 0 0 0 6.5 5.14z" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor" aria-hidden="true">
                <rect x="6" y="5" width="4.5" height="14" rx="1.2" />
                <rect x="13.5" y="5" width="4.5" height="14" rx="1.2" />
              </svg>
            )}
          </button>

          {onSkip && (
            <button type="button" className={styles.fabSm} aria-label={local("Forward 10 seconds")} onClick={() => onSkip(10)}>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
                <path d="M21 3v5h-5" />
                <text x="12" y="15" textAnchor="middle" fill="currentColor" stroke="none" fontSize="7.5" fontWeight="700">
                  10
                </text>
              </svg>
            </button>
          )}
        </div>
      ) : null}

      {subNotice && (
        <div className={styles.toast} role="status" aria-live="polite">
          {local(subNotice)}
        </div>
      )}

      {isError && (
        <div className={styles.overlay} onClick={(e) => e.stopPropagation()}>
          <div className={styles.card} role="alert">
            <p className={styles.cardTitle}>
              {phase.kind === "busy" ? local("The server is busy, try again in a moment.") : local("Playback stopped.")}
            </p>
            <p className={styles.cardText}>
              {phase.kind === "busy"
                ? local("Every stream slot is in use by someone else watching right now.")
                : local(phase.message)}
            </p>
            <div className={styles.cardActions}>
              <Button icon={RotateCw} onClick={onRetry}>
                Try again
              </Button>
              {backTo && (
                <ButtonLink to={backTo} variant="secondary">
                  {local("Back")}
                </ButtonLink>
              )}
            </div>
          </div>
        </div>
      )}

      {skipChapter && !isError && !(next && showUpNext) && (
        <button
          type="button"
          className={styles.skipBtn}
          title={`${skipChapter.kind === "intro" ? local("Skip Intro") : skipChapter.kind === "recap" ? local("Skip Recap") : local("Skip Credits")} (S)`}
          onClick={(e) => {
            e.stopPropagation();
            onSkipChapter(skipChapter);
          }}
        >
          <span>
            {skipChapter.kind === "intro"
              ? local("Skip Intro")
              : skipChapter.kind === "recap"
                ? local("Skip Recap")
                : local("Skip Credits")}
          </span>
          <SkipForward aria-hidden />
        </button>
      )}

      {next && showUpNext && !isError && (
        <aside className={styles.upNext} aria-label={local("Next episode")} onClick={(e) => e.stopPropagation()}>
          <div className={styles.upNextMeta}>
            <span className={styles.upNextKicker}>
              {nextCountdown !== null ? `${local("Up next")} · ${nextCountdown}s` : local("Up next")}
            </span>
            <strong className={styles.upNextName}>
              {next.episodeCode} · {next.name}
            </strong>
          </div>
          {nextLocked ? (
            <p className={styles.upNextWaiting}>{local("Waiting for the host to start it")}</p>
          ) : (
            <div className={styles.upNextActions}>
              <Button size="sm" icon={Play} trailingIcon={SkipForward} onClick={onPlayNext}>
                Play now
              </Button>
              <button type="button" className={styles.upNextCancel} onClick={onCancelNext}>
                {local("Cancel")}
              </button>
            </div>
          )}
        </aside>
      )}

      {!next && roomEnd && !isError && (
        <aside className={styles.upNext} aria-label={local("Finished")} onClick={(e) => e.stopPropagation()}>
          <div className={styles.upNextMeta}>
            <span className={styles.upNextKicker}>{local("Finished")}</span>
            <strong className={styles.upNextName}>
              {roomEnd === "host" ? local("Pick what to watch next in the room panel") : local("Waiting for the host to pick what's next")}
            </strong>
          </div>
        </aside>
      )}
    </>
  );
}
