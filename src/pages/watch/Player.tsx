import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { useNavigate } from "react-router";
import type { AudioTrackResponse, SessionResponse } from "@/api";
import { paths } from "@/app/paths";
import { cx } from "@/lib/cx";
import { headline, type LibraryItem } from "@/lib/library";
import { Playback, type Phase, type SubtitleState } from "./playback";
import { PLAYBACK_SPEEDS, PlayerBar, type PlayerMenu } from "./PlayerBar";
import { PlayerOverlays, type ResolutionBadge, type SeekFlash } from "./PlayerOverlays";
import styles from "./Player.module.scss";

interface PlayerProps {
  item: LibraryItem;
  startSecs: number;
  savedAudioTrack: number | null;
  savedSubtitleTrack: number | null;
  prev: LibraryItem | null;
  next: LibraryItem | null;
  backTo: string;
}

const PREFS_KEY = "aureole.player.prefs";
const HUD_IDLE_MS = 2_800;
const RESUME_BANNER_MS = 5_000;
const UP_NEXT_LEAD_SECS = 15;

const emptySubtitles: SubtitleState = {
  tracks: [],
  activeTrackId: null,
  offsetMs: 0,
  dirty: false,
  saving: false,
  notice: null,
};

function readPrefs(): { volume: number; muted: boolean; rate: number } {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { volume: 1, muted: false, rate: 1 };
    const parsed = JSON.parse(raw) as Partial<{ volume: number; muted: boolean; rate: number }>;
    return {
      volume: typeof parsed.volume === "number" && parsed.volume >= 0 && parsed.volume <= 1 ? parsed.volume : 1,
      muted: typeof parsed.muted === "boolean" ? parsed.muted : false,
      rate: typeof parsed.rate === "number" && parsed.rate >= 0.5 && parsed.rate <= 2 ? parsed.rate : 1,
    };
  } catch {
    return { volume: 1, muted: false, rate: 1 };
  }
}

function writePrefs(volume: number, muted: boolean, rate: number): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ volume, muted, rate }));
  } catch {
    // Ignore storage refusal in private browsing.
  }
}

function formatResolution(width: number, height: number): ResolutionBadge | null {
  if (height <= 0 || width <= 0) return null;
  if (height >= 2000 || width >= 3600) return { label: "4K", is4K: true };
  if (height >= 1400) return { label: "1440p", is4K: false };
  if (height >= 1000) return { label: "1080p", is4K: false };
  if (height >= 680) return { label: "720p", is4K: false };
  return { label: `${height}p`, is4K: false };
}

function describeStream(session: SessionResponse | null): string | null {
  if (!session) return null;
  if (session.decision === "DirectPlay") return "Direct Play";
  if (typeof session.decision === "object" && "DirectStreamRemux" in session.decision) return "Direct Stream";
  if (typeof session.decision === "object" && "Transcode" in session.decision) {
    return session.decision.Transcode.tier_name;
  }
  return null;
}

