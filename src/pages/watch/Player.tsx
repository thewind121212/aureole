import { openPhonePlayer, playerRatio } from "@/components/player/landscape";
import { isIPhone, useIPhonePlayer } from "@/components/player/iphone";
import {streamPlayback,automatic,type StreamLevel} from "./streamPlayback";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from "react";
import { useNavigate } from "react-router";
import { api, type AudioTrackResponse, type ChapterResponse, type MediaId, type ProgressResponse, type SessionResponse } from "@/api";
import { useActivity, useRefreshActivity } from "@/app/Activity";
import { useCurrentUser } from "@/app/CurrentUser";
import { useMiniWindow } from "@/components/player/NowPlaying";
import { watchPath } from "@/app/paths";
import { cx } from "@/lib/cx";
import { headline, type LibraryItem, type ShowGroup } from "@/lib/library";
import { findTranslateJob } from "@/pages/queue/chapterScan";
import { EpisodeSwitch } from "./EpisodeSwitch";
import { EpisodesDrawer } from "./EpisodesDrawer";
import { Playback, type Phase, type SubtitleState } from "./playback";
import { PlayerBar, type PlayerMenu } from "./PlayerBar";
import { PlayerOverlays, type ResolutionBadge, type SeekFlash } from "./PlayerOverlays";
import { PlayerSheet, SheetHostsContext, sheetPlacementFor, type SheetPlacement } from "./PlayerSheet";
import {
  PLAYBACK_SPEEDS,
  readPlayerPrefs,
  readSubtitleStyle,
  writePlayerPrefs,
  writeSubtitleStyle,
  type QualityPreset,
  type SubtitleStyle,
} from "./playerPrefs";
import { SubtitleOverlay } from "./SubtitleOverlay";
import styles from "./Player.module.scss";

export interface PlayerProps {
  streamUrl?: string;
  item: LibraryItem;
  show: ShowGroup | null;
  progressById: ReadonlyMap<MediaId, ProgressResponse>;
  startSecs: number;
  savedAudioTrack: number | null;
  savedSubtitleTrack: number | null;
  prev: LibraryItem | null;
  next: LibraryItem | null;
  backTo: string;
  /**
   * The box around the player that goes fullscreen. It outlives the player,
   * so the next episode starts in fullscreen when this one ended there.
   */
  frameRef: RefObject<HTMLDivElement | null>;
  /** Wide under the navbar, chosen with the theater button or T. */
  theater: boolean;
  onToggleTheater: () => void;
  /**
   * Filling the window without the browser's fullscreen: on an iPhone, which
   * only offers its own player (no subtitles or menus of ours), and on a phone
   * turned on its side.
   */
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  /**
   * Playing on in the small window in the corner: only the picture and its
   * subtitles, no controls, no keyboard shortcuts and no jump to the next
   * episode, which would pull the viewer back to this page.
   */
  mini?: boolean;
}

const HUD_IDLE_MS = 2_800;
const RESUME_BANNER_MS = 5_000;
const UP_NEXT_LEAD_SECS = 15;
/** How long a pop-up waits, fading, after the mouse leaves it. */
const MENU_LEAVE_MS = 600;
/** Coalesces rapid skip taps on iPhone / unbuffered seeks so only one seek hits the server. */
const SKIP_COALESCE_MS = 380;

function isTimeBuffered(video: HTMLVideoElement, secs: number): boolean {
  const { buffered } = video;
  for (let i = 0; i < buffered.length; i += 1) {
    if (secs >= buffered.start(i) - 0.25 && secs <= buffered.end(i) + 0.25) {
      return true;
    }
  }
  return false;
}

const emptySubtitles: SubtitleState = {
  tracks: [],
  activeTrackId: null,
  offsetMs: 0,
  dirty: false,
  saving: false,
  notice: null,
};

const EMPTY_CHAPTERS: readonly ChapterResponse[] = [];

function formatResolution(width: number, height: number): ResolutionBadge | null {
  if (height <= 0 || width <= 0) return null;
  if (height >= 2000 || width >= 3600) return { label: "4K", is4K: true };
  if (height >= 1400) return { label: "1440p", is4K: false };
  if (height >= 1000) return { label: "1080p", is4K: false };
  if (height >= 680) return { label: "720p", is4K: false };
  return { label: `${height}p`, is4K: false };
}

type NativeFullscreenVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

/** An iPhone: no fullscreen for the page, only for a video in the iPhone's own player. */
const videoOnlyFullscreen =
  typeof document.documentElement.requestFullscreen !== "function" &&
  typeof (HTMLVideoElement.prototype as NativeFullscreenVideo).webkitEnterFullscreen === "function";

