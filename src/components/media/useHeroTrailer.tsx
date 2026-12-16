import {
  autoplayTrailers,
  saveTrailerMuted,
  saveTrailerVolume,
  subscribeTrailerPrefs,
  trailerMuted as savedTrailerMuted,
  trailerVolume,
} from "./trailerPrefs";
import { isIPhone, useIPhoneBackground } from "@/components/player/iphone";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { TrailerItem } from "@/api";
import { label, useLanguage } from "@/app/Language";
import buttonStyles from "@/components/ui/Button.module.scss";
import { Button } from "@/components/ui/Button";
import { cx } from "@/lib/cx";
import styles from "@/components/media/Hero.module.scss";
import {
  BannerTrailer,
  fetchTrailerAlternates,
  prefetchTrailer,
  preloadHls,
  readTrailerAlternatesCache,
  type BannerTrailerHandle,
  type TrailerPlaybackState,
  type TrailerQualityState,
} from "./BannerTrailer";

function clampVolume(value: number) {
  return Math.min(1, Math.max(0, Math.round(value * 100) / 100));
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function TrailerVolumeControl({
  muted,
  volume,
  alwaysOpen = false,
  onToggleMute,
  onChangeVolume,
  onInteract,
}: {
  muted: boolean;
  volume: number;
  alwaysOpen?: boolean;
  onToggleMute: () => void;
  onChangeVolume: (next: number) => void;
  onInteract?: () => void;
}) {
  const pillRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const effectiveMuted = muted || volume <= 0;
  const displayed = effectiveMuted ? 0 : volume;
  const pct = Math.round(displayed * 100);
  const Icon = effectiveMuted ? VolumeX : displayed <= 0.5 ? Volume1 : Volume2;
  const muteLabel = effectiveMuted ? "Unmute trailer" : "Mute trailer";

  const latestRef = useRef({ displayed, onChangeVolume, onInteract });
  latestRef.current = { displayed, onChangeVolume, onInteract };

  useEffect(() => {
    const node = pillRef.current;
    if (!node || isIPhone) return;
    function onWheel(event: WheelEvent) {
      event.preventDefault();
      event.stopPropagation();
      const step = event.deltaY < 0 ? 0.05 : -0.05;
      latestRef.current.onInteract?.();
      latestRef.current.onChangeVolume(clampVolume(latestRef.current.displayed + step));
    }
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, []);

  if (isIPhone) {
    return (
      <button
        type="button"
        className={styles.trailerBtn}
        aria-label={muteLabel}
        title={muteLabel}
        onClick={() => {
          onInteract?.();
          onToggleMute();
        }}
      >
        <Icon aria-hidden />
      </button>
    );
  }

  function ratioFromPointer(event: ReactPointerEvent<HTMLDivElement>) {
    const rect = sliderRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return displayed;
    return clampVolume((event.clientX - rect.left) / rect.width);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    event.stopPropagation();
    onInteract?.();
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
    onChangeVolume(ratioFromPointer(event));
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!dragging) return;
    onInteract?.();
    onChangeVolume(ratioFromPointer(event));
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (!dragging) return;
    setDragging(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Capture may already be released.
    }
  }

  function onSliderKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      onInteract?.();
      onChangeVolume(clampVolume(displayed + 0.05));
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      onInteract?.();
      onChangeVolume(clampVolume(displayed - 0.05));
    } else if (event.key === "Home") {
      event.preventDefault();
      event.stopPropagation();
      onInteract?.();
      onChangeVolume(0);
    } else if (event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      onInteract?.();
      onChangeVolume(1);
    } else if (event.key === "m" || event.key === "M") {
      event.preventDefault();
      event.stopPropagation();
      onInteract?.();
      onToggleMute();
    }
  }

  return (
    <div
      ref={pillRef}
      className={cx(styles.trailerVolume, alwaysOpen && styles.trailerVolumePinned)}
      data-dragging={dragging ? "true" : undefined}
      data-open={!effectiveMuted ? "true" : undefined}
    >
      <div className={styles.trailerVolumeDrawer}>
        <div
          ref={sliderRef}
          className={styles.trailerVolSlider}
          role="slider"
          tabIndex={0}
          aria-label="Trailer volume"
          aria-orientation="horizontal"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          aria-valuetext={`${pct}%`}
          title={`Volume ${pct}%`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onSliderKeyDown}
        >
          <div className={styles.trailerVolTrack}>
            <div className={styles.trailerVolFill} style={{ width: `${pct}%` }} />
            <div className={styles.trailerVolThumb} style={{ left: `${pct}%` }} />
          </div>
        </div>
        <span className={styles.trailerVolPct} aria-hidden>
          {pct}%
        </span>
      </div>
      <button
        type="button"
        className={styles.trailerVolBtn}
        aria-label={muteLabel}
        title={`${muteLabel} (${pct}%)`}
        onClick={() => {
          onInteract?.();
          onToggleMute();
        }}
      >
        <Icon aria-hidden />
      </button>
    </div>
  );
}

