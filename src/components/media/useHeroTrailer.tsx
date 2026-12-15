import { autoplayTrailers, saveTrailerVolume, trailerVolume } from "./trailerPrefs";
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
import { label, useLanguage } from "@/app/Language";
import buttonStyles from "@/components/ui/Button.module.scss";
import { Button } from "@/components/ui/Button";
import { cx } from "@/lib/cx";
import styles from "@/components/media/Hero.module.scss";
import { BannerTrailer, type BannerTrailerHandle, type TrailerPlaybackState } from "./BannerTrailer";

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
  onTogglePlay,
  onSeekTo,
  onSeekBy,
  onToggleMute,
  onChangeVolume,
  onShrink,
  onStop,
}: {
  title: string;
  language: "en" | "vi";
  muted: boolean;
  volume: number;
  shrinking: boolean;
  playback: TrailerPlaybackState;
  onTogglePlay: () => void;
  onSeekTo: (seconds: number) => void;
  onSeekBy: (delta: number) => void;
  onToggleMute: () => void;
  onChangeVolume: (next: number) => void;
  onShrink: () => void;
  onStop: () => void;
}) {
  const [hudVisible, setHudVisible] = useState(true);
  const [hoverChrome, setHoverChrome] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [scrubPreview, setScrubPreview] = useState<{ ratio: number; seconds: number } | null>(null);
  const [hoverPreview, setHoverPreview] = useState<{ ratio: number; seconds: number } | null>(null);
  const [pulse, setPulse] = useState<{ kind: "play" | "pause"; seq: number } | null>(null);
  const scrubRef = useRef<HTMLDivElement>(null);
  const idleTimerRef = useRef<number>(0);
  const pulseTimerRef = useRef<number>(0);

  const duration = playback.duration;
  const shownTime = scrubbing && scrubPreview ? scrubPreview.seconds : playback.currentTime;
  const playedPct = duration > 0 ? Math.min(100, Math.max(0, (shownTime / duration) * 100)) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, Math.max(0, (playback.buffered / duration) * 100)) : 0;
  const keepHud = playback.paused || hoverChrome || scrubbing;
  const showHud = hudVisible || keepHud;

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

  const actionsRef = useRef({
    paused: playback.paused,
    muted,
    volume,
    onTogglePlay,
    onSeekBy,
    onToggleMute,
    onChangeVolume,
    onShrink,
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
  const controlRef = useRef<BannerTrailerHandle | null>(null);
  const [preview, setPreview] = useState<{
    id: typeof id;
    mode: "waiting" | "playing" | "stopped" | "unavailable";
    muted: boolean;
    expanded?: boolean;
    shrinking?: boolean;
    ready?: boolean;
  }>({ id, mode: "waiting", muted: true });
  if (preview.id !== id) setPreview({ id, mode: "waiting", muted: true });
  const mode = preview.id === id ? preview.mode : "waiting";
  const [autoplay] = useState(autoplayTrailers);
  const manual = mode === "waiting" && !autoplay;
  const ready = preview.id === id && preview.ready;
  const trailerMuted = preview.muted;
  const showTrailer = id !== undefined && mode === "playing";
  const inViewRef = useRef(true);
  useEffect(() => {
    if (id === undefined || mode !== "waiting" || manual) return;
    let timer: number;
    function schedule() {
      window.clearTimeout(timer);
      if (isIPhone && document.hidden) return;
      timer = window.setTimeout(() => {
        if ((!isIPhone || !document.hidden) && inViewRef.current) {
          setPreview({ id, mode: "playing", muted: true });
        }
      }, 1600);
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
    else setPreview({ id, mode: "playing", muted: false, ready: true });
  }
  function handleToggleMute() {
    if (trailerMuted || volume <= 0) {
      if (volume <= 0) {
        setVolumeState(0.7);
        saveTrailerVolume(0.7);
      }
      setPreview((p) => ({ ...p, muted: false }));
    } else {
      setPreview((p) => ({ ...p, muted: true }));
    }
  }
  function handleVolumeChange(next: number) {
    const clamped = clampVolume(next);
    if (clamped > 0) {
      setVolumeState(clamped);
      saveTrailerVolume(clamped);
      setPreview((p) => (p.muted ? { ...p, muted: false } : p));
    } else {
      setPreview((p) => (p.muted ? p : { ...p, muted: true }));
    }
  }
  const handleProgress = useCallback((state: TrailerPlaybackState) => {
    setPlayback(state);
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
        active
        manual={manual}
        onReady={() => setPreview((p) => (p.id === id && !p.ready ? { ...p, ready: true } : p))}
        expanded={expanded}
        muted={trailerMuted}
        volume={volume}
        controlRef={controlRef}
        onProgress={handleProgress}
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
          onTogglePlay={() => controlRef.current?.togglePlay()}
          onSeekTo={(seconds) => controlRef.current?.seekTo(seconds)}
          onSeekBy={(delta) => controlRef.current?.seekBy(delta)}
          onToggleMute={handleToggleMute}
          onChangeVolume={handleVolumeChange}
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
