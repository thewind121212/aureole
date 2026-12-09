import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type WheelEvent } from "react";
import { Captions, Check, ListVideo, RectangleHorizontal, Volume2 } from "lucide-react";
import type { AudioTrackResponse } from "@/api";
import { cx } from "@/lib/cx";
import { formatClock } from "@/lib/format";
import { formatSubtitleOffset, type SubtitleState } from "./playback";
import type { SubtitleStyle } from "./playerPrefs";
import { PlayerSheet, type SheetPlacement } from "./PlayerSheet";
import { SubtitleSettingsPopover } from "./SubtitleSettingsPopover";
import styles from "./Player.module.scss";

export const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;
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
  subtitles: SubtitleState;
  subtitleStyle: SubtitleStyle;
  hasEpisodes: boolean;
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
  subtitles,
  subtitleStyle,
  hasEpisodes,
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
  onToggleFill,
  onTogglePip,
  onToggleFullscreen,
  onInteract,
  sheet,
  theater,
  showTheater,
  onToggleTheater,
}: PlayerBarProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const volRef = useRef<HTMLDivElement>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [scrubTime, setScrubTime] = useState(0);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const [volDragging, setVolDragging] = useState(false);

  const shownTime = scrubbing ? scrubTime : currentTime;
  const playedPct = duration > 0 ? Math.min(100, Math.max(0, (shownTime / duration) * 100)) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, Math.max(0, (bufferedEnd / duration) * 100)) : 0;
  const hoverTime = hoverRatio !== null && duration > 0 ? hoverRatio * duration : null;
  const activeSub = subtitles.tracks.find((t) => t.track_id === subtitles.activeTrackId) ?? null;
  const displayedVol = muted ? 0 : volume;
  const volPct = Math.round(displayedVol * 100);

  const ratioFromEvent = (e: PointerEvent<HTMLDivElement>): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
  };

  const startScrub = (e: PointerEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    e.stopPropagation();
    onInteract();
    onActiveMenuChange("none");
    setScrubbing(true);
    onScrubbingChange(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    const ratio = ratioFromEvent(e);
    const nextTime = ratio * duration;
    setScrubTime(nextTime);
    onSeek(nextTime);
  };

  const moveScrub = (e: PointerEvent<HTMLDivElement>) => {
    const ratio = ratioFromEvent(e);
    setHoverRatio(ratio);
    if (!scrubbing || duration <= 0) return;
    onInteract();
    const nextTime = ratio * duration;
    setScrubTime(nextTime);
    onSeek(nextTime);
  };

  const endScrub = (e: PointerEvent<HTMLDivElement>) => {
    if (!scrubbing) return;
    setScrubbing(false);
    onScrubbingChange(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture already ended.
    }
  };

  const onSeekKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      onSkip(-5);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      onSkip(5);
    }
  };

  // Vertical volume slider: bottom = 0, top = 1.
  const volFromVerticalEvent = (e: PointerEvent<HTMLDivElement>) => {
    const el = volRef.current;
    if (!el) return displayedVol;
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0) return 0;
    const fromBottom = (rect.bottom - e.clientY) / rect.height;
    return Math.min(1, Math.max(0, fromBottom));
  };

  const startVolDrag = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    onInteract();
    setVolDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    onVolume(Math.round(volFromVerticalEvent(e) * 20) / 20);
  };

  const moveVolDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (!volDragging) return;
    onInteract();
    onVolume(Math.round(volFromVerticalEvent(e) * 20) / 20);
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
                    <span>{rate === 1 ? "Normal" : `${rate}x`}</span>
                    {playbackRate === rate && <Check aria-hidden />}
                  </button>
                ));

  const ccLabel = activeSub
    ? subtitles.offsetMs !== 0 || subtitles.dirty
      ? `CC ${formatSubtitleOffset(subtitles.offsetMs)}`
      : activeSub.language
        ? `CC · ${activeSub.language.slice(0, 2).toUpperCase()}`
        : "CC"
    : "CC";

  return (
    <div className={cx(styles.bar, Boolean(panel) && styles.barWithPanel)} onClick={(e) => e.stopPropagation()}>
      {panel}
      <div
        ref={trackRef}
        className={cx(styles.scrub, scrubbing && styles.scrubbing)}
        role="slider"
        tabIndex={0}
        aria-label="Seek timeline"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(shownTime)}
        aria-valuetext={`${formatClock(shownTime)} of ${formatClock(duration)}`}
        onPointerDown={startScrub}
        onPointerMove={moveScrub}
        onPointerUp={endScrub}
        onPointerCancel={endScrub}
        onPointerLeave={() => {
          if (!scrubbing) setHoverRatio(null);
        }}
        onKeyDown={onSeekKeyDown}
      >
        {hoverTime !== null && hoverRatio !== null && (
          <div
            className={styles.tooltip}
            style={{ left: `clamp(28px, ${hoverRatio * 100}%, calc(100% - 28px))` }}
          >
            {formatClock(hoverTime)}
          </div>
        )}
        <div className={styles.track}>
          <div className={styles.buffered} style={{ width: `${bufferedPct}%` }} />
          <div className={styles.filled} style={{ width: `${playedPct}%` }} />
          <div className={styles.thumb} style={{ left: `${playedPct}%` }} />
        </div>
      </div>

      <div className={styles.row}>
        <div className={styles.left}>
          <button
            type="button"
            className={styles.iconBtn}
            aria-label={paused ? "Play" : "Pause"}
            title={paused ? "Play (Space)" : "Pause (Space)"}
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

          <button
            type="button"
            className={cx(styles.iconBtn, styles.hideXs)}
            aria-label="Rewind 10 seconds"
            title="Rewind 10s (J)"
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
            aria-label="Forward 10 seconds"
            title="Forward 10s (L)"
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

          <div className={cx(styles.vol, volDragging && styles.volOpen)} onWheel={onVolWheel}>
            <button
              type="button"
              className={styles.iconBtn}
              aria-label={muted || volume === 0 ? "Unmute" : "Mute"}
              title={`Volume ${volPct}% (M to mute)`}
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

            <div className={styles.volPop}>
              <span className={styles.volPct}>{volPct}</span>
              <div
                ref={volRef}
                className={cx(styles.volVertical, volDragging && styles.volDragging)}
                role="slider"
                tabIndex={0}
                aria-label="Volume"
                aria-orientation="vertical"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={volPct}
                aria-valuetext={`${volPct}%`}
                onPointerDown={startVolDrag}
                onPointerMove={moveVolDrag}
                onPointerUp={endVolDrag}
                onPointerCancel={endVolDrag}
                onKeyDown={onVolKeyDown}
              >
                <div className={styles.volTrackV}>
                  <div className={styles.volFillV} style={{ height: `${volPct}%` }} />
                  <div className={styles.volThumbV} style={{ bottom: `${volPct}%` }} />
                </div>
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
              aria-label="Episodes"
              aria-expanded={activeMenu === "episodes"}
              title="Episodes (E)"
              onClick={() => toggleMenu("episodes")}
            >
              <ListVideo aria-hidden />
              <span className={styles.hideSm}>Episodes</span>
            </button>
          )}

          {audioTracks.length > 1 && (
            <div className={styles.menuWrap} data-menu-zone>
              <button
                type="button"
                className={cx(styles.pillBtn, activeMenu === "audio" && styles.btnActive)}
                aria-label="Audio tracks"
                aria-expanded={activeMenu === "audio"}
                onClick={() => toggleMenu("audio")}
              >
                <Volume2 aria-hidden />
                <span className={styles.hideSm}>Audio</span>
              </button>
              {activeMenu === "audio" &&
                (sheet ? (
                  <PlayerSheet placement={sheet} title="Audio" onClose={closeMenu}>
                    <div className={styles.sheetList} role="menu" aria-label="Audio tracks">
                      {audioItems}
                    </div>
                  </PlayerSheet>
                ) : (
                  <div className={styles.popover} role="menu" aria-label="Audio tracks" data-menu-panel>
                    <div className={styles.popTitle}>Audio</div>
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
              aria-label="Subtitles"
              aria-expanded={activeMenu === "subtitles"}
              title="Subtitles & appearance (C)"
              onClick={() => toggleMenu("subtitles")}
            >
              <Captions aria-hidden />
              <span>{ccLabel}</span>
            </button>
            {activeMenu === "subtitles" &&
              (sheet ? (
                <PlayerSheet placement={sheet} title="Subtitles" onClose={closeMenu}>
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
                />
              ))}
          </div>

          <div className={cx(styles.menuWrap, styles.hideCompact)} data-menu-zone>
            <button
              type="button"
              className={cx(styles.pillBtn, (activeMenu === "speed" || playbackRate !== 1) && styles.btnActive)}
              aria-label="Playback speed"
              aria-expanded={activeMenu === "speed"}
              title="Speed ([ / ])"
              onClick={() => toggleMenu("speed")}
            >
              {playbackRate}x
            </button>
            {activeMenu === "speed" &&
              (sheet ? (
                <PlayerSheet placement={sheet} title="Speed" onClose={closeMenu}>
                  <div className={styles.sheetList} role="menu" aria-label="Playback speed">
                    {speedItems}
                  </div>
                </PlayerSheet>
              ) : (
                <div className={styles.popover} role="menu" aria-label="Playback speed" data-menu-panel>
                  <div className={styles.popTitle}>Speed</div>
                  {speedItems}
                </div>
              ))}
          </div>

          <button
            type="button"
            className={cx(styles.iconBtn, styles.hideCompact, fillMode && styles.btnActive)}
            aria-label={fillMode ? "Fit screen" : "Fill screen"}
            title={fillMode ? "Fit screen" : "Fill screen (Zoom)"}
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
              aria-label="Mini player"
              title="Mini player (P)"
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
              aria-label={theater ? "Default view" : "Theater mode"}
              aria-pressed={theater}
              title={theater ? "Default view (T)" : "Theater mode (T)"}
              onClick={onToggleTheater}
            >
              <RectangleHorizontal aria-hidden />
            </button>
          )}

          <button
            type="button"
            className={styles.iconBtn}
            aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}
            title={fullscreen ? "Exit fullscreen (F)" : "Fullscreen (F)"}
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