export function Player({ item, startSecs, savedAudioTrack, savedSubtitleTrack, prev, next, backTo }: PlayerProps) {
  const navigate = useNavigate();
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const playbackRef = useRef<Playback | null>(null);

  const initialPrefs = useRef(readPrefs()).current;
  const [phase, setPhase] = useState<Phase>({ kind: "starting" });
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [audioTracks, setAudioTracks] = useState<AudioTrackResponse[]>([]);
  const [audioTrack, setAudioTrack] = useState<number | null>(null);
  const [subtitles, setSubtitles] = useState<SubtitleState>(emptySubtitles);

  const [paused, setPaused] = useState(true);
  const [buffering, setBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(startSecs);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolumeState] = useState(initialPrefs.volume);
  const [muted, setMutedState] = useState(initialPrefs.muted);
  const [playbackRate, setPlaybackRateState] = useState(initialPrefs.rate);
  const [fillMode, setFillMode] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [pipSupported, setPipSupported] = useState(false);
  const [resolution, setResolution] = useState<ResolutionBadge | null>(null);
  const [savedAtSecs, setSavedAtSecs] = useState(0);

  const [hudVisible, setHudVisible] = useState(true);
  const [scrubbing, setScrubbing] = useState(false);
  const [activeMenu, setActiveMenu] = useState<PlayerMenu>("none");
  const [seekFlash, setSeekFlash] = useState<SeekFlash | null>(null);
  const [resumedAtSecs, setResumedAtSecs] = useState(startSecs > 5 ? Math.floor(startSecs) : 0);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);
  const [nextDismissed, setNextDismissed] = useState(false);

  const hudTimer = useRef<number | undefined>(undefined);
  const flashTimer = useRef<number | undefined>(undefined);
  const tapTimer = useRef<number | undefined>(undefined);
  const countdownTimer = useRef<number | undefined>(undefined);
  const seekSeq = useRef(0);
  const lastTap = useRef<{ time: number; side: "left" | "right" | "center" }>({ time: 0, side: "center" });

  // Refs for latest state inside timers/event listeners without re-binding.
  const stateRef = useRef({ paused, scrubbing, activeMenu, volume, muted, playbackRate, duration, currentTime });
  stateRef.current = { paused, scrubbing, activeMenu, volume, muted, playbackRate, duration, currentTime };

  const clearCountdown = useCallback(() => {
    window.clearInterval(countdownTimer.current);
    countdownTimer.current = undefined;
    setNextCountdown(null);
  }, []);

  const bumpHud = useCallback(() => {
    setHudVisible(true);
    window.clearTimeout(hudTimer.current);
    hudTimer.current = window.setTimeout(() => {
      const s = stateRef.current;
      if (!s.paused && !s.scrubbing && s.activeMenu === "none") {
        setHudVisible(false);
      }
    }, HUD_IDLE_MS);
  }, []);

  const goPrev = useCallback(() => {
    if (!prev) return;
    clearCountdown();
    navigate(paths.watch(prev.id), { replace: true });
  }, [clearCountdown, navigate, prev]);

  const goNext = useCallback(() => {
    if (!next) return;
    clearCountdown();
    navigate(paths.watch(next.id), { replace: true });
  }, [clearCountdown, navigate, next]);

  const startAutoNextCountdown = useCallback(() => {
    if (!next || nextDismissed) return;
    clearCountdown();
    setNextCountdown(6);
    countdownTimer.current = window.setInterval(() => {
      setNextCountdown((prevCount) => {
        if (prevCount === null) return null;
        if (prevCount <= 1) {
          clearCountdown();
          navigate(paths.watch(next.id), { replace: true });
          return null;
        }
        return prevCount - 1;
      });
    }, 1000);
  }, [clearCountdown, navigate, next, nextDismissed]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    bumpHud();
    if (video.paused) {
      clearCountdown();
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, [bumpHud, clearCountdown]);

  const seekTo = useCallback(
    (secs: number) => {
      const video = videoRef.current;
      if (!video || !Number.isFinite(secs)) return;
      const max = stateRef.current.duration > 0 ? stateRef.current.duration : Math.max(secs, 0);
      const target = Math.min(max, Math.max(0, secs));
      video.currentTime = target;
      setCurrentTime(target);
      clearCountdown();
      if (stateRef.current.duration > 0 && stateRef.current.duration - target > UP_NEXT_LEAD_SECS + 3) {
        setNextDismissed(false);
      }
    },
    [clearCountdown],
  );

  const skipBy = useCallback(
    (delta: number) => {
      const video = videoRef.current;
      if (!video) return;
      seekTo((video.currentTime || stateRef.current.currentTime) + delta);
      bumpHud();
      seekSeq.current += 1;
      setSeekFlash({ side: delta < 0 ? "left" : "right", delta, seq: seekSeq.current });
      window.clearTimeout(flashTimer.current);
      flashTimer.current = window.setTimeout(() => setSeekFlash(null), 650);
    },
    [bumpHud, seekTo],
  );

  const setVolume = useCallback(
    (val: number) => {
      const clamped = Math.min(1, Math.max(0, val));
      const nextMuted = clamped === 0;
      setVolumeState(clamped);
      setMutedState(nextMuted);
      const video = videoRef.current;
      if (video) {
        video.volume = clamped;
        video.muted = nextMuted;
      }
      writePrefs(clamped, nextMuted, stateRef.current.playbackRate);
      bumpHud();
    },
    [bumpHud],
  );

  const toggleMute = useCallback(() => {
    const nextMuted = !stateRef.current.muted;
    const nextVol = !nextMuted && stateRef.current.volume === 0 ? 0.7 : stateRef.current.volume;
    setVolumeState(nextVol);
    setMutedState(nextMuted);
    const video = videoRef.current;
    if (video) {
      video.volume = nextVol;
      video.muted = nextMuted;
    }
    writePrefs(nextVol, nextMuted, stateRef.current.playbackRate);
    bumpHud();
  }, [bumpHud]);

  const setSpeed = useCallback(
    (rate: number) => {
      setPlaybackRateState(rate);
      if (videoRef.current) videoRef.current.playbackRate = rate;
      writePrefs(stateRef.current.volume, stateRef.current.muted, rate);
      bumpHud();
    },
    [bumpHud],
  );

  const toggleFullscreen = useCallback(async () => {
    bumpHud();
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
      return;
    }
    if (stageRef.current?.requestFullscreen) {
      await stageRef.current.requestFullscreen().catch(() => undefined);
      return;
    }
    const webkitVideo = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    webkitVideo?.webkitEnterFullscreen?.();
  }, [bumpHud]);

  const togglePip = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    bumpHud();
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture().catch(() => undefined);
    } else {
      await video.requestPictureInPicture().catch(() => undefined);
    }
  }, [bumpHud]);

  // Start playback session on mount / file change.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = initialPrefs.volume;
    video.muted = initialPrefs.muted;
    video.playbackRate = initialPrefs.rate;

    const playback = new Playback(
      video,
      { movieId: item.id, startSecs, audioTrack: savedAudioTrack, subtitleTrack: savedSubtitleTrack },
      {
        onPhase: setPhase,
        onSession: (nextSession) => {
          setSession(nextSession);
          setAudioTracks(nextSession.audio_tracks);
          setAudioTrack(nextSession.audio_track);
        },
        onSubtitles: setSubtitles,
        onProgressSaved: setSavedAtSecs,
      },
    );
    playbackRef.current = playback;
    playback.start();
    return () => {
      playback.dispose();
      playbackRef.current = null;
    };
    // The saved choices only apply to the initial start; <Player key={item.id}> resets per file.
  }, [item.id]);

  // Auto-hide the "Resumed from MM:SS" pill after 5 s.
  useEffect(() => {
    if (resumedAtSecs <= 0) return;
    const timer = window.setTimeout(() => setResumedAtSecs(0), RESUME_BANNER_MS);
    return () => window.clearTimeout(timer);
  }, [resumedAtSecs]);

  // Fullscreen, PiP support, keyboard shortcuts, and timer cleanup.
  useEffect(() => {
    setPipSupported(typeof document !== "undefined" && Boolean(document.pictureInPictureEnabled));
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (e.key === "Escape" && stateRef.current.activeMenu !== "none") {
        e.preventDefault();
        setActiveMenu("none");
        return;
      }
      if (target && /^(BUTTON|A)$/.test(target.tagName) && e.key !== "f" && e.key !== "F") return;
      switch (e.key) {
        case " ":
        case "k":
        case "K":
          e.preventDefault();
          togglePlay();
          break;
        case "ArrowLeft":
          e.preventDefault();
          skipBy(-5);
          break;
        case "ArrowRight":
          e.preventDefault();
          skipBy(5);
          break;
        case "j":
        case "J":
          e.preventDefault();
          skipBy(-10);
          break;
        case "l":
        case "L":
          e.preventDefault();
          skipBy(10);
          break;
        case "ArrowUp":
          e.preventDefault();
          setVolume(stateRef.current.volume + 0.1);
          break;
        case "ArrowDown":
          e.preventDefault();
          setVolume(stateRef.current.volume - 0.1);
          break;
        case "m":
        case "M":
          e.preventDefault();
          toggleMute();
          break;
        case "f":
        case "F":
          e.preventDefault();
          void toggleFullscreen();
          break;
        case "p":
        case "P":
          if (document.pictureInPictureEnabled) {
            e.preventDefault();
            void togglePip();
          }
          break;
        case "n":
        case "N":
          if (next) {
            e.preventDefault();
            goNext();
          }
          break;
        case "c":
        case "C":
          e.preventDefault();
          bumpHud();
          setActiveMenu((cur) => (cur === "subtitles" ? "none" : "subtitles"));
          break;
        case "[": {
          const idx = PLAYBACK_SPEEDS.indexOf(stateRef.current.playbackRate as (typeof PLAYBACK_SPEEDS)[number]);
          const slower = idx > 0 ? PLAYBACK_SPEEDS[idx - 1] : undefined;
          if (slower !== undefined) setSpeed(slower);
          break;
        }
        case "]": {
          const idx = PLAYBACK_SPEEDS.indexOf(stateRef.current.playbackRate as (typeof PLAYBACK_SPEEDS)[number]);
          const faster = idx >= 0 ? PLAYBACK_SPEEDS[idx + 1] : undefined;
          if (faster !== undefined) setSpeed(faster);
          break;
        }
      }
    };

    document.addEventListener("fullscreenchange", onFs);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      window.removeEventListener("keydown", onKeyDown);
      window.clearTimeout(hudTimer.current);
      window.clearTimeout(flashTimer.current);
      window.clearTimeout(tapTimer.current);
      clearCountdown();
    };
  }, [bumpHud, clearCountdown, goNext, next, setSpeed, setVolume, skipBy, toggleFullscreen, toggleMute, togglePip, togglePlay]);

  const syncBuffer = () => {
    const video = videoRef.current;
    if (!video?.buffered || video.buffered.length === 0) return;
    setBufferedEnd(video.buffered.end(video.buffered.length - 1));
  };

  const syncResolution = () => {
    const video = videoRef.current;
    if (!video) return;
    const badge = formatResolution(video.videoWidth, video.videoHeight);
    if (badge) setResolution(badge);
  };

  const handleVideoPointerUp = (e: PointerEvent<HTMLVideoElement>) => {
    if (phase.kind === "busy" || phase.kind === "failed" || phase.kind === "starting") return;
    if (activeMenu !== "none") {
      setActiveMenu("none");
      bumpHud();
      return;
    }
    if (e.pointerType === "mouse") {
      if (e.button !== 0) return;
      togglePlay();
      return;
    }
    const rect = stageRef.current?.getBoundingClientRect();
    const xRatio = rect && rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
    const side: "left" | "right" | "center" = xRatio < 0.35 ? "left" : xRatio > 0.65 ? "right" : "center";
    const now = Date.now();
    if (side !== "center" && lastTap.current.side === side && now - lastTap.current.time < 300) {
      window.clearTimeout(tapTimer.current);
      lastTap.current = { time: 0, side: "center" };
      skipBy(side === "left" ? -10 : 10);
      return;
    }
    lastTap.current = { time: now, side };
    window.clearTimeout(tapTimer.current);
    tapTimer.current = window.setTimeout(() => {
      if (hudVisible && !stateRef.current.paused) setHudVisible(false);
      else bumpHud();
    }, 230);
  };

  const handleStageDoubleClick = (e: MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement)?.closest("button, a, input, [role='menu'], [role='slider']")) return;
    void toggleFullscreen();
  };

  const title = headline(item);
  const subtitle = item.kind === "episode" ? `${item.episodeCode} · ${item.name}` : item.year ? String(item.year) : null;
  const isError = phase.kind === "busy" || phase.kind === "failed";
  const showHud = hudVisible || paused || scrubbing || activeMenu !== "none" || subtitles.dirty || isError;
  const showUpNext =
    Boolean(next) &&
    !nextDismissed &&
    (nextCountdown !== null || (duration > 60 && currentTime > 0 && duration - currentTime <= UP_NEXT_LEAD_SECS));

  return (
    <div
      ref={stageRef}
      className={cx(styles.player, !showHud && styles.idle, fullscreen && styles.fullscreen)}
      onPointerMove={bumpHud}
      onMouseLeave={() => {
        if (!paused && !scrubbing && activeMenu === "none" && !subtitles.dirty) setHudVisible(false);
      }}
      onDoubleClick={handleStageDoubleClick}
    >
      <video
        ref={videoRef}
        className={cx(styles.video, fillMode && styles.videoFill)}
        playsInline
        preload="auto"
        poster={item.still ?? item.title?.backdrop_url ?? undefined}
        onPointerUp={handleVideoPointerUp}
        onWaiting={() => setBuffering(true)}
        onPlaying={() => {
          setBuffering(false);
          setPaused(false);
          syncResolution();
        }}
        onCanPlay={() => setBuffering(false)}
        onPlay={() => {
          setPaused(false);
          bumpHud();
        }}
        onPause={() => {
          setPaused(true);
          setHudVisible(true);
        }}
        onLoadedMetadata={() => {
          const video = videoRef.current;
          if (!video) return;
          if (Number.isFinite(video.duration) && video.duration > 0) setDuration(video.duration);
          video.playbackRate = stateRef.current.playbackRate;
          syncResolution();
        }}
        onDurationChange={() => {
          const video = videoRef.current;
          if (video && Number.isFinite(video.duration) && video.duration > 0) setDuration(video.duration);
        }}
        onProgress={syncBuffer}
        onTimeUpdate={() => {
          const video = videoRef.current;
          if (!video) return;
          if (!scrubbing) setCurrentTime(video.currentTime);
          syncBuffer();
        }}
        onSeeked={() => {
          const video = videoRef.current;
          if (video) setCurrentTime(video.currentTime);
        }}
        onEnded={() => {
          setPaused(true);
          setHudVisible(true);
          startAutoNextCountdown();
        }}
      />

      <PlayerOverlays
        title={title}
        subtitle={subtitle}
        backTo={backTo}
        phase={phase}
        paused={paused}
        buffering={buffering}
        savedAtSecs={savedAtSecs}
        resolution={resolution}
        streamBadge={describeStream(session)}
        seekFlash={seekFlash}
        resumedAtSecs={resumedAtSecs}
        subNotice={subtitles.notice}
        next={next}
        showUpNext={showUpNext}
        nextCountdown={nextCountdown}
        onTogglePlay={togglePlay}
        onSkip={skipBy}
        onStartOver={() => {
          setResumedAtSecs(0);
          seekTo(0);
        }}
        onRetry={() => playbackRef.current?.retry()}
        onPlayNext={goNext}
        onCancelNext={() => {
          clearCountdown();
          setNextDismissed(true);
        }}
      />

      {!isError && (
        <PlayerBar
          paused={paused}
          currentTime={currentTime}
          duration={duration}
          bufferedEnd={bufferedEnd}
          volume={volume}
          muted={muted}
          playbackRate={playbackRate}
          fillMode={fillMode}
          fullscreen={fullscreen}
          pipSupported={pipSupported}
          audioTracks={audioTracks}
          audioTrack={audioTrack}
          subtitles={subtitles}
          hasPrev={Boolean(prev)}
          hasNext={Boolean(next)}
          activeMenu={activeMenu}
          onActiveMenuChange={setActiveMenu}
          onTogglePlay={togglePlay}
          onSeek={seekTo}
          onScrubbingChange={(active) => {
            setScrubbing(active);
            bumpHud();
          }}
          onSkip={skipBy}
          onVolume={setVolume}
          onToggleMute={toggleMute}
          onSpeed={setSpeed}
          onSelectAudio={(trackId) => void playbackRef.current?.switchAudio(trackId)}
          onSelectSubtitle={(trackId) => playbackRef.current?.selectSubtitleTrack(trackId)}
          onNudgeSubtitle={(deltaMs) => playbackRef.current?.nudgeSubtitleOffset(deltaMs)}
          onResetSubtitle={() => playbackRef.current?.setSubtitleOffset(0)}
          onToggleFill={() => {
            setFillMode((prevFill) => !prevFill);
            bumpHud();
          }}
          onTogglePip={() => void togglePip()}
          onToggleFullscreen={() => void toggleFullscreen()}
          onPrev={goPrev}
          onNext={goNext}
          onInteract={bumpHud}
        />
      )}
    </div>
  );
}
