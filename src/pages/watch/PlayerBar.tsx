import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Captions, Check, Minus, Plus, Volume2 } from "lucide-react";
import type { AudioTrackResponse } from "@/api";
import { cx } from "@/lib/cx";
import { formatClock } from "@/lib/format";
import { formatSubtitleOffset, type SubtitleState } from "./playback";
import styles from "./Player.module.scss";

export const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;
export type PlayerMenu = "none" | "speed" | "audio" | "subtitles";

const SUB_STEP_MS = 100;
const SUB_BIG_STEP_MS = 500;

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
  hasPrev: boolean;
  hasNext: boolean;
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
  onToggleFill: () => void;
  onTogglePip: () => void;
  onToggleFullscreen: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onInteract: () => void;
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
  hasPrev,
  hasNext,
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
  onToggleFill,
  onTogglePip,
  onToggleFullscreen,
  onPrev,
  onNext,
  onInteract,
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

  const volFromEvent = (e: PointerEvent<HTMLDivElement>) => {
    const el = volRef.current;
    if (!el) return muted ? 0 : volume;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
  };

  const startVolDrag = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    onInteract();
    setVolDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    onVolume(Math.round(volFromEvent(e) * 20) / 20);
  };

  const moveVolDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (!volDragging) return;
    onInteract();
    onVolume(Math.round(volFromEvent(e) * 20) / 20);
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

  const onVolKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const cur = muted ? 0 : volume;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      onVolume(Math.max(0, Math.round((cur - 0.05) * 20) / 20));
    } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      onVolume(Math.min(1, Math.round((cur + 0.05) * 20) / 20));
    } else if (e.key === "Home") {
      e.preventDefault();
      onVolume(0);
    } else if (e.key === "End") {
      e.preventDefault();
      onVolume(1);
    }
  };

  const displayedVol = muted ? 0 : volume;

  const toggleMenu = (kind: Exclude<PlayerMenu, "none">) => {
    onInteract();
    onActiveMenuChange(activeMenu === kind ? "none" : kind);
  };

  return (
    <div className={styles.bar} onClick={(e) => e.stopPropagation()} onPointerMove={onInteract}>
      <div
        ref={trackRef}
        className={cx(styles.scrub, scrubbing && styles.scrubbing)}
        role="slider"
        tabIndex={0}
        aria-label="Seek timeline"
        aria-valuemin={0}
        aria-valuemax={Math.floor(duration)}
        aria-valuenow={Math.floor(shownTime)}
        onPointerDown={startScrub}
        onPointerMove={moveScrub}
        onPointerUp={endScrub}
        onPointerCancel={endScrub}
        onPointerLeave={() => setHoverRatio(null)}
        onKeyDown={onSeekKeyDown}
      >
        {hoverTime !== null && hoverRatio !== null && (
          <div className={styles.tooltip} style={{ left: `${Math.min(95, Math.max(5, hoverRatio * 100))}%` }}>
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
            onClick={() => {
              onInteract();
              onTogglePlay();
            }}
          >
            {paused ? (
              <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
                <path d="M8 5.14v13.72a1 1 0 0 0 1.53.85l11-6.86a1 1 0 0 0 0-1.7l-11-6.86A1 1 0 0 0 8 5.14z" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
                <rect x="6" y="5" width="4" height="14" rx="1" />
                <rect x="14" y="5" width="4" height="14" rx="1" />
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

          <div className={styles.vol}>
            <button
              type="button"
              className={styles.iconBtn}
              aria-label={muted || volume === 0 ? "Unmute" : "Mute"}
              title="Mute (M)"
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
              className={cx(styles.volSlider, volDragging && styles.volDragging)}
              role="slider"
              tabIndex={0}
              aria-label="Volume"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(displayedVol * 100)}
              aria-valuetext={`${Math.round(displayedVol * 100)}%`}
              onPointerDown={startVolDrag}
              onPointerMove={moveVolDrag}
              onPointerUp={endVolDrag}
              onPointerCancel={endVolDrag}
              onKeyDown={onVolKeyDown}
            >
              <div className={styles.volTrack}>
                <div className={styles.volFill} style={{ width: `${displayedVol * 100}%` }} />
                <div className={styles.volThumb} style={{ left: `${displayedVol * 100}%` }} />
              </div>
            </div>
          </div>

          <span className={styles.time}>
            {formatClock(shownTime)} <span className={styles.timeDim}>/ {formatClock(duration)}</span>
          </span>
        </div>

        <div className={styles.right}>
          {hasPrev && (
            <button
              type="button"
              className={styles.iconBtn}
              aria-label="Previous episode"
              title="Previous episode"
              onClick={() => onPrev?.()}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
                <rect x="4" y="5" width="2.5" height="14" rx="1" />
                <path d="M19 5.5v13L9 12l10-6.5z" />
              </svg>
            </button>
          )}

          {hasNext && (
            <button
              type="button"
              className={styles.iconBtn}
              aria-label="Next episode"
              title="Next episode (N)"
              onClick={() => onNext?.()}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
                <path d="M5 5.5v13L15 12 5 5.5z" />
                <rect x="17.5" y="5" width="2.5" height="14" rx="1" />
              </svg>
            </button>
          )}

          {audioTracks.length > 1 && (
            <div className={styles.menuWrap}>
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
              {activeMenu === "audio" && (
                <div className={styles.popover} role="menu" aria-label="Audio tracks">
                  <div className={styles.popTitle}>Audio</div>
                  {audioTracks.map((track) => (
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
                  ))}
                </div>
              )}
            </div>
          )}

          {subtitles.tracks.length > 0 && (
            <div className={styles.menuWrap}>
              <button
                type="button"
                className={cx(
                  styles.pillBtn,
                  (activeMenu === "subtitles" || subtitles.activeTrackId !== null) && styles.btnActive,
                )}
                aria-label="Subtitles"
                aria-expanded={activeMenu === "subtitles"}
                title="Subtitles & timing (C)"
                onClick={() => toggleMenu("subtitles")}
              >
                <Captions aria-hidden />
                <span>
                  {activeSub
                    ? subtitles.offsetMs !== 0 || subtitles.dirty
                      ? `CC ${formatSubtitleOffset(subtitles.offsetMs)}`
                      : "CC"
                    : "CC"}
                </span>
              </button>
              {activeMenu === "subtitles" && (
                <div className={cx(styles.popover, styles.subPopover)} role="menu" aria-label="Subtitles">
                  <div className={styles.popTitle}>Subtitles</div>
                  {subtitles.activeTrackId !== null && (
                    <div className={styles.syncSection}>
                      <span className={styles.syncLabel}>Timing (shared)</span>
                      <div className={styles.subSync} role="group" aria-label="Subtitle timing">
                        <button
                          type="button"
                          className={styles.syncButton}
                          aria-label="Subtitles earlier"
                          title="Earlier 0.1s (Shift-click: 0.5s)"
                          onClick={(e) => {
                            onInteract();
                            onNudgeSubtitle(-(e.shiftKey ? SUB_BIG_STEP_MS : SUB_STEP_MS));
                          }}
                        >
                          <Minus aria-hidden />
                        </button>
                        <button
                          type="button"
                          className={cx(styles.syncOffset, subtitles.dirty && styles.syncDirty)}
                          title="Click to reset timing to 0.0s"
                          onClick={() => {
                            onInteract();
                            onResetSubtitle();
                          }}
                        >
                          {formatSubtitleOffset(subtitles.offsetMs)}
                        </button>
                        <button
                          type="button"
                          className={styles.syncButton}
                          aria-label="Subtitles later"
                          title="Later 0.1s (Shift-click: 0.5s)"
                          onClick={(e) => {
                            onInteract();
                            onNudgeSubtitle(e.shiftKey ? SUB_BIG_STEP_MS : SUB_STEP_MS);
                          }}
                        >
                          <Plus aria-hidden />
                        </button>
                      </div>
                    </div>
                  )}

                  <div className={styles.popList}>
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={subtitles.activeTrackId === null}
                      className={cx(styles.popItem, subtitles.activeTrackId === null && styles.popSelected)}
                      onClick={() => {
                        onSelectSubtitle(null);
                        onActiveMenuChange("none");
                      }}
                    >
                      <span>Off</span>
                      {subtitles.activeTrackId === null && <Check aria-hidden />}
                    </button>
                    {subtitles.tracks.map((track) => (
                      <button
                        key={track.track_id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={subtitles.activeTrackId === track.track_id}
                        className={cx(styles.popItem, subtitles.activeTrackId === track.track_id && styles.popSelected)}
                        onClick={() => {
                          onSelectSubtitle(track.track_id);
                        }}
                      >
                        <span>{track.label}</span>
                        {subtitles.activeTrackId === track.track_id && <Check aria-hidden />}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className={styles.menuWrap}>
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
            {activeMenu === "speed" && (
              <div className={styles.popover} role="menu" aria-label="Playback speed">
                <div className={styles.popTitle}>Speed</div>
                {PLAYBACK_SPEEDS.map((rate) => (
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
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            className={cx(styles.iconBtn, fillMode && styles.btnActive)}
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
              aria-label="Picture in Picture"
              title="Picture in Picture (P)"
              onClick={onTogglePip}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <rect x="12" y="11" width="7" height="5" rx="1" fill="currentColor" />
              </svg>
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
