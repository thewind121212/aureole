import { useLabel } from "@/app/Language";
import { playerRatio } from "@/components/player/landscape";
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type WheelEvent } from "react";
import { Captions, Check, ListVideo, RectangleHorizontal, Volume2 } from "lucide-react";
import type { AudioTrackResponse, ChapterResponse, TranslateJobSnapshot } from "@/api";
import { cx } from "@/lib/cx";
import { formatClock } from "@/lib/format";
import { formatSubtitleOffset, type SubtitleState } from "./playback";
import { PLAYBACK_SPEEDS, type SubtitleStyle } from "./playerPrefs";
import { PlayerSheet, type SheetPlacement } from "./PlayerSheet";
import { SubtitleSettingsPopover } from "./SubtitleSettingsPopover";
import styles from "./Player.module.scss";

export type PlayerMenu = "none" | "speed" | "audio" | "subtitles" | "quality" | "episodes";

interface PlayerBarProps {
  paused: boolean;
  currentTime: number;
  duration: number;
  bufferedEnd: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  fillMode: boolean;
  fullscreen: boolean;
  pipSupported: boolean;
  audioTracks: AudioTrackResponse[];
  audioTrack: number | null;
  chapters: readonly ChapterResponse[];
  subtitles: SubtitleState;
  subtitleStyle: SubtitleStyle;
  hasEpisodes: boolean;
  /** The ±10 s buttons; a room member who cannot drive playback has no use for them. */
  showSkip?: boolean;
  /** Left out for a room member who only watches: the room sets the speed. */
  showSpeed?: boolean;
  /** Shown above the timeline, such as the episode row. */
  panel?: ReactNode;
  activeMenu: PlayerMenu;
  onActiveMenuChange: (menu: PlayerMenu) => void;
  onTogglePlay: () => void;
  onSeek: (secs: number) => void;
  onScrubbingChange: (active: boolean) => void;
  onSkip: (deltaSecs: number) => void;
  onVolume: (val: number) => void;
  onToggleMute: () => void;
  onSpeed: (rate: number) => void;
  onSelectAudio: (trackId: number) => void;
  onSelectSubtitle: (trackId: number | null) => void;
  onNudgeSubtitle: (deltaMs: number) => void;
  onResetSubtitle: () => void;
  onSubtitleStyleChange: (next: SubtitleStyle) => void;
  translateConfigured?: boolean;
  translateJob?: TranslateJobSnapshot | null;
  translateSubmitting?: boolean;
  translateError?: string | null;
  onTranslateSubtitle?: () => void;
  onToggleFill: () => void;
  onTogglePip: () => void;
  onToggleFullscreen: () => void;
  onInteract: () => void;
  /** Set when the player is too small for pop-ups: the menus open as a sheet instead. */
  sheet: SheetPlacement | null;
  theater: boolean;
  /** Theater mode only means something inline on a wide enough screen. */
  showTheater: boolean;
  onToggleTheater: () => void;
  /** Whether the viewer can control playback/seek (defaults to true for solo playback). */
  canControl?: boolean;
  onControlDenied?: () => void;
}