function TrailerTheater({
  title,
  language,
  muted,
  volume,
  shrinking,
  playback,
  quality,
  alternates,
  activeTrailerKey,
  onSelectTrailer,
  onTogglePlay,
  onSeekTo,
  onSeekBy,
  onToggleMute,
  onChangeVolume,
  onSelectQuality,
  onShrink,
  onStop,
}: {
  title: string;
  language: "en" | "vi";
  muted: boolean;
  volume: number;
  shrinking: boolean;
  playback: TrailerPlaybackState;
  quality: TrailerQualityState;
  alternates: readonly TrailerItem[];
  activeTrailerKey: string | null;
  onSelectTrailer: (key: string) => void;
  onTogglePlay: () => void;
  onSeekTo: (seconds: number) => void;
  onSeekBy: (delta: number) => void;
  onToggleMute: () => void;
  onChangeVolume: (next: number) => void;
  onSelectQuality: (height: number | null) => void;
  onShrink: () => void;
  onStop: () => void;
}) {
  const [hudVisible, setHudVisible] = useState(true);
  const [hoverChrome, setHoverChrome] = useState(false);
  const [qualityOpen, setQualityOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [scrubPreview, setScrubPreview] = useState<{ ratio: number; seconds: number } | null>(null);
  const [hoverPreview, setHoverPreview] = useState<{ ratio: number; seconds: number } | null>(null);
  const [pulse, setPulse] = useState<{ kind: "play" | "pause"; seq: number } | null>(null);
  const scrubRef = useRef<HTMLDivElement>(null);
  const qualityMenuRef = useRef<HTMLDivElement>(null);
  const switcherMenuRef = useRef<HTMLDivElement>(null);
  const idleTimerRef = useRef<number>(0);
  const pulseTimerRef = useRef<number>(0);

  const duration = playback.duration;
  const shownTime = scrubbing && scrubPreview ? scrubPreview.seconds : playback.currentTime;
  const playedPct = duration > 0 ? Math.min(100, Math.max(0, (shownTime / duration) * 100)) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, Math.max(0, (playback.buffered / duration) * 100)) : 0;
  const hasSwitcher = alternates.length > 1;
  const activeIdx = hasSwitcher
    ? Math.max(0, alternates.findIndex((item) => item.key === activeTrailerKey))
    : 0;
  const activeItem = hasSwitcher ? alternates[activeIdx] : null;
  const keepHud = playback.paused || hoverChrome || scrubbing || qualityOpen || switcherOpen;
  const showHud = hudVisible || keepHud;
  const qualityBadge =
    quality.selectedHeight !== null
      ? (quality.options.find((o) => o.height === quality.selectedHeight)?.label ?? `${quality.selectedHeight}p`)
      : quality.activeHeight !== null
        ? (quality.activeHeight >= 2160 ? "4K" : `${quality.activeHeight}p`)
        : "HD";

  useEffect(() => {
    if (!qualityOpen && !switcherOpen) return;
    function onOutside(event: PointerEvent) {
      const target = event.target as Node;
      if (qualityOpen && !qualityMenuRef.current?.contains(target)) setQualityOpen(false);
      if (switcherOpen && !switcherMenuRef.current?.contains(target)) setSwitcherOpen(false);
    }
    document.addEventListener("pointerdown", onOutside);
    return () => document.removeEventListener("pointerdown", onOutside);
  }, [qualityOpen, switcherOpen]);

  const wakeHud = useCallback(() => {
    setHudVisible(true);
    window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => {
      setHudVisible(false);
    }, 2800);
  }, []);

  useEffect(() => {
    wakeHud();
    return () => {
      window.clearTimeout(idleTimerRef.current);
      window.clearTimeout(pulseTimerRef.current);
    };
  }, [wakeHud]);

  useEffect(() => {
    if (keepHud) {
      window.clearTimeout(idleTimerRef.current);
      setHudVisible(true);
    } else {
      wakeHud();
    }
  }, [keepHud, wakeHud]);

  const stepTrailer = useCallback(
    (delta: number) => {
      if (alternates.length < 2) return;
      const next = alternates[(activeIdx + delta + alternates.length) % alternates.length];
      if (next) {
        onSelectTrailer(next.key);
        wakeHud();
      }
    },
    [alternates, activeIdx, onSelectTrailer, wakeHud],
  );

  const actionsRef = useRef({
    paused: playback.paused,
    muted,
    volume,
    onTogglePlay,
    onSeekBy,
    onToggleMute,
    onChangeVolume,
    onShrink,
    stepTrailer,
    wakeHud,
  });
  actionsRef.current = {
    paused: playback.paused,
    muted,
    volume,
    onTogglePlay,
    onSeekBy,
    onToggleMute,
    onChangeVolume,
    onShrink,
    stepTrailer,
    wakeHud,
  };

  function triggerPlayToggle() {
    const nextKind = actionsRef.current.paused ? "play" : "pause";
    setPulse((prev) => ({ kind: nextKind, seq: (prev?.seq ?? 0) + 1 }));
    window.clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = window.setTimeout(() => setPulse(null), 520);
    actionsRef.current.onTogglePlay();
    actionsRef.current.wakeHud();
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const inSlider = target?.getAttribute("role") === "slider";
      if (event.key === "Escape" || event.key === "f" || event.key === "F") {
        event.preventDefault();
        actionsRef.current.onShrink();
      } else if (event.key === " " || event.key === "k" || event.key === "K") {
        if (target?.tagName === "BUTTON" && event.key === " ") return;
        event.preventDefault();
        triggerPlayToggle();
      } else if (event.key === "m" || event.key === "M") {
        event.preventDefault();
        actionsRef.current.wakeHud();
        actionsRef.current.onToggleMute();
      } else if (!inSlider && event.key === "ArrowLeft") {
        event.preventDefault();
        actionsRef.current.wakeHud();
        actionsRef.current.onSeekBy(-5);
      } else if (!inSlider && event.key === "ArrowRight") {
        event.preventDefault();
        actionsRef.current.wakeHud();
        actionsRef.current.onSeekBy(5);
      } else if (!inSlider && event.key === "ArrowUp") {
        event.preventDefault();
        actionsRef.current.wakeHud();
        const base = actionsRef.current.muted ? 0 : actionsRef.current.volume;
        actionsRef.current.onChangeVolume(clampVolume(base + 0.05));
      } else if (!inSlider && event.key === "ArrowDown") {
        event.preventDefault();
        actionsRef.current.wakeHud();
        const base = actionsRef.current.muted ? 0 : actionsRef.current.volume;
        actionsRef.current.onChangeVolume(clampVolume(base - 0.05));
      } else if (event.key === "[" || event.key === "P") {
        event.preventDefault();
        actionsRef.current.stepTrailer(-1);
      } else if (event.key === "]" || event.key === "N") {
        event.preventDefault();
        actionsRef.current.stepTrailer(1);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  function scrubInfoFromPointer(event: ReactPointerEvent<HTMLDivElement>) {
    const rect = scrubRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || duration <= 0) return null;
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    return { ratio, seconds: ratio * duration };
  }

  function onScrubDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (duration <= 0) return;
    event.stopPropagation();
    wakeHud();
    const info = scrubInfoFromPointer(event);
    if (!info) return;
    setScrubbing(true);
    setScrubPreview(info);
    event.currentTarget.setPointerCapture(event.pointerId);
    onSeekTo(info.seconds);
  }

  function onScrubMove(event: ReactPointerEvent<HTMLDivElement>) {
    const info = scrubInfoFromPointer(event);
    if (!info) return;
    if (event.pointerType === "mouse") setHoverPreview(info);
    if (!scrubbing) return;
    wakeHud();
    setScrubPreview(info);
    onSeekTo(info.seconds);
  }

  function onScrubUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (!scrubbing) return;
    setScrubbing(false);
    setScrubPreview(null);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore if capture already released.
    }
  }

  function onScrubKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (duration <= 0) return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      event.stopPropagation();
      wakeHud();
      onSeekBy(5);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      event.stopPropagation();
      wakeHud();
      onSeekBy(-5);
    } else if (event.key === "Home") {
      event.preventDefault();
      event.stopPropagation();
      wakeHud();
      onSeekTo(0);
    } else if (event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      wakeHud();
      onSeekTo(duration);
    }
  }

  function onStagePointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse") {
      if (event.button !== 0) return;
      triggerPlayToggle();
    } else {
      if (hudVisible && !playback.paused) {
        window.clearTimeout(idleTimerRef.current);
        setHudVisible(false);
      } else {
        wakeHud();
      }
    }
  }

  const trailerTag = label("Trailer", language);
  const stopLabel = label("Stop trailer", language);
  const shrinkLabel = language === "vi" ? "Thu nhỏ giới thiệu" : "Exit fullscreen";
  const playLabel = playback.paused
    ? (language === "vi" ? "Phát tiếp" : "Play")
    : (language === "vi" ? "Tạm dừng" : "Pause");

  return (
    <div
      className={cx(styles.trailerTheater, !showHud && styles.theaterIdle, shrinking && styles.theaterClosing)}
      data-hud={showHud && !shrinking ? "visible" : "hidden"}
      onPointerMove={(event) => {
        if (event.pointerType === "mouse") wakeHud();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const focusables = event.currentTarget.querySelectorAll<HTMLElement>('button, [role="slider"]');
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey ? event.target === first : event.target === last) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }}
    >
      <div
        className={styles.theaterStage}
        onPointerUp={onStagePointerUp}
        onDoubleClick={(event) => {
          event.stopPropagation();
          onShrink();
        }}
      />

      {playback.paused ? (
        <button
          type="button"
          className={styles.theaterCenterPlay}
          aria-label={playLabel}
          title={playLabel}
          onClick={triggerPlayToggle}
        >
          <Play aria-hidden />
        </button>
      ) : (
        pulse && (
          <div key={pulse.seq} className={styles.theaterPulse} aria-hidden>
            {pulse.kind === "play" ? <Play /> : <Pause />}
          </div>
        )
      )}

      <header
        className={styles.theaterTop}
        onPointerEnter={() => setHoverChrome(true)}
        onPointerLeave={() => setHoverChrome(false)}
      >
        <div className={styles.theaterIdentity}>
          <span className={styles.theaterPill}>
            <Clapperboard aria-hidden />
            {trailerTag}
          </span>
          {title && <span className={styles.theaterTitle}>{title}</span>}
        </div>
        <div className={styles.theaterTopActions}>
          {hasSwitcher && (
            <div ref={switcherMenuRef} className={styles.theaterSwitcher}>
              <div className={styles.theaterSwitcherPill}>
                <button
                  type="button"
                  className={styles.theaterSwitcherStep}
                  aria-label={language === "vi" ? "Trailer trước" : "Previous trailer"}
                  title={language === "vi" ? "Trailer trước ([)" : "Previous trailer ([)"}
                  onClick={() => stepTrailer(-1)}
                >
                  <ChevronLeft aria-hidden />
                </button>
                <button
                  type="button"
                  className={styles.theaterSwitcherTrigger}
                  aria-label={language === "vi" ? "Chọn trailer khác" : "Switch trailer"}
                  aria-expanded={switcherOpen}
                  aria-haspopup="menu"
                  title={activeItem?.name}
                  onClick={() => {
                    wakeHud();
                    setQualityOpen(false);
                    setSwitcherOpen((open) => !open);
                  }}
                >
                  <span className={styles.theaterSwitcherCount}>
                    {activeIdx + 1}/{alternates.length}
                  </span>
                  {activeItem?.name && (
                    <span className={styles.theaterSwitcherName}>{activeItem.name}</span>
                  )}
                  <ChevronDown
                    className={cx(styles.theaterSwitcherCaret, switcherOpen && styles.theaterSwitcherCaretOpen)}
                    aria-hidden
                  />
                </button>
                <button
                  type="button"
                  className={styles.theaterSwitcherStep}
                  aria-label={language === "vi" ? "Trailer tiếp theo" : "Next trailer"}
                  title={language === "vi" ? "Trailer tiếp theo (])" : "Next trailer (])"}
                  onClick={() => stepTrailer(1)}
                >
                  <ChevronRight aria-hidden />
                </button>
              </div>
              {switcherOpen && (
                <div className={styles.theaterSwitcherMenu} role="menu">
                  {alternates.map((item, idx) => {
                    const isActive = idx === activeIdx;
                    const badge =
                      item.kind && !item.name.toLowerCase().includes(item.kind.toLowerCase())
                        ? item.kind
                        : null;
                    const thumbUrl = `https://i.ytimg.com/vi/${encodeURIComponent(item.key)}/mqdefault.jpg`;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isActive}
                        className={cx(styles.theaterSwitcherOption, isActive && styles.theaterSwitcherActive)}
                        onClick={() => {
                          onSelectTrailer(item.key);
                          setSwitcherOpen(false);
                          wakeHud();
                        }}
                      >
                        <span className={styles.theaterSwitcherThumb}>
                          <img
                            src={thumbUrl}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className={styles.theaterSwitcherThumbImg}
                          />
                          <span className={styles.theaterSwitcherIdx}>{idx + 1}</span>
                          {isActive && (
                            <span className={styles.theaterSwitcherNow} aria-hidden>
                              <Play />
                            </span>
                          )}
                        </span>
                        <span className={styles.theaterSwitcherLabel}>
                          <span className={styles.theaterSwitcherItemTitle}>{item.name}</span>
                          <span className={styles.theaterSwitcherMeta}>
                            {isActive && (
                              <span className={styles.theaterSwitcherPlaying}>
                                {language === "vi" ? "Đang phát" : "Playing"}
                              </span>
                            )}
                            {badge && <span className={styles.theaterSwitcherTag}>{badge}</span>}
                          </span>
                        </span>
                        {isActive && <Check className={styles.theaterSwitcherCheck} aria-hidden />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          <button
            type="button"
            className={styles.trailerBtn}
            aria-label={stopLabel}
            title={stopLabel}
            onClick={onStop}
          >
            <X aria-hidden />
          </button>
        </div>
      </header>

      <footer
        className={styles.theaterBottom}
        onPointerEnter={() => setHoverChrome(true)}
        onPointerLeave={() => setHoverChrome(false)}
      >
        {duration > 0 && (
          <div
            ref={scrubRef}
            className={cx(styles.theaterScrub, scrubbing && styles.theaterScrubbing)}
            role="slider"
            tabIndex={0}
            aria-label="Seek trailer"
            aria-orientation="horizontal"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(shownTime)}
            aria-valuetext={`${formatTime(shownTime)} of ${formatTime(duration)}`}
            onPointerDown={onScrubDown}
            onPointerMove={onScrubMove}
            onPointerUp={onScrubUp}
            onPointerCancel={onScrubUp}
            onPointerLeave={() => setHoverPreview(null)}
            onKeyDown={onScrubKeyDown}
          >
            {(scrubPreview || hoverPreview) && (
              <span
                className={styles.theaterScrubTip}
                style={{ left: `${(scrubPreview ?? hoverPreview)!.ratio * 100}%` }}
                aria-hidden
              >
                {formatTime((scrubPreview ?? hoverPreview)!.seconds)}
              </span>
            )}
            <div className={styles.theaterScrubTrack}>
              <div className={styles.theaterScrubBuffered} style={{ width: `${bufferedPct}%` }} />
              <div className={styles.theaterScrubPlayed} style={{ width: `${playedPct}%` }} />
              <div className={styles.theaterScrubThumb} style={{ left: `${playedPct}%` }} />
            </div>
          </div>
        )}

        <div className={styles.theaterRow}>
          <div className={styles.theaterLeft}>
            <button
              type="button"
              className={styles.theaterBtn}
              aria-label={playLabel}
              title={`${playLabel} (Space)`}
              onClick={triggerPlayToggle}
            >
              {playback.paused ? <Play aria-hidden /> : <Pause aria-hidden />}
            </button>
            {duration > 0 && (
              <>
                <button
                  type="button"
                  className={cx(styles.theaterBtn, styles.theaterSkip)}
                  aria-label="Back 10 seconds"
                  title="-10s"
                  onClick={() => {
                    wakeHud();
                    onSeekBy(-10);
                  }}
                >
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                    <path d="M3 3v5h5" />
                    <text x="12" y="15.2" textAnchor="middle" fill="currentColor" stroke="none" fontSize="7.5" fontWeight="700">
                      10
                    </text>
                  </svg>
                </button>
                <button
                  type="button"
                  className={cx(styles.theaterBtn, styles.theaterSkip)}
                  aria-label="Forward 10 seconds"
                  title="+10s"
                  onClick={() => {
                    wakeHud();
                    onSeekBy(10);
                  }}
                >
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
                    <path d="M21 3v5h-5" />
                    <text x="12" y="15.2" textAnchor="middle" fill="currentColor" stroke="none" fontSize="7.5" fontWeight="700">
                      10
                    </text>
                  </svg>
                </button>
                <span className={styles.theaterTime}>
                  {formatTime(shownTime)}
                  <span>/</span>
                  {formatTime(duration)}
                </span>
              </>
            )}
          </div>

          <div className={styles.theaterRight}>
            {quality.options.length > 1 && (
              <div ref={qualityMenuRef} className={styles.theaterQuality}>
                <button
                  type="button"
                  className={styles.theaterQualityBtn}
                  aria-label={language === "vi" ? "Chất lượng video" : "Video quality"}
                  aria-expanded={qualityOpen}
                  aria-haspopup="menu"
                  title={language === "vi" ? `Chất lượng (${qualityBadge})` : `Quality (${qualityBadge})`}
                  onClick={() => {
                    wakeHud();
                    setSwitcherOpen(false);
                    setQualityOpen((open) => !open);
                  }}
                >
                  {qualityBadge}
                </button>
                {qualityOpen && (
                  <div className={styles.theaterQualityMenu} role="menu">
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={quality.selectedHeight === null}
                      className={cx(styles.theaterQualityOption, quality.selectedHeight === null && styles.theaterQualityActive)}
                      onClick={() => {
                        onSelectQuality(null);
                        setQualityOpen(false);
                        wakeHud();
                      }}
                    >
                      <span>{language === "vi" ? "Tự động" : "Auto"}</span>
                      {quality.selectedHeight === null && <Check aria-hidden />}
                    </button>
                    {quality.options.map((opt) => (
                      <button
                        key={opt.height}
                        type="button"
                        role="menuitemradio"
                        aria-checked={quality.selectedHeight === opt.height}
                        className={cx(
                          styles.theaterQualityOption,
                          quality.selectedHeight === opt.height && styles.theaterQualityActive,
                        )}
                        onClick={() => {
                          onSelectQuality(opt.height);
                          setQualityOpen(false);
                          wakeHud();
                        }}
                      >
                        <span>{opt.label}</span>
                        {quality.selectedHeight === opt.height && <Check aria-hidden />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <TrailerVolumeControl
              muted={muted}
              volume={volume}
              alwaysOpen
              onToggleMute={onToggleMute}
              onChangeVolume={onChangeVolume}
              onInteract={wakeHud}
            />
            <button
              type="button"
              className={styles.theaterBtn}
              aria-label={shrinkLabel}
              title={`${shrinkLabel} (Esc)`}
              onClick={onShrink}
            >
              <Minimize2 aria-hidden />
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

// A numeric library ID and an Explore slug resolve through the same player.
export function useHeroTrailer(id: number | string | undefined, fallbackKey?: string | null) {
  const { language } = useLanguage();
  const [volume, setVolumeState] = useState(trailerVolume);
  const [playback, setPlayback] = useState<TrailerPlaybackState>({
    currentTime: 0,
    duration: 0,
    buffered: 0,
    paused: false,
  });
  const [quality, setQuality] = useState<TrailerQualityState>({
    options: [],
    selectedHeight: null,
    activeHeight: null,
  });
  const [alternatesState, setAlternatesState] = useState<{
    id: typeof id;
    items: TrailerItem[];
    primaryKey: string | null;
    selectedKey: string | null;
    failedKeys: string[];
  }>(() => {
    const cached = id !== undefined ? readTrailerAlternatesCache(id) : null;
    return {
      id,
      items: cached?.items ?? [],
      primaryKey: cached?.primaryKey ?? null,
      selectedKey: null,
      failedKeys: [],
    };
  });
  if (alternatesState.id !== id) {
    const cached = id !== undefined ? readTrailerAlternatesCache(id) : null;
    setAlternatesState({
      id,
      items: cached?.items ?? [],
      primaryKey: cached?.primaryKey ?? null,
      selectedKey: null,
      failedKeys: [],
    });
  }
  const controlRef = useRef<BannerTrailerHandle | null>(null);
  const [preview, setPreview] = useState<{
    id: typeof id;
    mode: "waiting" | "playing" | "stopped" | "unavailable";
    muted: boolean;
    expanded?: boolean;
    shrinking?: boolean;
    ready?: boolean;
  }>(() => ({ id, mode: "waiting", muted: savedTrailerMuted() }));
  if (preview.id !== id) setPreview({ id, mode: "waiting", muted: savedTrailerMuted() });
  useEffect(() => {
    return subscribeTrailerPrefs(() => {
      setVolumeState(trailerVolume());
      setPreview((p) => {
        const nextMuted = savedTrailerMuted();
        return p.muted === nextMuted ? p : { ...p, muted: nextMuted };
      });
    });
  }, []);
  const mode = preview.id === id ? preview.mode : "waiting";
  const [autoplay] = useState(autoplayTrailers);
  const manual = mode === "waiting" && !autoplay;
  const ready = preview.id === id && preview.ready;
  const trailerMuted = preview.muted;
  const showTrailer = id !== undefined && mode === "playing";
  const inViewRef = useRef(true);
  useEffect(() => {
    if (id === undefined || mode !== "waiting" || manual) return;
    void preloadHls();
    void prefetchTrailer(id).catch(() => undefined);
    let timer: number;
    function schedule() {
      window.clearTimeout(timer);
      if (isIPhone && document.hidden) return;
      timer = window.setTimeout(() => {
        if ((!isIPhone || !document.hidden) && inViewRef.current) {
          setPreview({ id, mode: "playing", muted: savedTrailerMuted() });
        }
      }, 450);
    }
    schedule();
    if (isIPhone) document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [id, mode, manual]);
  const expanded = showTrailer && !!preview.expanded;
  const shrinking = expanded && !!preview.shrinking;
  const zoomLabel = expanded ? "Shrink trailer" : "Expand trailer";
  useEffect(() => {
    if (!expanded) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [expanded]);
  useEffect(() => {
    if (!expanded || id === undefined) return;
    let cancelled = false;
    void fetchTrailerAlternates(id)
      .then((res) => {
        if (cancelled) return;
        setAlternatesState((prev) =>
          prev.id === id
            ? { ...prev, items: res.items, primaryKey: res.primaryKey }
            : prev,
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [expanded, id]);
  const visibleAlternates =
    alternatesState.id === id
      ? alternatesState.items.filter((item) => !alternatesState.failedKeys.includes(item.key))
      : [];
  const activeTrailerKey =
    alternatesState.id === id
      ? (alternatesState.selectedKey ?? alternatesState.primaryKey ?? visibleAlternates[0]?.key ?? null)
      : null;
  const handleSelectTrailer = useCallback(
    (key: string) => {
      setAlternatesState((prev) => (prev.id === id ? { ...prev, selectedKey: key } : prev));
    },
    [id],
  );
  const handleAlternateError = useCallback(
    (failedKey: string) => {
      setAlternatesState((prev) => {
        if (prev.id !== id) return prev;
        const failedKeys = prev.failedKeys.includes(failedKey)
          ? prev.failedKeys
          : [...prev.failedKeys, failedKey];
        const remaining = prev.items.filter((item) => !failedKeys.includes(item.key));
        const nextKey =
          prev.primaryKey && !failedKeys.includes(prev.primaryKey)
            ? prev.primaryKey
            : (remaining[0]?.key ?? null);
        return { ...prev, failedKeys, selectedKey: nextKey };
      });
    },
    [id],
  );
  function stop() {
    setPreview({ id, mode: "stopped", muted: true, ready: true });
  }
  const finishShrink = useCallback(() => {
    setPreview((p) => (p.expanded || p.shrinking ? { ...p, expanded: false, shrinking: false } : p));
  }, []);
  function shrink() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finishShrink();
      return;
    }
    setPreview((p) => (p.expanded && !p.shrinking ? { ...p, shrinking: true } : p));
  }
  const stateRef = useRef({ id, showTrailer, expanded });
  stateRef.current = { id, showTrailer, expanded };
  const onViewportChange = useCallback((visible: boolean, scrolledPastTop: boolean) => {
    inViewRef.current = visible;
    if (!visible && scrolledPastTop && stateRef.current.showTrailer && !stateRef.current.expanded) {
      setPreview({ id: stateRef.current.id, mode: "stopped", muted: true, ready: true });
    }
  }, []);
  useIPhoneBackground(() => {
    if (showTrailer) stop();
  });
  function toggle() {
    if (showTrailer) stop();
    else {
      saveTrailerMuted(false);
      setPreview({ id, mode: "playing", muted: false, ready: true });
    }
  }
  function handleToggleMute() {
    if (trailerMuted || volume <= 0) {
      if (volume <= 0) {
        setVolumeState(0.7);
        saveTrailerVolume(0.7);
      }
      saveTrailerMuted(false);
      setPreview((p) => ({ ...p, muted: false }));
    } else {
      saveTrailerMuted(true);
      setPreview((p) => ({ ...p, muted: true }));
    }
  }
  function handleVolumeChange(next: number) {
    const clamped = clampVolume(next);
    if (clamped > 0) {
      setVolumeState(clamped);
      saveTrailerVolume(clamped);
      saveTrailerMuted(false);
      setPreview((p) => (p.muted ? { ...p, muted: false } : p));
    } else {
      saveTrailerMuted(true);
      setPreview((p) => (p.muted ? p : { ...p, muted: true }));
    }
  }
  const handleAutoplayMuted = useCallback(() => {
    setPreview((p) => (p.id === stateRef.current.id ? { ...p, muted: true } : p));
  }, []);
  const handleProgress = useCallback((state: TrailerPlaybackState) => {
    setPlayback(state);
  }, []);
  const handleQuality = useCallback((state: TrailerQualityState) => {
    setQuality(state);
  }, []);
  return {
    playing: showTrailer,
    expanded,
    shrinking,
    finishShrink,
    onViewportChange,
    layer: id !== undefined && (showTrailer || manual) && (
      <BannerTrailer
        key={id}
        titleId={id}
        fallbackKey={fallbackKey}
        selectedKey={alternatesState.id === id ? alternatesState.selectedKey : null}
        active
        manual={manual}
        onReady={() => setPreview((p) => (p.id === id && !p.ready ? { ...p, ready: true } : p))}
        expanded={expanded}
        muted={trailerMuted}
        volume={volume}
        controlRef={controlRef}
        onProgress={handleProgress}
        onQuality={handleQuality}
        onAutoplayMuted={handleAutoplayMuted}
        onAlternateError={handleAlternateError}
        onUnavailable={() => setPreview({ id, mode: "unavailable", muted: true })}
      />
    ),
    renderTheater: (title: string) =>
      expanded ? (
        <TrailerTheater
          title={title}
          language={language}
          muted={trailerMuted}
          volume={volume}
          shrinking={shrinking}
          playback={playback}
          quality={quality}
          alternates={visibleAlternates}
          activeTrailerKey={activeTrailerKey}
          onSelectTrailer={handleSelectTrailer}
          onTogglePlay={() => controlRef.current?.togglePlay()}
          onSeekTo={(seconds) => controlRef.current?.seekTo(seconds)}
          onSeekBy={(delta) => controlRef.current?.seekBy(delta)}
          onToggleMute={handleToggleMute}
          onChangeVolume={handleVolumeChange}
          onSelectQuality={(height) => controlRef.current?.setQuality(height)}
          onShrink={shrink}
          onStop={stop}
        />
      ) : null,
    controls: ready && (showTrailer ? (
      <div className={styles.trailerControls}>
        <TrailerVolumeControl
          muted={trailerMuted}
          volume={volume}
          onToggleMute={handleToggleMute}
          onChangeVolume={handleVolumeChange}
        />
        <button
          type="button"
          className={styles.trailerBtn + " " + buttonStyles.rose}
          aria-label={zoomLabel}
          title={zoomLabel}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            setPreview((p) => ({ ...p, expanded: !p.expanded }));
          }}
        >
          <Maximize2 aria-hidden />
        </button>
        <button
          type="button"
          className={styles.trailerBtn}
          aria-label={label("Stop trailer", language)}
          title={label("Stop trailer", language)}
          onClick={stop}
        >
          <X aria-hidden />
        </button>
      </div>
    ) : (
      <button
        type="button"
        className={styles.trailerBtn + " " + styles.trailerReplay}
        aria-label={label("Trailer", language)}
        title={label("Trailer", language)}
        onClick={toggle}
      >
        <Clapperboard aria-hidden />
      </button>
    )),
    button: ready && (
      <Button className={styles.trailerAction} size="lg" variant="secondary" icon={showTrailer ? X : Clapperboard} onClick={toggle}>
        {showTrailer ? "Stop trailer" : "Trailer"}
      </Button>
    ),
  };
}
