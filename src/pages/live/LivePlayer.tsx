import { openPhonePlayer } from "@/components/player/landscape";
import { isIPhone, useIPhonePlayer } from "@/components/player/iphone";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import Hls, { ErrorTypes, Events } from "hls.js";
import {
  ChevronDown,
  ChevronUp,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCw,
  Volume2,
  VolumeX,
} from "lucide-react";
import { api, ApiError, type ErrorCode, type LiveChannel, type LiveProgramme } from "@/api";
import { useMiniWindow } from "@/components/player/NowPlaying";
import { cx } from "@/lib/cx";
import { timeRange } from "@/lib/live";
import { readPlayerPrefs, writePlayerPrefs } from "@/pages/watch/playerPrefs";
import { ChannelLogo } from "./ChannelLogo";
import styles from "./LivePlayer.module.scss";

/**
 * Live HLS: start about three seconds behind the edge and never drift far
 * from it. Set in seconds, not segments: a segment is half a second and the
 * playlist keeps sixteen seconds.
 */
const HLS_CONFIG = {
  liveSyncDuration: 3,
  liveMaxLatencyDuration: 14,
  maxBufferLength: 12,
  backBufferLength: 6,
  manifestLoadingTimeOut: 20_000,
  levelLoadingTimeOut: 20_000,
  fragLoadingTimeOut: 20_000,
  manifestLoadingMaxRetry: 3,
  lowLatencyMode: false,
};
/** Hide the controls after this long without a touch or mouse move. */
const IDLE_MS = 3000;
/** Typed digits wait this long for the next one, as on a TV remote. */
const NUMBER_ENTRY_MS = 1300;
/** A stream that ended on the server is opened again this many times in a row. */
const MAX_RETUNES = 3;
/** Further behind live than this shows the "Go live" button. */
const BEHIND_SECS = 8;
const M3U8 = "application/vnd.apple.mpegurl";

type NativeFullscreenVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

type Phase = { kind: "tuning" } | { kind: "playing" } | { kind: "error"; title: string; message: string };

export interface LivePlayerProps {
  channel: LiveChannel;
  expanded: boolean;
  setExpanded: (value: boolean) => void;
  programme: LiveProgramme | null;
  /** Channel up (+1) or down (-1). */
  onStep: (step: 1 | -1) => void;
  /** A channel number typed on the keyboard. */
  onNumber: (number: number) => void;
  /** Playing on in the small window in the corner: only the picture, no controls or keys. */
  mini?: boolean;
}

/**
 * The live TV player: tunes the channel on the server, waits for its first
 * segments, then plays with hls.js (or the browser's own HLS on iPhone).
 */