export function PlayerBar({
  paused,
  currentTime,
  duration,
  bufferedEnd,
  volume,
  muted,
  playbackRate,
  fillMode,
  fullscreen,
  pipSupported,
  audioTracks,
  audioTrack,
  chapters,
  subtitles,
  subtitleStyle,
  hasEpisodes,
  showSkip = true,
  showSpeed = true,
  panel,
  activeMenu,
  onActiveMenuChange,
  onTogglePlay,
  onSeek,
  onScrubbingChange,
  onSkip,
  onVolume,
  onToggleMute,
  onSpeed,
  onSelectAudio,
  onSelectSubtitle,
  onNudgeSubtitle,
  onResetSubtitle,
  onSubtitleStyleChange,
  translateConfigured,
  translateJob,
  translateSubmitting,
  translateError,
  onTranslateSubtitle,
  onToggleFill,
  onTogglePip,
  onToggleFullscreen,
  onInteract,
  sheet,
  theater,
  showTheater,
  onToggleTheater,
  canControl = true,
  onControlDenied,
}: PlayerBarProps) {
  const local = useLabel();
  const trackRef = useRef<HTMLDivElement>(null);
  const volRef = useRef<HTMLDivElement>(null);
  const scrubTimeRef = useRef(0);
  const [scrubbing, setScrubbing] = useState(false);
  const [scrubTime, setScrubTime] = useState(0);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const [volDragging, setVolDragging] = useState(false);

  const shownTime = scrubbing ? scrubTime : currentTime;
  const playedPct = duration > 0 ? Math.min(100, Math.max(0, (shownTime / duration) * 100)) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, Math.max(0, (bufferedEnd / duration) * 100)) : 0;
  const hoverTime = hoverRatio !== null && duration > 0 ? hoverRatio * duration : null;
  const hoverChapter =
    hoverTime !== null && chapters.length > 0
      ? (chapters.find((ch) => hoverTime >= ch.start_secs && hoverTime < ch.end_secs) ??
        chapters.find((ch) => hoverTime >= ch.start_secs && hoverTime <= ch.end_secs + 0.5) ??
        null)
      : null;
  const activeSub = subtitles.tracks.find((t) => t.track_id === subtitles.activeTrackId) ?? null;
  const chapterTicks = (() => {
    if (duration <= 0 || chapters.length === 0) return [];
    const raw: number[] = [];
    for (const ch of chapters) {
      if (ch.start_secs > 1 && ch.start_secs < duration - 1) raw.push(ch.start_secs);
      if (ch.kind !== "chapter" && ch.end_secs > 1 && ch.end_secs < duration - 1) {
        raw.push(ch.end_secs);
      }
    }
    raw.sort((a, b) => a - b);
    const deduped: number[] = [];
    for (const t of raw) {
      if (deduped.length === 0 || t - deduped[deduped.length - 1]! > 0.75) {
        deduped.push(t);
      }
    }
    return deduped;
  })();
  const displayedVol = muted ? 0 : volume;
  const volPct = Math.round(displayedVol * 100);

  const ratioFromEvent = (e: PointerEvent<HTMLDivElement>): number => {
    return trackRef.current ? playerRatio(trackRef.current, e) : 0;
  };

  const startScrub = (e: PointerEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    e.stopPropagation();
    if (!canControl) {
      onControlDenied?.();
      return;
    }
    onInteract();
    onActiveMenuChange("none");
    setScrubbing(true);
    onScrubbingChange(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    const ratio = ratioFromEvent(e);
    const nextTime = ratio * duration;
    scrubTimeRef.current = nextTime;
    setScrubTime(nextTime);
    setHoverRatio(ratio);
  };

  const moveScrub = (e: PointerEvent<HTMLDivElement>) => {
    const ratio = ratioFromEvent(e);
    setHoverRatio(ratio);
    if (!canControl || !scrubbing || duration <= 0) return;
    onInteract();
    const nextTime = ratio * duration;
    scrubTimeRef.current = nextTime;
    setScrubTime(nextTime);
  };

  const endScrub = (e: PointerEvent<HTMLDivElement>, commit: boolean) => {
    if (!scrubbing) return;
    const target = scrubTimeRef.current;
    setScrubbing(false);
    onScrubbingChange(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture already ended.
    }
    if (commit && canControl && duration > 0) {
      onSeek(target);
    }
  };

  const onSeekKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      if (!canControl) {
        onControlDenied?.();
        return;
      }
      onSkip(e.key === "ArrowLeft" ? -5 : 5);
    }
  };

  // Horizontal volume slider: left = 0, right = 1.
  const volFromHorizontalEvent = (e: PointerEvent<HTMLDivElement>) => {
    return volRef.current ? playerRatio(volRef.current, e) : displayedVol;
  };

  const startVolDrag = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    onInteract();
    setVolDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    onVolume(Math.round(volFromHorizontalEvent(e) * 20) / 20);
  };

  const moveVolDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (!volDragging) return;
    onInteract();
    onVolume(Math.round(volFromHorizontalEvent(e) * 20) / 20);
  };

  const endVolDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (!volDragging) return;
    setVolDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture already ended.
    }
  };

  const onVolWheel = (e: WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const delta = e.deltaY < 0 ? 0.05 : -0.05;
    onVolume(Math.min(1, Math.max(0, Math.round((displayedVol + delta) * 20) / 20)));
  };

  const onVolKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowLeft") {
      e.preventDefault();
      onVolume(Math.max(0, Math.round((displayedVol - 0.05) * 20) / 20));
    } else if (e.key === "ArrowUp" || e.key === "ArrowRight") {
      e.preventDefault();
      onVolume(Math.min(1, Math.round((displayedVol + 0.05) * 20) / 20));
    } else if (e.key === "Home") {
      e.preventDefault();
      onVolume(0);
    } else if (e.key === "End") {
      e.preventDefault();
      onVolume(1);
    }
  };

  const toggleMenu = (kind: Exclude<PlayerMenu, "none">) => {
    onInteract();
    onActiveMenuChange(activeMenu === kind ? "none" : kind);
  };
  const closeMenu = () => onActiveMenuChange("none");

  const audioItems = audioTracks.map((track) => (
                    <button
                      key={track.track_id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={audioTrack === track.track_id}
                      className={cx(styles.popItem, audioTrack === track.track_id && styles.popSelected)}
                      onClick={() => {
                        onSelectAudio(track.track_id);
                        onActiveMenuChange("none");
                      }}
                    >
                      <span>{track.label}</span>
                      {audioTrack === track.track_id && <Check aria-hidden />}
                    </button>
                  ));

  const speedItems = PLAYBACK_SPEEDS.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    role="menuitemradio"
                    aria-checked={playbackRate === rate}
                    className={cx(styles.popItem, playbackRate === rate && styles.popSelected)}
                    onClick={() => {
                      onSpeed(rate);
                      onActiveMenuChange("none");
                    }}
                  >
                    <span>{rate === 1 ? local("Normal") : `${rate}x`}</span>
                    {playbackRate === rate && <Check aria-hidden />}
                  </button>
                ));

  const captions = local("CC");
  const ccLabel = activeSub
    ? subtitles.offsetMs !== 0 || subtitles.dirty
      ? `${captions} ${formatSubtitleOffset(subtitles.offsetMs)}`
      : activeSub.language
        ? `${captions} · ${activeSub.language.slice(0, 2).toUpperCase()}`
        : captions
    : captions;

  return (
    <div className={cx(styles.bar, Boolean(panel) && styles.barWithPanel)} onClick={(e) => e.stopPropagation()}>
      {panel}
      <div
        ref={trackRef}
        className={cx(styles.scrub, scrubbing && styles.scrubbing)}
        role="slider"
        tabIndex={0}
        aria-label={local("Seek timeline")}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(shownTime)}
        aria-valuetext={`${formatClock(shownTime)} / ${formatClock(duration)}`}
        aria-disabled={!canControl || undefined}
        onPointerDown={startScrub}
        onPointerMove={moveScrub}
        onPointerUp={(e) => endScrub(e, true)}
        onPointerCancel={(e) => endScrub(e, false)}
        onPointerLeave={() => {
          if (!scrubbing) setHoverRatio(null);
        }}
        onKeyDown={onSeekKeyDown}
      >
        {hoverTime !== null && hoverRatio !== null && (
          <div
            className={cx(styles.tooltip, hoverChapter && styles.tooltipChapter)}
            style={{
              left: hoverChapter
                ? `clamp(68px, ${hoverRatio * 100}%, calc(100% - 68px))`
                : `clamp(28px, ${hoverRatio * 100}%, calc(100% - 28px))`,
            }}
          >
            {hoverChapter && <span className={styles.tooltipTitle}>{local(hoverChapter.title)}</span>}
            <span className={styles.tooltipTime}>{formatClock(hoverTime)}</span>
          </div>
        )}
        <div className={styles.track}>
          <div className={styles.buffered} style={{ width: `${bufferedPct}%` }} />
          <div className={styles.filled} style={{ width: `${playedPct}%` }} />
          {duration > 0 &&
            chapters.map((ch, i) => {
              if (ch.kind === "chapter") return null;
              const leftPct = Math.min(100, Math.max(0, (ch.start_secs / duration) * 100));
              const rightPct = Math.min(100, Math.max(leftPct, (ch.end_secs / duration) * 100));
              const widthPct = rightPct - leftPct;
              if (widthPct <= 0) return null;
              return (
                <div
                  key={`band-${i}-${ch.start_secs}`}
                  className={cx(
                    styles.chapterBand,
                    ch.kind === "intro" && styles.chapterIntro,
                    ch.kind === "recap" && styles.chapterRecap,
                    ch.kind === "credits" && styles.chapterCredits,
                  )}
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                />
              );
            })}
          {chapterTicks.map((t) => (
            <div key={`tick-${t}`} className={styles.chapterTick} style={{ left: `${(t / duration) * 100}%` }} />
          ))}
          <div className={styles.thumb} style={{ left: `${playedPct}%` }} />
        </div>
      </div>

      <div className={styles.row}>
        <div className={styles.left}>
          <button
            type="button"
            className={styles.iconBtn}
            aria-label={paused ? local("Play") : canControl ? local("Pause") : local("Request pause")}
            title={paused ? local("Play (Space)") : canControl ? local("Pause (Space)") : local("Request pause")}
            onClick={onTogglePlay}
          >
            {paused ? (
              <svg viewBox="0 0 24 24" width="21" height="21" fill="currentColor" aria-hidden="true">
                <path d="M6.5 5.14v13.72a1 1 0 0 0 1.53.85l11-6.86a1 1 0 0 0 0-1.7l-11-6.86A1 1 0 0 0 6.5 5.14z" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="21" height="21" fill="currentColor" aria-hidden="true">
                <rect x="6" y="5" width="4.5" height="14" rx="1.2" />
                <rect x="13.5" y="5" width="4.5" height="14" rx="1.2" />
              </svg>
            )}
          </button>

          {showSkip && (
            <>
              <button
                type="button"
                className={cx(styles.iconBtn, styles.hideXs)}
                aria-label={local("Rewind 10 seconds")}
                title={local("Rewind 10s (J)")}
                onClick={() => onSkip(-10)}
              >
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                  <path d="M3 3v5h5" />
                  <text x="12" y="15" textAnchor="middle" fill="currentColor" stroke="none" fontSize="7.5" fontWeight="700">
                    10
                  </text>
                </svg>
              </button>

              <button
                type="button"
                className={cx(styles.iconBtn, styles.hideXs)}
                aria-label={local("Forward 10 seconds")}
                title={local("Forward 10s (L)")}
                onClick={() => onSkip(10)}
              >
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
                  <path d="M21 3v5h-5" />
                  <text x="12" y="15" textAnchor="middle" fill="currentColor" stroke="none" fontSize="7.5" fontWeight="700">
                    10
                  </text>
                </svg>
              </button>
            </>
          )}

          <div className={cx(styles.vol, volDragging && styles.volDragging)} onWheel={onVolWheel}>
            <button
              type="button"
              className={styles.iconBtn}
              aria-label={muted || volume === 0 ? local("Unmute") : local("Mute")}
              title={`${local("Volume")} ${volPct}% (${local("M to mute")})`}
              onClick={onToggleMute}
            >
              {muted || volume === 0 ? (
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <line x1="23" y1="9" x2="17" y2="15" />
                  <line x1="17" y1="9" x2="23" y2="15" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                  {volume > 0.5 && <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />}
                </svg>
              )}
            </button>

            <div
              ref={volRef}
              className={styles.volHorizontal}
              role="slider"
              tabIndex={0}
              aria-label={local("Volume")}
              aria-orientation="horizontal"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={volPct}
              aria-valuetext={`${volPct}%`}
              title={`${local("Volume")} ${volPct}%`}
              onPointerDown={startVolDrag}
              onPointerMove={moveVolDrag}
              onPointerUp={endVolDrag}
              onPointerCancel={endVolDrag}
              onKeyDown={onVolKeyDown}
            >
              <div className={styles.volTrackH}>
                <div className={styles.volFillH} style={{ width: `${volPct}%` }} />
                <div className={styles.volThumbH} style={{ left: `${volPct}%` }} />
              </div>
            </div>
          </div>

          <span className={styles.time}>
            {formatClock(shownTime)} <span className={styles.timeDim}>/ {formatClock(duration)}</span>
          </span>
        </div>

        <div className={styles.right}>
          {hasEpisodes && (
            <button
              type="button"
              className={cx(styles.pillBtn, activeMenu === "episodes" && styles.btnActive)}
              data-menu-zone
              aria-label={local("Episodes")}
              aria-expanded={activeMenu === "episodes"}
              title={local("Episodes (E)")}
              onClick={() => toggleMenu("episodes")}
            >
              <ListVideo aria-hidden />
              <span className={styles.hideSm}>{local("Episodes")}</span>
            </button>
          )}

          {audioTracks.length > 1 && (
            <div className={styles.menuWrap} data-menu-zone>
              <button
                type="button"
                className={cx(styles.pillBtn, activeMenu === "audio" && styles.btnActive)}
                aria-label={local("Audio tracks")}
                aria-expanded={activeMenu === "audio"}
                onClick={() => toggleMenu("audio")}
              >
                <Volume2 aria-hidden />
                <span className={styles.hideSm}>{local("Audio")}</span>
              </button>
              {activeMenu === "audio" &&
                (sheet ? (
                  <PlayerSheet placement={sheet} title={local("Audio")} onClose={closeMenu}>
                    <div className={styles.sheetList} role="menu" aria-label={local("Audio tracks")}>
                      {audioItems}
                    </div>
                  </PlayerSheet>
                ) : (
                  <div className={styles.popover} role="menu" aria-label={local("Audio tracks")} data-menu-panel>
                    <div className={styles.popTitle}>{local("Audio")}</div>
                    {audioItems}
                  </div>
                ))}
            </div>
          )}

          <div className={styles.menuWrap} data-menu-zone>
            <button
              type="button"
              className={cx(
                styles.pillBtn,
                (activeMenu === "subtitles" || subtitles.activeTrackId !== null) && styles.btnActive,
              )}
              aria-label={local("Subtitles")}
              aria-expanded={activeMenu === "subtitles"}
              title={local("Subtitles & appearance (C)")}
              onClick={() => toggleMenu("subtitles")}
            >
              <Captions aria-hidden />
              <span>{ccLabel}</span>
            </button>
            {activeMenu === "subtitles" &&
              (sheet ? (
                <PlayerSheet placement={sheet} title={local("Subtitles")} onClose={closeMenu}>
                  <SubtitleSettingsPopover
                    inSheet
                    subtitles={subtitles}
                    style={subtitleStyle}
                    onSelectSubtitle={onSelectSubtitle}
                    onNudgeSubtitle={(deltaMs) => {
                      onInteract();
                      onNudgeSubtitle(deltaMs);
                    }}
                    onResetSubtitle={() => {
                      onInteract();
                      onResetSubtitle();
                    }}
                    onStyleChange={(next) => {
                      onInteract();
                      onSubtitleStyleChange(next);
                    }}
                    translateConfigured={translateConfigured}
                    translateJob={translateJob}
                    translateSubmitting={translateSubmitting}
                    translateError={translateError}
                    onTranslateSubtitle={onTranslateSubtitle}
                  />
                </PlayerSheet>
              ) : (
                <SubtitleSettingsPopover
                  subtitles={subtitles}
                  style={subtitleStyle}
                  onSelectSubtitle={onSelectSubtitle}
                  onNudgeSubtitle={(deltaMs) => {
                    onInteract();
                    onNudgeSubtitle(deltaMs);
                  }}
                  onResetSubtitle={() => {
                    onInteract();
                    onResetSubtitle();
                  }}
                  onStyleChange={(next) => {
                    onInteract();
                    onSubtitleStyleChange(next);
                  }}
                  translateConfigured={translateConfigured}
                  translateJob={translateJob}
                  translateSubmitting={translateSubmitting}
                  translateError={translateError}
                  onTranslateSubtitle={onTranslateSubtitle}
                />
              ))}
          </div>

          {showSpeed && (
            <div className={cx(styles.menuWrap, styles.hideCompact)} data-menu-zone>
              <button
                type="button"
                className={cx(styles.pillBtn, (activeMenu === "speed" || playbackRate !== 1) && styles.btnActive)}
                aria-label={local("Playback speed")}
                aria-expanded={activeMenu === "speed"}
                title={local("Speed ([ / ])")}
                onClick={() => toggleMenu("speed")}
              >
                {playbackRate}x
              </button>
              {activeMenu === "speed" &&
                (sheet ? (
                  <PlayerSheet placement={sheet} title={local("Speed")} onClose={closeMenu}>
                    <div className={styles.sheetList} role="menu" aria-label={local("Playback speed")}>
                      {speedItems}
                    </div>
                  </PlayerSheet>
                ) : (
                  <div className={styles.popover} role="menu" aria-label={local("Playback speed")} data-menu-panel>
                    <div className={styles.popTitle}>{local("Speed")}</div>
                    {speedItems}
                  </div>
                ))}
            </div>
          )}

          <button
            type="button"
            className={cx(styles.iconBtn, styles.hideCompact, fillMode && styles.btnActive)}
            aria-label={fillMode ? local("Fit screen") : local("Fill screen")}
            title={fillMode ? local("Fit screen") : local("Fill screen (Zoom)")}
            onClick={onToggleFill}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="5" width="18" height="14" rx="2" />
              {fillMode ? <path d="M8 9l-2 3 2 3M16 9l2 3-2 3" /> : <path d="M9 12h6M12 9v6" />}
            </svg>
          </button>

          {pipSupported && (
            <button
              type="button"
              className={cx(styles.iconBtn, styles.hideXs)}
              aria-label={local("Mini player")}
              title={local("Mini player (P)")}
              onClick={onTogglePip}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <rect x="12" y="11" width="7" height="5" rx="1" fill="currentColor" />
              </svg>
            </button>
          )}

          {showTheater && (
            <button
              type="button"
              className={cx(styles.iconBtn, styles.hideXs, theater && styles.btnActive)}
              aria-label={theater ? local("Default view") : local("Theater mode")}
              aria-pressed={theater}
              title={theater ? local("Default view (T)") : local("Theater mode (T)")}
              onClick={onToggleTheater}
            >
              <RectangleHorizontal aria-hidden />
            </button>
          )}

          <button
            type="button"
            className={styles.iconBtn}
            aria-label={fullscreen ? local("Exit fullscreen") : local("Fullscreen")}
            title={fullscreen ? local("Exit fullscreen (F)") : local("Fullscreen (F)")}
            onClick={onToggleFullscreen}
          >
            {fullscreen ? (
              <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
              </svg>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