function describeStream(session: SessionResponse | null): string | null {
  if (!session) return null;
  if (session.decision === "DirectPlay") return "Direct Play";
  if (typeof session.decision === "object" && "DirectStreamRemux" in session.decision) return "Direct Stream";
  if (typeof session.decision === "object" && "Transcode" in session.decision) {
    return session.decision.Transcode.tier_name;
  }
  return null;
}

export function Player({
  streamUrl,
  item,
  show,
  progressById,
  startSecs,
  savedAudioTrack,
  savedSubtitleTrack,
  prev,
  next,
  backTo,
  frameRef,
  theater,
  onToggleTheater,
  expanded,
  onExpandedChange,
  mini = false,
}: PlayerProps) {
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const activity = useActivity();
  const refreshActivity = useRefreshActivity();
  const [translateSubmitting, setTranslateSubmitting] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const lastTranslatedJobId = useRef<string | null>(null);
  const translateConfigured = !item.explore && Boolean(activity?.subtitle_translate?.configured);
  const translateJob = findTranslateJob(activity?.subtitle_translate, item.id);
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const freezeRef = useRef<HTMLCanvasElement>(null);
  const freezeReadyRef = useRef(false);
  const freezeClearRaf = useRef<number | undefined>(undefined);
  const remoteRef = useRef<ReturnType<typeof streamPlayback> | null>(null);
  const [levels, setLevels] = useState<StreamLevel[]>([automatic]);
  const [level, setLevel] = useState(-1);
  const playbackRef = useRef<Playback | null>(null);

  const initialPrefs = useRef(readPlayerPrefs()).current;
  const [phase, setPhase] = useState<Phase>({ kind: "starting" });
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [audioTracks, setAudioTracks] = useState<AudioTrackResponse[]>([]);
  const [audioTrack, setAudioTrack] = useState<number | null>(null);
  const [subtitles, setSubtitles] = useState<SubtitleState>(emptySubtitles);
  const [activeCues, setActiveCues] = useState<string[]>([]);
  const [subtitleStyle, setSubtitleStyleState] = useState<SubtitleStyle>(() => readSubtitleStyle());
  const [quality, setQualityState] = useState<QualityPreset>(initialPrefs.quality);

  const [paused, setPaused] = useState(true);
  const [buffering, setBuffering] = useState(false);
  const [hasFrame, setHasFrame] = useState(false);
  const [currentTime, setCurrentTime] = useState(startSecs);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolumeState] = useState(initialPrefs.volume);
  const [muted, setMutedState] = useState(initialPrefs.muted);
  const [playbackRate, setPlaybackRateState] = useState(initialPrefs.rate);
  const [fillMode, setFillMode] = useState(false);
  const [fullscreen, setFullscreen] = useState(() => Boolean(document.fullscreenElement));
  const immersive = fullscreen || expanded;
  const [sheet, setSheet] = useState<SheetPlacement | null>(null);
  const sheetHosts = useMemo(() => ({ frame: frameRef, player: stageRef }), [frameRef]);
  const [nativePip, setNativePip] = useState(false);
  const miniWindow = useMiniWindow();
  const pipSupported = !isIPhone && (miniWindow.available || nativePip);
  const [resolution, setResolution] = useState<ResolutionBadge | null>(null);
  const [savedAtSecs, setSavedAtSecs] = useState(0);

  const [hudVisible, setHudVisible] = useState(true);
  const [scrubbing, setScrubbing] = useState(false);
  const [activeMenu, setActiveMenu] = useState<PlayerMenu>("none");
  const [menuLeaving, setMenuLeaving] = useState(false);
  // An episode picked from the list, waiting for the viewer to say yes.
  const [pendingEpisode, setPendingEpisode] = useState<LibraryItem | null>(null);
  const episodesRowRef = useRef<HTMLDivElement>(null);
  // How far the open episode row reaches up from the player's bottom.
  const [episodesRowTop, setEpisodesRowTop] = useState(0);
  const sidePanelOpen = sheet === "side" && activeMenu !== "none";
  const [seekFlash, setSeekFlash] = useState<SeekFlash | null>(null);
  const [resumedAtSecs, setResumedAtSecs] = useState(startSecs > 5 ? Math.floor(startSecs) : 0);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);
  const [nextDismissed, setNextDismissed] = useState(false);

  const hudTimer = useRef<number | undefined>(undefined);
  const flashTimer = useRef<number | undefined>(undefined);
  const tapTimer = useRef<number | undefined>(undefined);
  const countdownTimer = useRef<number | undefined>(undefined);
  const skipCommitTimer = useRef<number | undefined>(undefined);
  const pendingSkipTarget = useRef<number | null>(null);
  const pendingSkipDelta = useRef(0);
  const seekSeq = useRef(0);
  const lastTap = useRef<{ time: number; side: "left" | "right" | "center"; chained: boolean }>({
    time: 0,
    side: "center",
    chained: false,
  });

  const chapters = session?.chapters ?? EMPTY_CHAPTERS;
  const activeSkippable = useMemo(() => {
    if (chapters.length === 0 || duration <= 0) return null;
    return (
      chapters.find(
        (ch) => ch.kind !== "chapter" && currentTime >= ch.start_secs && currentTime < ch.end_secs - 0.5,
      ) ?? null
    );
  }, [chapters, currentTime, duration]);

  // Refs for latest state inside timers/event listeners without re-binding.
  const stateRef = useRef({
    paused,
    scrubbing,
    activeMenu,
    volume,
    muted,
    playbackRate,
    quality,
    duration,
    currentTime,
    expanded,
    mini,
    pendingEpisode,
    activeSkippable,
  });
  stateRef.current = {
    paused,
    scrubbing,
    activeMenu,
    volume,
    muted,
    playbackRate,
    quality,
    duration,
    currentTime,
    expanded,
    mini,
    pendingEpisode,
    activeSkippable,
  };

  // Auto-reload subtitle tracks and switch to Vietnamese the moment AI translation completes.
  useEffect(() => {
    if (translateJob?.status !== "done") return;
    if (lastTranslatedJobId.current === translateJob.job_id) return;
    lastTranslatedJobId.current = translateJob.job_id;
    void playbackRef.current?.reloadSubtitles(true);
  }, [translateJob?.job_id, translateJob?.status]);

  const handleTranslateSubtitle = useCallback(async () => {
    setTranslateSubmitting(true);
    setTranslateError(null);
    try {
      await api.translateSubtitle(item.id);
      refreshActivity();
    } catch (cause) {
      setTranslateError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setTranslateSubmitting(false);
    }
  }, [item.id, refreshActivity]);

  const clearCountdown = useCallback(() => {
    window.clearInterval(countdownTimer.current);
    countdownTimer.current = undefined;
    setNextCountdown(null);
  }, []);

  useIPhonePlayer(
    videoRef,
    headline(item),
    item.episodeCode ? [item.episodeCode, item.name].join(" · ") : "",
    item.title?.poster_url || item.explore?.poster || item.still || item.title?.backdrop_url,
    clearCountdown,
  );

  // The corner window has no menus, and the next episode waits for the page.
  useEffect(() => {
    if (!mini) return;
    setActiveMenu("none");
    setPendingEpisode(null);
    clearCountdown();
  }, [mini, clearCountdown]);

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

  const goNext = useCallback(() => {
    if (!next) return;
    clearCountdown();
    navigate(watchPath(next), { replace: true });
  }, [clearCountdown, navigate, next]);

  const startAutoNextCountdown = useCallback(() => {
    if (!next || nextDismissed || (isIPhone && document.hidden)) return;
    clearCountdown();
    setNextCountdown(6);
    countdownTimer.current = window.setInterval(() => {
      setNextCountdown((prevCount) => {
        if (prevCount === null) return null;
        if (prevCount <= 1) {
          clearCountdown();
          navigate(watchPath(next), { replace: true });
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

  const snapshotFrame = useCallback(() => {
    const video = videoRef.current;
    const canvas = freezeRef.current;
    if (!video || !canvas) return;
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.videoWidth <= 0 || video.videoHeight <= 0) {
      return;
    }
    try {
      const scale = Math.min(1, 1920 / video.videoWidth);
      const width = Math.max(1, Math.round(video.videoWidth * scale));
      const height = Math.max(1, Math.round(video.videoHeight * scale));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, width, height);
      freezeReadyRef.current = true;
    } catch {
      // Ignore cross-origin or unavailable video surfaces.
    }
  }, []);

  const showFreezeFrame = useCallback(() => {
    if (freezeClearRaf.current !== undefined) {
      window.cancelAnimationFrame(freezeClearRaf.current);
      freezeClearRaf.current = undefined;
    }
    snapshotFrame();
    const canvas = freezeRef.current;
    if (canvas && freezeReadyRef.current) {
      canvas.hidden = false;
    }
  }, [snapshotFrame]);

  const clearFreezeFrame = useCallback((force = false) => {
    const canvas = freezeRef.current;
    if (!canvas || canvas.hidden) return;
    if (force) {
      if (freezeClearRaf.current !== undefined) {
        window.cancelAnimationFrame(freezeClearRaf.current);
        freezeClearRaf.current = undefined;
      }
      canvas.hidden = true;
      return;
    }
    const video = videoRef.current;
    if (!video || video.seeking || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
    if (freezeClearRaf.current !== undefined) {
      window.cancelAnimationFrame(freezeClearRaf.current);
    }
    freezeClearRaf.current = window.requestAnimationFrame(() => {
      freezeClearRaf.current = undefined;
      const v = videoRef.current;
      const c = freezeRef.current;
      if (c && v && !v.seeking && v.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        c.hidden = true;
      }
    });
  }, []);

  const cancelPendingSkip = useCallback(() => {
    window.clearTimeout(skipCommitTimer.current);
    skipCommitTimer.current = undefined;
    pendingSkipTarget.current = null;
    pendingSkipDelta.current = 0;
  }, []);

  const seekTo = useCallback(
    (secs: number) => {
      cancelPendingSkip();
      const video = videoRef.current;
      if (!video || !Number.isFinite(secs)) return;
      const max = stateRef.current.duration > 0 ? stateRef.current.duration : Math.max(secs, 0);
      const target = Math.min(max, Math.max(0, secs));
      snapshotFrame();
      setHasFrame(true);
      video.currentTime = target;
      setCurrentTime(target);
      clearCountdown();
      if (stateRef.current.duration > 0 && stateRef.current.duration - target > UP_NEXT_LEAD_SECS + 3) {
        setNextDismissed(false);
      }
    },
    [cancelPendingSkip, clearCountdown, snapshotFrame],
  );

  const skipBy = useCallback(
    (delta: number) => {
      const video = videoRef.current;
      if (!video) return;
      const max = stateRef.current.duration > 0 ? stateRef.current.duration : Math.max(stateRef.current.currentTime + delta, 0);
      const alreadyPending = pendingSkipTarget.current !== null;
      const base =
        pendingSkipTarget.current !== null
          ? pendingSkipTarget.current
          : Number.isFinite(video.currentTime) && video.currentTime > 0
            ? video.currentTime
            : stateRef.current.currentTime;
      const target = Math.min(max, Math.max(0, base + delta));

      const sameDirection =
        pendingSkipDelta.current !== 0 && Math.sign(pendingSkipDelta.current) === Math.sign(delta);
      const shownDelta = sameDirection ? pendingSkipDelta.current + delta : delta;
      pendingSkipDelta.current = shownDelta;

      bumpHud();
      seekSeq.current += 1;
      setSeekFlash({ side: delta < 0 ? "left" : "right", delta: shownDelta, seq: seekSeq.current });
      window.clearTimeout(flashTimer.current);
      flashTimer.current = window.setTimeout(() => {
        setSeekFlash(null);
        if (pendingSkipTarget.current === null) pendingSkipDelta.current = 0;
      }, 750);

      // Instant local seek on desktop when already buffered and not mid-seek;
      // on iPhone (native AVPlayer) or unbuffered/mid-seek, coalesce rapid taps into one commit.
      const instantLocal = !isIPhone && !alreadyPending && !video.seeking && isTimeBuffered(video, target);
      if (instantLocal) {
        const preservedDelta = pendingSkipDelta.current;
        seekTo(target);
        pendingSkipDelta.current = preservedDelta;
        return;
      }

      pendingSkipTarget.current = target;
      setCurrentTime(target);
      clearCountdown();
      window.clearTimeout(skipCommitTimer.current);
      skipCommitTimer.current = window.setTimeout(() => {
        const finalTarget = pendingSkipTarget.current;
        pendingSkipTarget.current = null;
        skipCommitTimer.current = undefined;
        if (finalTarget !== null) {
          const preservedDelta = pendingSkipDelta.current;
          seekTo(finalTarget);
          pendingSkipDelta.current = preservedDelta;
        }
      }, SKIP_COALESCE_MS);
    },
    [bumpHud, clearCountdown, seekTo],
  );

  const skipChapter = useCallback(
    (chapter: ChapterResponse) => {
      if (
        chapter.kind === "credits" &&
        next &&
        stateRef.current.duration > 0 &&
        chapter.end_secs >= stateRef.current.duration - 15
      ) {
        goNext();
        return;
      }
      seekTo(chapter.end_secs);
      bumpHud();
    },
    [bumpHud, goNext, next, seekTo],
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
      writePlayerPrefs({
        volume: clamped,
        muted: nextMuted,
        rate: stateRef.current.playbackRate,
        quality: stateRef.current.quality,
      });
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
    writePlayerPrefs({
      volume: nextVol,
      muted: nextMuted,
      rate: stateRef.current.playbackRate,
      quality: stateRef.current.quality,
    });
    bumpHud();
  }, [bumpHud]);

  const setSpeed = useCallback(
    (rate: number) => {
      setPlaybackRateState(rate);
      if (videoRef.current) videoRef.current.playbackRate = rate;
      writePlayerPrefs({
        volume: stateRef.current.volume,
        muted: stateRef.current.muted,
        rate,
        quality: stateRef.current.quality,
      });
      bumpHud();
    },
    [bumpHud],
  );

  const setQuality = useCallback(
    (preset: QualityPreset) => {
      setQualityState(preset);
      setActiveMenu("none");
      writePlayerPrefs({
        volume: stateRef.current.volume,
        muted: stateRef.current.muted,
        rate: stateRef.current.playbackRate,
        quality: preset,
      });
      playbackRef.current?.setQuality(preset);
      bumpHud();
    },
    [bumpHud],
  );

  const setSubtitleStyle = useCallback((next: SubtitleStyle) => {
    setSubtitleStyleState(next);
    writeSubtitleStyle(next);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    bumpHud();
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
      return;
    }
    if (isIPhone && stateRef.current.expanded) {
      onExpandedChange(false);
      return;
    }
    setActiveMenu("none");
    if (await openPhonePlayer(videoRef.current)) return;
    if (isIPhone) {
      onExpandedChange(true);
      return;
    }
    // Older WebKit browsers can put just the video in their own
    // player, which hides Safari's bars. The playback engine hands it the
    // subtitles while it is open. This runs before any await, while the tap
    // still counts, because iOS opens that player only in response to one.
    if (videoOnlyFullscreen) {
      try {
        (videoRef.current as NativeFullscreenVideo | null)?.webkitEnterFullscreen?.();
        setActiveMenu("none");
      } catch {
        // Still loading: iOS opens its player only once the video has a picture.
      }
      return;
    }
    if (stateRef.current.expanded) {
      onExpandedChange(false);
      return;
    }
    const target = frameRef.current ?? stageRef.current;
    if (target && typeof target.requestFullscreen === "function") {
      await target.requestFullscreen().catch(() => onExpandedChange(true));
      return;
    }
    onExpandedChange(true);
  }, [bumpHud, frameRef, onExpandedChange]);

  // The app's own corner window where there is one, the browser's elsewhere.
  const togglePip = useCallback(async () => {
    if (miniWindow.available) {
      miniWindow.open();
      return;
    }
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    bumpHud();
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture().catch(() => undefined);
    } else {
      await video.requestPictureInPicture().catch(() => undefined);
    }
  }, [bumpHud, miniWindow]);

  // Start playback session on mount / file change.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = initialPrefs.volume;
    video.muted = initialPrefs.muted;
    video.playbackRate = initialPrefs.rate;

    if (item.explore) {
      if (!streamUrl) {
        setPhase({ kind: "failed", message: "The stream is unavailable." });
        return;
      }
      const remote = streamPlayback(video, item, streamUrl, user?.id, startSecs, setPhase, setLevels, setSavedAtSecs);
      remoteRef.current = remote;
      return () => {
        remote.dispose();
        remoteRef.current = null;
      };
    }

    const playback = new Playback(
      video,
      {
        movieId: item.id,
        showKey: show?.key ?? null,
        startSecs,
        audioTrack: savedAudioTrack,
        subtitleTrack: savedSubtitleTrack,
        accountSubtitleLanguage: user?.subtitle_language ?? null,
        accountAudioLanguage: user?.audio_language ?? null,
        quality: initialPrefs.quality,
      },
      {
        onPhase: (nextPhase) => {
          setPhase(nextPhase);
          if (nextPhase.kind === "failed" || nextPhase.kind === "busy") {
            clearFreezeFrame(true);
          }
        },
        onSession: (nextSession) => {
          setSession(nextSession);
          setAudioTracks(nextSession.audio_tracks);
          setAudioTrack(nextSession.audio_track);
        },
        onBeforeDetach: showFreezeFrame,
        onSubtitles: setSubtitles,
        onActiveCues: setActiveCues,
        onProgressSaved: setSavedAtSecs,
      },
    );
    playbackRef.current = playback;
    playback.start();
    return () => {
      if (freezeClearRaf.current !== undefined) {
        window.cancelAnimationFrame(freezeClearRaf.current);
        freezeClearRaf.current = undefined;
      }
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
    setNativePip(typeof document !== "undefined" && Boolean(document.pictureInPictureEnabled));
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    const playerInView = () => {
      if (document.fullscreenElement) return true;
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect || rect.height === 0) return false;
      const visible = Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0);
      return visible >= rect.height / 2;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (stateRef.current.mini) return;
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (e.key === "Escape" && stateRef.current.pendingEpisode) {
        e.preventDefault();
        setPendingEpisode(null);
        return;
      }
      if (e.key === "Escape" && stateRef.current.activeMenu !== "none") {
        e.preventDefault();
        setActiveMenu("none");
        return;
      }
      if (e.key === "Escape" && stateRef.current.expanded) {
        e.preventDefault();
        onExpandedChange(false);
        return;
      }
      // A slider or menu that already used the key (the seek bar's arrows) keeps it.
      if (e.defaultPrevented) return;
      // A focused button or link keeps Space and Enter; the other shortcuts still work.
      if (target && /^(BUTTON|A)$/.test(target.tagName) && (e.key === " " || e.key === "Enter")) return;
      // The page scrolls below the player. Once the player is mostly out of
      // sight, Space and the up and down arrows scroll the page again.
      if ((e.key === " " || e.key === "ArrowUp" || e.key === "ArrowDown") && !playerInView()) return;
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
        case "e":
        case "E":
          if (show) {
            e.preventDefault();
            setActiveMenu((prevMenu) => (prevMenu === "episodes" ? "none" : "episodes"));
            bumpHud();
          }
          break;
        case "c":
        case "C":
          e.preventDefault();
          setActiveMenu((prevMenu) => (prevMenu === "subtitles" ? "none" : "subtitles"));
          bumpHud();
          break;
        case "f":
        case "F":
          e.preventDefault();
          void toggleFullscreen();
          break;
        case "t":
        case "T":
          if (!document.fullscreenElement && !stateRef.current.expanded) {
            e.preventDefault();
            onToggleTheater();
          }
          break;
        case "p":
        case "P":
          if (pipSupported) {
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
        case "s":
        case "S":
          if (stateRef.current.activeSkippable) {
            e.preventDefault();
            skipChapter(stateRef.current.activeSkippable);
          }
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
      window.clearTimeout(skipCommitTimer.current);
      pendingSkipTarget.current = null;
      pendingSkipDelta.current = 0;
      clearCountdown();
    };
  }, [
    bumpHud,
    clearCountdown,
    goNext,
    next,
    onExpandedChange,
    onToggleTheater,
    setSpeed,
    setVolume,
    show,
    skipBy,
    skipChapter,
    toggleFullscreen,
    toggleMute,
    togglePip,
    togglePlay,
    pipSupported,
  ]);

  // With a mouse, a pop-up closes soon after the pointer leaves it and the
  // button that opened it, fading out as it goes. Coming back in time keeps
  // it open. It waits until the pointer has been inside once, so a menu
  // opened from the keyboard is not closed by a resting mouse.
  useEffect(() => {
    const stage = stageRef.current;
    if (activeMenu === "none" || sheet || mini || !stage) return;
    let armed = stage.querySelector("[data-menu-zone]:hover") !== null;
    let timer = 0;
    const stay = () => {
      if (!timer) return;
      window.clearTimeout(timer);
      timer = 0;
      setMenuLeaving(false);
    };
    const leave = () => {
      if (!armed || timer) return;
      setMenuLeaving(true);
      timer = window.setTimeout(() => {
        timer = 0;
        setMenuLeaving(false);
        setActiveMenu("none");
      }, MENU_LEAVE_MS);
    };
    const onOver = (e: globalThis.PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const target = e.target instanceof Element ? e.target : null;
      if (target && stage.contains(target) && target.closest("[data-menu-zone]")) {
        armed = true;
        stay();
      } else if (e.buttons === 0) {
        // Dragging a slider out of the pop-up is still using it.
        leave();
      }
    };
    // Out of the window altogether.
    const onOut = (e: globalThis.PointerEvent) => {
      if (e.pointerType === "mouse" && !e.relatedTarget && e.buttons === 0) leave();
    };
    document.addEventListener("pointerover", onOver);
    document.addEventListener("pointerout", onOut);
    return () => {
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerout", onOut);
      window.clearTimeout(timer);
      setMenuLeaving(false);
    };
  }, [activeMenu, sheet, mini]);

  // A click anywhere outside the player closes its menu. Clicks on the
  // player itself are handled there, where a click on the video only closes
  // the menu instead of also pausing.
  const asking = pendingEpisode !== null;
  useEffect(() => {
    if ((activeMenu === "none" && !asking) || mini) return;
    const onDown = (e: globalThis.PointerEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target || stageRef.current?.contains(target) || target.closest("[data-player-sheet]")) return;
      setActiveMenu("none");
      setPendingEpisode(null);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [activeMenu, asking, mini]);

  // Captions rise above the episode row while it is open.
  const episodesRowOpen = activeMenu === "episodes" && !sheet && !mini;
  useEffect(() => {
    const row = episodesRowRef.current;
    const stage = stageRef.current;
    if (!episodesRowOpen || !row || !stage) {
      setEpisodesRowTop(0);
      return;
    }
    const measure = () =>
      setEpisodesRowTop(Math.round(stage.getBoundingClientRect().bottom - row.getBoundingClientRect().top));
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [episodesRowOpen]);

  // The menus open as pop-ups on a big player and as sheets on a small one.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      setSheet(sheetPlacementFor(entry.contentRect.width, entry.contentRect.height));
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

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
    const xRatio = stageRef.current ? playerRatio(stageRef.current, e) : 0.5;
    const side: "left" | "right" | "center" = xRatio < 0.35 ? "left" : xRatio > 0.65 ? "right" : "center";
    const now = Date.now();
    const tapWindowMs = lastTap.current.chained ? 600 : 300;
    if (side !== "center" && lastTap.current.side === side && now - lastTap.current.time < tapWindowMs) {
      window.clearTimeout(tapTimer.current);
      // Stay chained so rapid 3rd/4th taps keep stepping -10s without needing pairs of taps.
      lastTap.current = { time: now, side, chained: true };
      skipBy(side === "left" ? -10 : 10);
      return;
    }
    lastTap.current = { time: now, side, chained: false };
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

  // Picking an episode asks first: the list closes and a card with the
  // episode's picture waits for a yes.
  const askToSwitch = (episode: LibraryItem) => {
    clearCountdown();
    setActiveMenu("none");
    setPendingEpisode(episode);
  };

  const switchPrompt = (inSheet: boolean) =>
    pendingEpisode &&
    show && (
      <EpisodeSwitch
        key={pendingEpisode.id}
        episode={pendingEpisode}
        showName={show.name}
        progress={progressById.get(pendingEpisode.id)}
        onConfirm={() => {
          setPendingEpisode(null);
          navigate(watchPath(pendingEpisode), { replace: true });
        }}
        onCancel={() => setPendingEpisode(null)}
        inSheet={inSheet}
      />
    );

  const episodesDrawer = (inSheet: boolean) =>
    show && (
      <EpisodesDrawer
        show={show}
        currentId={item.id}
        progressById={progressById}
        prev={prev}
        next={next}
        onPrev={() => prev && askToSwitch(prev)}
        onNext={() => next && askToSwitch(next)}
        onSelectEpisode={(id) => {
          const picked = show.episodes.find((ep) => ep.id === id);
          if (picked) askToSwitch(picked);
        }}
        onClose={() => setActiveMenu("none")}
        inSheet={inSheet}
      />
    );

  const title = headline(item);
  const subtitle = item.kind === "episode" ? `${item.episodeCode} · ${item.name}` : item.year ? String(item.year) : null;
  const isError = phase.kind === "busy" || phase.kind === "failed";
  const showHud =
    hudVisible || paused || scrubbing || activeMenu !== "none" || asking || subtitles.dirty || isError;
  const inFinalCredits =
    activeSkippable?.kind === "credits" &&
    duration > 60 &&
    activeSkippable.end_secs >= duration - 15;
  const showUpNext =
    Boolean(next) &&
    !nextDismissed &&
    (inFinalCredits ||
      nextCountdown !== null ||
      (duration > 60 && currentTime > 0 && duration - currentTime <= UP_NEXT_LEAD_SECS));

  return (
    <SheetHostsContext value={sheetHosts}>
      <div
        ref={stageRef}
        className={cx(
          styles.player,
          !showHud && !mini && styles.idle,
          immersive ? styles.fullscreen : styles.inline,
          sidePanelOpen && styles.sidePanelOpen,
          menuLeaving && styles.menuLeaving,
          (episodesRowOpen || asking) && styles.centerCovered,
        )}
        onPointerMove={bumpHud}
        onMouseLeave={() => {
          if (!paused && !scrubbing && activeMenu === "none" && !subtitles.dirty) setHudVisible(false);
        }}
        onDoubleClick={mini ? undefined : handleStageDoubleClick}
      >
        <video
          ref={videoRef}
          className={cx(styles.video, fillMode && styles.videoFill)}
          playsInline
          disablePictureInPicture={isIPhone}
          preload="auto"
          poster={hasFrame ? undefined : (item.still ?? item.title?.backdrop_url ?? undefined)}
          onPointerUp={mini ? undefined : handleVideoPointerUp}
          onLoadedData={() => {
            setHasFrame(true);
            clearFreezeFrame();
          }}
          onWaiting={() => setBuffering(true)}
          onSeeking={() => {
            const video = videoRef.current;
            if (video && video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) setBuffering(true);
          }}
          onPlaying={() => {
            setHasFrame(true);
            setBuffering(false);
            setPaused(false);
            syncResolution();
            clearFreezeFrame();
          }}
          onCanPlay={() => {
            setBuffering(false);
            clearFreezeFrame();
          }}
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
          onResize={syncResolution}
          onProgress={syncBuffer}
          onTimeUpdate={() => {
            const video = videoRef.current;
            if (!video) return;
            if (!scrubbing && pendingSkipTarget.current === null && video.readyState > 0) {
              setCurrentTime(video.currentTime);
            }
            syncBuffer();
          }}
          onSeeked={() => {
            const video = videoRef.current;
            if (!video) return;
            setCurrentTime(video.currentTime);
            if (video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) setBuffering(false);
            clearFreezeFrame();
          }}
          onEnded={() => {
            setPaused(true);
            setHudVisible(true);
            if (!stateRef.current.mini) startAutoNextCountdown();
          }}
        />

        <canvas
          ref={freezeRef}
          className={cx(styles.freezeFrame, fillMode && styles.videoFill)}
          aria-hidden="true"
          hidden
        />

        <SubtitleOverlay
          cues={activeCues}
          style={subtitleStyle}
          lifted={showHud && !mini && !isError && !sidePanelOpen}
          clearance={episodesRowOpen ? episodesRowTop : 0}
          sideOpen={sidePanelOpen}
        />

        {!mini && (
          <PlayerOverlays
            title={title}
            subtitle={subtitle}
            backTo={backTo}
            phase={phase}
            paused={paused}
            buffering={buffering}
            savedAtSecs={savedAtSecs}
            resolution={resolution}
            sourceHeight={session?.source_height ?? 0}
            streamBadge={item.explore ? "RoPhim" : describeStream(session)}
            streamLevels={item.explore ? levels : undefined}
            quality={item.explore ? level : quality}
            qualityOpen={activeMenu === "quality"}
            onToggleQuality={() => {
              bumpHud();
              setActiveMenu((prevMenu) => (prevMenu === "quality" ? "none" : "quality"));
            }}
            onSelectQuality={(value) => {
              if (typeof value !== "number") return setQuality(value);
              setLevel(value);
              remoteRef.current?.select(value);
              setActiveMenu("none");
              bumpHud();
            }}
            sheet={sheet}
            seekFlash={seekFlash}
            resumedAtSecs={resumedAtSecs}
            subNotice={subtitles.notice}
            skipChapter={activeMenu !== "none" || asking ? null : activeSkippable}
            next={next}
            showUpNext={showUpNext}
            nextCountdown={nextCountdown}
            onTogglePlay={togglePlay}
            onSkip={skipBy}
            onSkipChapter={skipChapter}
            onStartOver={() => {
              setResumedAtSecs(0);
              seekTo(0);
            }}
            onRetry={() => item.explore ? remoteRef.current?.retry() : playbackRef.current?.retry()}
            onPlayNext={goNext}
            onCancelNext={() => {
              clearCountdown();
              setNextDismissed(true);
            }}
          />
        )}

        {!mini &&
          pendingEpisode &&
          (sheet ? (
            <PlayerSheet placement={sheet} title="Switch episode" aside={show?.name} onClose={() => setPendingEpisode(null)}>
              {switchPrompt(true)}
            </PlayerSheet>
          ) : (
            switchPrompt(false)
          ))}

        {!mini && activeMenu === "episodes" && show && sheet && (
          <PlayerSheet placement={sheet} title="Episodes" aside={show.name} fill onClose={() => setActiveMenu("none")}>
            {episodesDrawer(true)}
          </PlayerSheet>
        )}

        {!isError && !mini && (
          <PlayerBar
            paused={paused}
            currentTime={currentTime}
            duration={duration}
            bufferedEnd={bufferedEnd}
            volume={volume}
            muted={muted}
            playbackRate={playbackRate}
            fillMode={fillMode}
            fullscreen={fullscreen || (expanded && (isIPhone || !videoOnlyFullscreen))}
            pipSupported={pipSupported}
            audioTracks={audioTracks}
            audioTrack={audioTrack}
            chapters={chapters}
            subtitles={subtitles}
            subtitleStyle={subtitleStyle}
            hasEpisodes={Boolean(show)}
            panel={
              episodesRowOpen &&
              show && (
                <div ref={episodesRowRef} data-menu-zone data-menu-panel>
                  {episodesDrawer(false)}
                </div>
              )
            }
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
            onSubtitleStyleChange={setSubtitleStyle}
            translateConfigured={translateConfigured}
            translateJob={translateJob}
            translateSubmitting={translateSubmitting}
            translateError={translateError}
            onTranslateSubtitle={() => void handleTranslateSubtitle()}
            onToggleFill={() => {
              setFillMode((prevFill) => !prevFill);
              bumpHud();
            }}
            onTogglePip={() => void togglePip()}
            onToggleFullscreen={() => void toggleFullscreen()}
            onInteract={bumpHud}
            sheet={sheet}
            theater={theater}
            showTheater={!immersive}
            onToggleTheater={() => {
              bumpHud();
              onToggleTheater();
            }}
          />
        )}
      </div>
    </SheetHostsContext>
  );
}