export function LivePlayer({ channel, expanded, setExpanded, programme, onStep, onNumber, mini = false }: LivePlayerProps) {
  const miniRef = useRef(mini);
  miniRef.current = mini;
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  useIPhonePlayer(videoRef, channel.name, "", channel.logo);
  const hlsRef = useRef<Hls | null>(null);
  const retunes = useRef(0);
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<Phase>({ kind: "tuning" });
  const [paused, setPaused] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [needsUnmute, setNeedsUnmute] = useState(false);
  const [prefs, setPrefs] = useState(readPlayerPrefs);
  const [nativeFullscreen, setFullscreen] = useState(false);
  const fullscreen = expanded || nativeFullscreen;
  const [active, setActive] = useState(true);
  const [behind, setBehind] = useState(false);
  const [typed, setTyped] = useState("");
  const idleTimer = useRef<number | undefined>(undefined);

  // Tune in whenever the channel changes, or on "Try again".
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const controller = new AbortController();
    let viewer: string | null = null;
    setPhase({ kind: "tuning" });
    setBuffering(false);
    setBehind(false);

    const leave = () => {
      if (!viewer) return;
      const pass = viewer;
      viewer = null;
      void api.leaveLive(pass, true).catch(() => undefined);
    };
    window.addEventListener("pagehide", leave);

    void (async () => {
      try {
        const watch = await api.watchLive(channel.id);
        viewer = watch.viewer;
        if (controller.signal.aborted) return leave();
        await waitForPlaylist(watch.playlist, controller.signal);
        if (controller.signal.aborted) return;
        if (Hls.isSupported()) {
          const hls = new Hls(HLS_CONFIG);
          hlsRef.current = hls;
          hls.on(Events.ERROR, (_event, data) => {
            if (!data.fatal) return;
            if (data.type === ErrorTypes.MEDIA_ERROR) {
              hls.recoverMediaError();
              return;
            }
            // The server stopped this stream (404) or its tuner broke off (502): open it again.
            const code = data.response?.code;
            if ((code === 404 || code === 502) && retunes.current < MAX_RETUNES) {
              retunes.current += 1;
              setAttempt((n) => n + 1);
              return;
            }
            setPhase({
              kind: "error",
              title: "The channel stopped.",
              message: "The stream from the TV relay broke off. Try again in a moment.",
            });
          });
          hls.loadSource(watch.playlist);
          hls.attachMedia(video);
        } else if (video.canPlayType(M3U8)) {
          video.src = watch.playlist;
        } else {
          setPhase({ kind: "error", title: "This browser cannot play live TV.", message: "Try Safari, Chrome or Firefox." });
          return;
        }
        await startPlayback(video, () => setNeedsUnmute(true));
      } catch (error) {
        if (controller.signal.aborted) return;
        setPhase(failure(error));
      }
    })();

    return () => {
      controller.abort();
      window.removeEventListener("pagehide", leave);
      hlsRef.current?.destroy();
      hlsRef.current = null;
      video.removeAttribute("src");
      video.load();
      leave();
    };
  }, [channel.id, attempt]);

  // Keep the video element in step with the saved volume.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = prefs.volume;
    video.muted = prefs.muted;
  }, [prefs.volume, prefs.muted]);

  const savePrefs = useCallback((change: Partial<{ volume: number; muted: boolean }>) => {
    setPrefs((current) => {
      const next = { ...current, ...change };
      writePlayerPrefs(next);
      return next;
    });
  }, []);

  const goLive = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const edge = hlsRef.current?.liveSyncPosition ?? liveEdge(video);
    if (edge !== null && Number.isFinite(edge)) video.currentTime = edge;
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      // Paused live TV resumes at the live edge; what was missed is gone from the server.
      if (isBehind(video, hlsRef.current)) goLive();
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, [goLive]);

  const toggleMute = useCallback(() => {
    setNeedsUnmute(false);
    savePrefs({ muted: !prefs.muted || prefs.volume === 0, volume: prefs.volume === 0 ? 1 : prefs.volume });
  }, [prefs.muted, prefs.volume, savePrefs]);

  const unmute = useCallback(() => {
    setNeedsUnmute(false);
    savePrefs({ muted: false });
    const video = videoRef.current;
    if (video) {
      video.muted = false;
      void video.play().catch(() => undefined);
    }
  }, [savePrefs]);

  const toggleFullscreen = useCallback(async () => {
    if (expanded) return setExpanded(false);
    const root = rootRef.current;
    const video = videoRef.current as NativeFullscreenVideo | null;
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
    } else if (await openPhonePlayer(video)) {
      return;
    } else if (isIPhone) {
      setExpanded(true);
    } else if (root && typeof root.requestFullscreen === "function") {
      await root.requestFullscreen().catch(() => undefined);
    } else {
      // iPhone has no fullscreen for elements, only for the video itself.
      video?.webkitEnterFullscreen?.();
    }
  }, [expanded, setExpanded]);

  const miniWindow = useMiniWindow();
  // The app's own corner window where there is one, the browser's elsewhere.
  const togglePictureInPicture = useCallback(async () => {
    if (miniWindow.available) {
      miniWindow.open();
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    if (document.pictureInPictureElement) await document.exitPictureInPicture().catch(() => undefined);
    else await video.requestPictureInPicture().catch(() => undefined);
  }, [miniWindow]);

  useEffect(() => {
    const follow = () => setFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener("fullscreenchange", follow);
    return () => document.removeEventListener("fullscreenchange", follow);
  }, []);

  // Controls show on any movement and fade while playing undisturbed.
  const wake = useCallback(() => {
    setActive(true);
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => setActive(false), IDLE_MS);
  }, []);
  useEffect(() => () => window.clearTimeout(idleTimer.current), []);

  // Number keys pick a channel, as on a remote.
  useEffect(() => {
    if (!typed) return;
    const timer = window.setTimeout(() => {
      onNumber(Number(typed));
      setTyped("");
    }, NUMBER_ENTRY_MS);
    return () => window.clearTimeout(timer);
  }, [typed, onNumber]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (miniRef.current || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTyping(event.target)) return;
      const key = event.key;
      if (/^\d$/.test(key)) {
        setTyped((current) => (current + key).slice(-3));
      } else if (key === "Enter" && typed) {
        onNumber(Number(typed));
        setTyped("");
      } else if (key === " " || key === "k") {
        togglePlay();
      } else if (key === "m") {
        toggleMute();
      } else if (key === "f") {
        void toggleFullscreen();
      } else if (key === "PageUp" || key === "ChannelUp" || (key === "ArrowUp" && document.fullscreenElement)) {
        onStep(1);
      } else if (key === "PageDown" || key === "ChannelDown" || (key === "ArrowDown" && document.fullscreenElement)) {
        onStep(-1);
      } else {
        return;
      }
      event.preventDefault();
      wake();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNumber, onStep, toggleFullscreen, toggleMute, togglePlay, typed, wake]);

  const video = videoRef.current;
  const showControls = active || paused || phase.kind !== "playing";
  const canPictureInPicture =
    !isIPhone && (miniWindow.available || document.pictureInPictureEnabled);

  return (
    <div
      ref={rootRef}
      className={cx(styles.player, fullscreen && styles.fullscreen, !showControls && styles.idle)}
      onPointerMove={wake}
      onPointerDown={wake}
    >
      <video
        ref={videoRef}
        className={styles.video}
        playsInline
        disablePictureInPicture={isIPhone}
        autoPlay
        onPlaying={() => {
          retunes.current = 0;
          setPhase({ kind: "playing" });
          setBuffering(false);
          setPaused(false);
          wake();
        }}
        onWaiting={() => setBuffering(true)}
        onPause={() => setPaused(true)}
        onPlay={() => setPaused(false)}
        onTimeUpdate={(event) => setBehind(isBehind(event.currentTarget, hlsRef.current))}
        onVolumeChange={(event) => {
          const target = event.currentTarget;
          if (target.muted !== prefs.muted || Math.abs(target.volume - prefs.volume) > 0.01) {
            savePrefs({ muted: target.muted, volume: target.volume });
          }
        }}
        onClick={mini ? undefined : () => (showControls ? togglePlay() : wake())}
        onDoubleClick={mini ? undefined : () => void toggleFullscreen()}
      />

      {!mini && (
        <>

          {phase.kind === "tuning" && (
            <div className={styles.tuning} role="status">
              <ChannelLogo channel={channel} size="lg" className={styles.tuningLogo} />
              <span className={styles.spinner} aria-hidden />
              <p className={styles.tuningText}>Tuning {channel.name}…</p>
            </div>
          )}

          {phase.kind === "playing" && buffering && !paused && <span className={cx(styles.spinner, styles.buffering)} aria-hidden />}

          {phase.kind === "error" && (
            <div className={styles.failure} role="alert">
              <p className={styles.failureTitle}>{phase.title}</p>
              <p className={styles.failureText}>{phase.message}</p>
              <button
                type="button"
                className={styles.retry}
                onClick={() => {
                  retunes.current = 0;
                  setAttempt((n) => n + 1);
                }}
              >
                <RotateCw aria-hidden /> Try again
              </button>
            </div>
          )}

          {needsUnmute && phase.kind === "playing" && (
            <button type="button" className={styles.unmute} onClick={unmute}>
              <VolumeX aria-hidden /> Tap for sound
            </button>
          )}

          {typed && (
            <div className={styles.numberEntry} aria-live="polite">
              {typed.padEnd(Math.max(typed.length, 2), "–")}
            </div>
          )}

          <div className={styles.topHud}>
            <div className={styles.channelTag}>
              <span className={styles.livePill}>
                <span className={styles.liveDot} aria-hidden />
                Live
              </span>
              <span className={styles.channelNumber}>{channel.number}</span>
              <span className={styles.channelName}>{channel.name}</span>
            </div>
          </div>

          <div className={styles.bar}>
            {programme && (
              <div className={styles.programme}>
                <div className={styles.programmeText}>
                  <span className={styles.programmeTitle}>{programme.title}</span>
                  <span className={styles.programmeTime}>{timeRange(programme)}</span>
                </div>
              </div>
            )}
            <div className={styles.row}>
              <div className={styles.group}>
                <button type="button" className={styles.iconBtn} onClick={togglePlay} aria-label={paused ? "Play" : "Pause"}>
                  {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
                </button>
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={toggleMute}
                  aria-label={prefs.muted || prefs.volume === 0 ? "Turn sound on" : "Mute"}
                >
                  {prefs.muted || prefs.volume === 0 ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={prefs.muted ? 0 : prefs.volume}
                  aria-label="Volume"
                  className={styles.volume}
                  style={{ "--level": `${(prefs.muted ? 0 : prefs.volume) * 100}%` } as CSSProperties}
                  onChange={(event) => {
                    setNeedsUnmute(false);
                    savePrefs({ volume: Number(event.target.value), muted: Number(event.target.value) === 0 });
                  }}
                />
                {behind ? (
                  <button type="button" className={styles.pillBtn} onClick={goLive}>
                    <span className={styles.liveDotMuted} aria-hidden /> Go live
                  </button>
                ) : (
                  <span className={styles.atLive}>
                    <span className={styles.liveDot} aria-hidden /> Live
                  </span>
                )}
              </div>
              <div className={styles.group}>
                <button type="button" className={styles.iconBtn} onClick={() => onStep(-1)} aria-label="Channel down" title="Channel down (Page Down)">
                  <ChevronDown aria-hidden />
                </button>
                <button type="button" className={styles.iconBtn} onClick={() => onStep(1)} aria-label="Channel up" title="Channel up (Page Up)">
                  <ChevronUp aria-hidden />
                </button>
                {canPictureInPicture && video && (
                  <button type="button" className={styles.iconBtn} onClick={() => void togglePictureInPicture()} aria-label="Mini player" title="Mini player">
                    <PictureInPicture2 aria-hidden />
                  </button>
                )}
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={() => void toggleFullscreen()}
                  aria-label={fullscreen ? "Leave fullscreen" : "Fullscreen"}
                >
                  {fullscreen ? <Minimize aria-hidden /> : <Maximize aria-hidden />}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Waits until the server's playlist lists its first segments. The server
 * holds each request while the channel starts, and answers not_ready when
 * that takes longer.
 */
async function waitForPlaylist(url: string, signal: AbortSignal): Promise<void> {
  for (let tries = 0; tries < 3; tries += 1) {
    const response = await fetch(url, { signal, cache: "no-store", credentials: "same-origin" });
    if (response.ok) return;
    const body = (await response.json().catch(() => null)) as { error?: string; code?: ErrorCode } | null;
    if (response.status === 503 && body?.code === "not_ready") continue;
    throw new ApiError(response.status, body?.error ?? `${response.status} ${response.statusText}`, body?.code);
  }
  throw new ApiError(503, "The channel did not start in time.", "not_ready");
}

/** Plays with sound when the browser allows it, else muted with a prompt for sound. */
async function startPlayback(video: HTMLVideoElement, askForSound: () => void): Promise<void> {
  try {
    await video.play();
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotAllowedError") {
      video.muted = true;
      await video.play().catch(() => undefined);
      askForSound();
    }
  }
}

function failure(error: unknown): Phase {
  if (error instanceof ApiError) {
    switch (error.code) {
      case "tuners_busy":
        return {
          kind: "error",
          title: "Every tuner is busy.",
          message: `${error.message}. One frees up a few seconds after someone stops watching.`,
        };
      case "not_ready":
        return { kind: "error", title: "The channel did not start.", message: "It may be off the air right now. Try again or pick another channel." };
      case "tuner_failed":
        return { kind: "error", title: "The channel could not play.", message: error.message };
      case "unknown_channel":
        return { kind: "error", title: "This channel is gone.", message: "It is no longer in the channel list." };
      default:
        return { kind: "error", title: "The channel could not open.", message: error.message };
    }
  }
  return { kind: "error", title: "The channel could not open.", message: error instanceof Error ? error.message : String(error) };
}

function liveEdge(video: HTMLVideoElement): number | null {
  const ranges = video.seekable;
  return ranges.length > 0 ? ranges.end(ranges.length - 1) - 4 : null;
}

function isBehind(video: HTMLVideoElement, hls: Hls | null): boolean {
  const edge = hls?.liveSyncPosition ?? liveEdge(video);
  return edge !== null && edge !== undefined && edge - video.currentTime > BEHIND_SECS;
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}
