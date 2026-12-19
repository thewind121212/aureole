import { useLabel } from "@/app/Language";
import { hasPhonePlayer, openPhonePlayer, playerRatio } from "@/components/player/landscape";
import { isIPhone, useIPhonePlayer } from "@/components/player/iphone";
import { streamPlayback, automatic, type StreamLevel } from "./streamPlayback";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from "react";
import { useNavigate } from "react-router";
import { api, type AudioTrackResponse, type ChapterResponse, type MaxQuality, type MediaId, type ProgressResponse, type RoomPlaybackState, type SessionResponse, type UserId } from "@/api";
import { Volume2 } from "lucide-react";
import {
  computeLeadCompensatedTarget,
  projectTargetPosition,
  type ClockOffsetEstimator,
  type SyncController,
  type SyncDecision,
  type VideoSnapshot,
} from "@/pages/rooms/syncEngine";
import {
  isAutoplayBlocked,
  isSystemPause,
  markFullscreenHintShown,
  shouldShowFullscreenHint,
  tapInRoom,
} from "@/pages/rooms/roomHelpers";
import { canReportReady, canResumeAfterSeek, measureStartup, shouldSendHostHeartbeat, startDelayMs, updateStartupMs } from "@/pages/rooms/roomStart";
import type { HostHeartbeat } from "@/pages/rooms/useWatchRoom";
import { useActivity, useRefreshActivity } from "@/app/Activity";
import { useCurrentUser } from "@/app/CurrentUser";
import { qualityWithin } from "@/app/permissions";
import { useMiniWindow } from "@/components/player/NowPlaying";
import { forgetStartOver, watchPath } from "@/app/paths";
import { cx } from "@/lib/cx";
import { headline, type LibraryItem, type ShowGroup } from "@/lib/library";
import { consumeTranslation, findTranslateJob, rememberTranslation } from "@/pages/queue/chapterScan";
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
  saveViewerQuality,
  useViewerQuality,
  writePlayerPrefs,
  writeSubtitleStyle,
  type QualityPreset,
  type SubtitleStyle,
} from "./playerPrefs";
import { SubtitleOverlay } from "./SubtitleOverlay";
import styles from "./Player.module.scss";

export interface RoomSyncBridge {
  /** Each viewer streams independently and follows the room clock. */
  roomId?: string;
  canControl: boolean;
  /**
   * This tab is the room's clock: the host's tab, or with the host open on two
   * devices, the one leading. Every other tab follows the room like a guest.
   */
  isHost: boolean;
  playback: RoomPlaybackState | null;
  lastSyncReason?: string;
  lastSyncActorId?: UserId | null;
  /** The newest playback change came from this very tab. */
  lastSyncFromMe?: boolean;
  syncController: SyncController;
  clockEstimator: ClockOffsetEstimator;
  connectionId: number | null;
  shared: boolean;
  onReady(state: RoomPlaybackState, ready: boolean, startupMs: number): boolean;
  onLocalPlay(positionSecs: number): void;
  onLocalPause(positionSecs: number): void;
  onRequestPause(): void;
  onLocalSeek(positionSecs: number): void;
  onHostHeartbeat(report: HostHeartbeat): void;
  /** This tab's video played to its end. */
  onEnded?(mediaId: MediaId, positionSecs: number): void;
  onRequestMediaChange?(mediaId: MediaId): void;
  onControlDenied?(): void;
  onSyncStatusChange?(status: "synced" | "catching_up" | "seeking"): void;
  /** A guest from the room's link, without an account: nothing is saved for them. */
  guest?: boolean;
  guestMaxQuality?: MaxQuality;
}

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
  /** Where the Back arrow goes; `null` hides it (a room guest has nowhere else to go). */
  backTo: string | null;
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
  /** Optional Watch Room playback synchronization bridge. Solo playback leaves this undefined. */
  roomSync?: RoomSyncBridge;
  /** Optional observer receiving the mounted `<video>` element (used for voice auto-ducking). */
  onVideoElement?: (video: HTMLVideoElement | null) => void;
}

function awaitingStart(rs: RoomSyncBridge): boolean {
  const at = rs.playback?.start_at_ms;
  return Boolean(rs.playback?.preparing) || (at !== undefined && rs.clockEstimator.estimatedServerNow(Date.now()) < at);
}

function currentMovieTime(video: HTMLVideoElement, playback: Playback | null): number {
  if (playback) return playback.currentMovieTime();
  return Number.isFinite(video.currentTime) ? video.currentTime : 0;
}

function videoSnapshot(video: HTMLVideoElement, remuxSeeking: boolean, playback: Playback | null): VideoSnapshot {
  return {
    currentTime: currentMovieTime(video, playback),
    paused: video.paused,
    readyState: video.readyState,
    playbackRate: video.playbackRate,
    duration: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined,
    seeking: video.seeking || remuxSeeking,
    ended: video.ended,
    bufferedRanges: playback ? playback.bufferedMovieRanges() : undefined,
  };
}

function localStore(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const HUD_IDLE_MS = 2_800;
/** A wait this short (starting, a room catching up, a nearby seek) keeps the centre buttons;
 * swapping them for the spinner and back read as the buttons flashing and jumping. */
const BUSY_RING_DELAY_MS = 400;
const RESUME_BANNER_MS = 5_000;
const UP_NEXT_LEAD_SECS = 15;
/** How long a pop-up waits, fading, after the mouse leaves it. */
const MENU_LEAVE_MS = 600;
/** Coalesces rapid skip taps on iPhone / unbuffered seeks so only one seek hits the server. */
const SKIP_COALESCE_MS = 200;

function isTimeBuffered(video: HTMLVideoElement, secs: number): boolean {
  const { buffered } = video;
  for (let i = 0; i < buffered.length; i += 1) {
    if (secs >= buffered.start(i) + 0.05 && secs <= buffered.end(i) - 0.25) {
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
  localOnly: false,
  saving: false,
  notice: null,
};

const EMPTY_CHAPTERS: readonly ChapterResponse[] = [];

function formatResolution(width: number, height: number): ResolutionBadge | null {
  if (height <= 0 || width <= 0) return null;
  // Widescreen films are cropped (1920x800 at 2.40:1, 1920x960 at 2:1), so
  // height alone undersells them. Rate by the 16:9-equivalent height instead.
  const lines = Math.max(height, Math.round((width * 9) / 16));
  if (lines >= 2000) return { label: "4K", is4K: true };
  if (lines >= 1400) return { label: "1440p", is4K: false };
  if (lines >= 1000) return { label: "1080p", is4K: false };
  if (lines >= 680) return { label: "720p", is4K: false };
  return { label: `${lines}p`, is4K: false };
}

type NativeFullscreenVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

/** An iPhone: no fullscreen for the page, only for a video in the iPhone's own player. */
const videoOnlyFullscreen =
  typeof document.documentElement.requestFullscreen !== "function" &&
  typeof (HTMLVideoElement.prototype as NativeFullscreenVideo).webkitEnterFullscreen === "function";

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
  roomSync,
  onVideoElement,
}: PlayerProps) {
  const local = useLabel();
  const roomSyncRef = useRef(roomSync);
  roomSyncRef.current = roomSync;
  // A room member who only watches: no resume badge, no ±10s and no episode list,
  // which would only answer "only the host can do that".
  const roomViewer = Boolean(roomSync && !roomSync.canControl);
  const remuxSeekingRef = useRef(false);
  const checkReadiness = useRef<(() => void) | undefined>(undefined);
  const startupMs = useRef(35);
  const startTimer = useRef<number | undefined>(undefined);
  const [roomToast, setRoomToast] = useState<string | null>(null);
  const [autoplayMutedNotice, setAutoplayMutedNotice] = useState(false);
  const roomToastTimer = useRef<number | undefined>(undefined);
  const showRoomToast = useCallback((message: string, ms = 2_400) => {
    setRoomToast(message);
    window.clearTimeout(roomToastTimer.current);
    roomToastTimer.current = window.setTimeout(() => setRoomToast(null), ms);
  }, []);
  useEffect(() => () => window.clearTimeout(roomToastTimer.current), []);
  // Applies a sync decision; set once applyRoomDecision exists further down.
  const applyRoomDecisionRef = useRef<(decision: SyncDecision) => void>(() => undefined);
  const resumeAfterSeekRef = useRef<(video: HTMLVideoElement) => void>(() => undefined);
  /** When this tab last sent play/pause: until its echo is back the room state is stale. */
  const lastRoomCommandAtRef = useRef(0);
  // DOM event suppression alone does not prevent drift correction or a source
  // reload from acting on the old clock while a command is traveling.
  const pendingCommand = useRef<{ kind: "pause" | "play" | "seek"; position: number; playing: boolean } | null>(null);
  const localCommand = useCallback(() => {
    if (Date.now() - lastRoomCommandAtRef.current > 2500) return null;
    return pendingCommand.current;
  }, []);
  const rememberCommand = useCallback((kind: "pause" | "play" | "seek", position: number, playing: boolean) => {
    lastRoomCommandAtRef.current = Date.now();
    pendingCommand.current = { kind, position, playing };
    window.clearTimeout(startTimer.current);
  }, []);
  /** When the page was last shown: pauses just after (or while hidden) are the browser's. */
  const visibleSinceRef = useRef(0);
  useEffect(() => {
    const shown = () => {
      if (!document.hidden) visibleSinceRef.current = Date.now();
    };
    document.addEventListener("visibilitychange", shown);
    window.addEventListener("pageshow", shown);
    return () => {
      document.removeEventListener("visibilitychange", shown);
      window.removeEventListener("pageshow", shown);
    };
  }, []);
  const navigate = useNavigate();
  const { user, can, maxQuality: accountMaxQuality } = useCurrentUser();
  const maxQuality = roomSync?.guestMaxQuality ?? accountMaxQuality;
  const activity = useActivity();
  const refreshActivity = useRefreshActivity();
  const [translateSubmitting, setTranslateSubmitting] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const translateConfigured =
    !item.explore && can("subtitle_translate") && Boolean(activity?.subtitle_translate?.configured);
  const translateJob = findTranslateJob(activity?.subtitle_translate, item.id);
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const onVideoElementRef = useRef(onVideoElement);
  onVideoElementRef.current = onVideoElement;
  useEffect(() => {
    onVideoElementRef.current?.(videoRef.current);
    return () => onVideoElementRef.current?.(null);
  }, []);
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
  const savedQuality = useViewerQuality(user?.id);
  const [quality, setQualityState] = useState<QualityPreset>(() => qualityWithin(savedQuality, maxQuality));

  const [paused, setPaused] = useState(true);
  const [buffering, setBuffering] = useState(false);
  const [bufferingShown, setBufferingShown] = useState(false);
  const [hasFrame, setHasFrame] = useState(false);
  const [currentTime, setCurrentTime] = useState(startSecs);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolumeState] = useState(initialPrefs.volume);
  const [muted, setMutedState] = useState(initialPrefs.muted);
  const [playbackRate, setPlaybackRateState] = useState(() => (roomSync ? 1 : initialPrefs.rate));
  const [fillMode, setFillMode] = useState(false);
  const [fullscreen, setFullscreen] = useState(() => Boolean(document.fullscreenElement));
  const immersive = fullscreen || expanded;
  const [sheet, setSheet] = useState<SheetPlacement | null>(null);
  const sheetHosts = useMemo(() => ({ frame: frameRef, player: stageRef }), [frameRef]);
  const [nativePip, setNativePip] = useState(false);
  const miniWindow = useMiniWindow();
  const pipSupported = !isIPhone && ((!roomSync && miniWindow.available) || nativePip);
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
  /** What last pressed on the player: a phone's double tap also arrives as a dblclick. */
  const lastPointerType = useRef("mouse");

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

  const handleTranslateSubtitle = useCallback(async () => {
    setTranslateSubmitting(true);
    setTranslateError(null);
    try {
      rememberTranslation(await api.translateSubtitle(item.id));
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

  const denyRoomControl = useCallback(() => {
    bumpHud();
    showRoomToast("Host controls playback");
    roomSyncRef.current?.onControlDenied?.();
  }, [bumpHud, showRoomToast]);

  const goNext = useCallback(() => {
    if (!next) return;
    clearCountdown();
    const rs = roomSyncRef.current;
    if (rs) {
      if (!rs.canControl) {
        denyRoomControl();
        return;
      }
      rs.onRequestMediaChange?.(next.id);
      return;
    }
    navigate(watchPath(next), { replace: true });
  }, [clearCountdown, denyRoomControl, navigate, next]);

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

  /**
   * The room plays but this video is stuck (autoplay blocked, back from the lock
   * screen): start it at the room's spot without sending anything to the room.
   * Runs inside the tap, so the browser lets it play with sound.
   */
  const joinRoomPlayback = useCallback((video: HTMLVideoElement, rs: RoomSyncBridge) => {
    const decision = rs.syncController.evaluateDrift(
      videoSnapshot(video, remuxSeekingRef.current, playbackRef.current),
      Date.now(),
      rs.clockEstimator,
      "drift",
      { isHost: rs.isHost },
    );
    applyRoomDecisionRef.current(decision);
    if (video.paused && !video.ended) void video.play().catch(() => undefined);
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const rs = roomSyncRef.current;
    const pending = localCommand();
    if (rs?.playback && (pending ? pending.playing : awaitingStart(rs))) {
      if (!rs.canControl) return rs.onRequestPause();
      const position = pending?.position ?? rs.playback.position_secs;
      rememberCommand("pause", position, false);
      rs.syncController.markRemoteAction(Date.now());
      video.pause();
      rs.onLocalPause(position);
      return;
    }
    if (
      rs &&
      Date.now() - lastRoomCommandAtRef.current > 1_500 &&
      tapInRoom(rs.syncController.getAuthoritative()?.paused === false, video.paused, video.ended) === "play_locally"
    ) {
      bumpHud();
      clearCountdown();
      joinRoomPlayback(video, rs);
      return;
    }
    if (rs && !rs.canControl) {
      if (!video.paused && !video.ended && rs.playback?.paused === false) {
        bumpHud();
        return rs.onRequestPause();
      }
      denyRoomControl();
      return;
    }
    bumpHud();
    // Play on a finished video starts it over, for the room too.
    const liveMoviePos = currentMovieTime(video, playbackRef.current);
    const pos = video.ended
      ? 0
      : Number.isFinite(liveMoviePos)
        ? liveMoviePos
        : stateRef.current.currentTime;
    if (video.paused) {
      clearCountdown();
      if (rs) {
        rememberCommand("play", pos, true);
        // Suppress the DOM `onPlay` event from double-emitting, while ALWAYS emitting explicit UI clicks immediately.
        rs.syncController.markRemoteAction(Date.now(), 400);
        rs.onLocalPlay(pos);
        if (rs.shared) return;
      }
      void video.play().catch(() => undefined);
    } else {
      if (rs) {
        rememberCommand("pause", pos, false);
        rs.syncController.markRemoteAction(Date.now(), 400);
        rs.onLocalPause(pos);
      }
      video.pause();
    }
  }, [bumpHud, clearCountdown, denyRoomControl, joinRoomPlayback, localCommand, rememberCommand]);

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

  const applySeekTo = useCallback(
    (secs: number, emitRoom: boolean) => {
      cancelPendingSkip();
      const video = videoRef.current;
      if (!video || !Number.isFinite(secs)) return;
      const rs = roomSyncRef.current;
      if (emitRoom && rs && !rs.canControl) {
        denyRoomControl();
        return;
      }
      const max = stateRef.current.duration > 0 ? stateRef.current.duration : Math.max(secs, 0);
      const target = Math.min(max, Math.max(0, secs));
      if (emitRoom && rs) {
        const playing = localCommand()?.playing ?? (rs.playback?.paused === false || !!rs.playback?.preparing);
        rememberCommand("seek", target, playing);
        if (rs.shared && !video.paused) {
          rs.syncController.markRemoteAction(Date.now());
          video.pause();
        }
      }
      snapshotFrame();
      setHasFrame(true);
      if (playbackRef.current) {
        playbackRef.current.seekToMovieTime(target);
      } else {
        video.currentTime = target;
      }
      setCurrentTime(target);
      clearCountdown();
      if (stateRef.current.duration > 0 && stateRef.current.duration - target > UP_NEXT_LEAD_SECS + 3) {
        setNextDismissed(false);
      }
      if (emitRoom && rs) {
        rs.onLocalSeek(target);
      }
    },
    [cancelPendingSkip, clearCountdown, denyRoomControl, snapshotFrame, localCommand, rememberCommand],
  );

  const seekTo = useCallback((secs: number) => applySeekTo(secs, true), [applySeekTo]);

  const skipBy = useCallback(
    (delta: number) => {
      const video = videoRef.current;
      if (!video) return;
      const rs = roomSyncRef.current;
      if (rs && !rs.canControl) {
        denyRoomControl();
        return;
      }
      const max = stateRef.current.duration > 0 ? stateRef.current.duration : Math.max(stateRef.current.currentTime + delta, 0);
      const alreadyPending = pendingSkipTarget.current !== null;
      const liveMoviePos = currentMovieTime(video, playbackRef.current);
      const base =
        pendingSkipTarget.current !== null
          ? pendingSkipTarget.current
          : Number.isFinite(liveMoviePos) && liveMoviePos > 0
            ? liveMoviePos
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
      const targetBuffered = playbackRef.current
        ? playbackRef.current.isMovieTimeBuffered(target)
        : isTimeBuffered(video, target);
      const instantLocal = !isIPhone && !alreadyPending && !video.seeking && targetBuffered;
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
    [bumpHud, clearCountdown, denyRoomControl, seekTo],
  );

  const skipChapter = useCallback(
    (chapter: ChapterResponse) => {
      const rs = roomSyncRef.current;
      if (rs && !rs.canControl) {
        denyRoomControl();
        return;
      }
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
    [bumpHud, denyRoomControl, goNext, next, seekTo],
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
      if (!nextMuted) setAutoplayMutedNotice(false);
      writePlayerPrefs({ ...readPlayerPrefs(), volume: clamped, muted: nextMuted });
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
    if (!nextMuted) setAutoplayMutedNotice(false);
    writePlayerPrefs({ ...readPlayerPrefs(), volume: nextVol, muted: nextMuted });
    bumpHud();
  }, [bumpHud]);

  const setSpeed = useCallback(
    (rate: number) => {
      if (roomSyncRef.current) {
        showRoomToast("Playback speed is synced by the room");
        return;
      }
      setPlaybackRateState(rate);
      if (videoRef.current) videoRef.current.playbackRate = rate;
      writePlayerPrefs({ ...readPlayerPrefs(), rate });
      bumpHud();
    },
    [bumpHud, showRoomToast],
  );

  const setQuality = useCallback(
    (preset: QualityPreset) => {
      setQualityState(preset);
      setActiveMenu("none");
      saveViewerQuality(user?.id, preset);
      playbackRef.current?.setQuality(preset);
      bumpHud();
    },
    [bumpHud, user?.id],
  );

  // Settings can change in another tab while a room is playing. Only this
  // viewer's stream needs to change. The room clock keeps running.
  const limitSeen = useRef(maxQuality);
  useEffect(() => {
    const limitChanged = limitSeen.current !== maxQuality;
    limitSeen.current = maxQuality;
    const allowed = qualityWithin(savedQuality, maxQuality);
    if (allowed !== savedQuality) saveViewerQuality(user?.id, allowed);
    setQualityState(allowed);
    playbackRef.current?.setQuality(allowed, !limitChanged);
    if (limitChanged) playbackRef.current?.checkSession();
    remoteRef.current?.configure(allowed, maxQuality);
  }, [savedQuality, maxQuality, user?.id]);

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
    const rs = roomSyncRef.current;
    const store = localStore();
    if (rs && store && (hasPhonePlayer || videoOnlyFullscreen) && shouldShowFullscreenHint(store, rs.canControl)) {
      // The phone's own player shows none of the room: say once who drives it.
      markFullscreenHintShown(store);
      showRoomToast("Only the host controls playback. Tap full screen again to open it.", 5_000);
      return;
    }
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
  }, [bumpHud, frameRef, onExpandedChange, showRoomToast]);

  // The app's own corner window where there is one, the browser's elsewhere.
  const togglePip = useCallback(async () => {
    if (!roomSyncRef.current && miniWindow.available) {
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
    video.playbackRate = roomSyncRef.current ? 1 : initialPrefs.rate;

    if (item.explore) {
      if (!streamUrl) {
        setPhase({ kind: "failed", message: "The stream is unavailable." });
        return;
      }
      const remote = streamPlayback(video, item, streamUrl, user?.id, startSecs, {
        quality: stateRef.current.quality,
        maxQuality,
        phase: setPhase,
        levels: setLevels,
        selected: setLevel,
        saved: setSavedAtSecs,
      });
      remoteRef.current = remote;
      return () => {
        remote.dispose();
        remoteRef.current = null;
      };
    }

    remuxSeekingRef.current = false;
    const inRoom = Boolean(roomSyncRef.current);
    const roomAutoPlay = roomSyncRef.current?.playback ? !roomSyncRef.current.playback.paused : true;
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
        quality: stateRef.current.quality,
        autoPlay: roomAutoPlay,
        roomId: roomSyncRef.current?.roomId,
        readOnly: Boolean(roomSyncRef.current?.guest),
        localSubtitleTiming: !can("subtitle_sync"),
        getLiveStartSecs: inRoom
          ? () => {
              const rs = roomSyncRef.current;
              if (!rs?.playback) return startSecs;
              const pending = localCommand();
              if (pending) return pending.position;
              const serverNow = rs.clockEstimator.estimatedServerNow(Date.now());
              const projected = projectTargetPosition(rs.playback, serverNow);
              if (rs.playback.paused || rs.playback.start_at_ms !== undefined) return projected;
              return computeLeadCompensatedTarget(projected, rs.clockEstimator.rttMs());
            }
          : undefined,
        getLiveAutoPlay: inRoom
          ? () => {
              const rs = roomSyncRef.current;
              const pending = localCommand();
              if (pending) return pending.playing && !rs?.shared;
              return rs?.playback ? !rs.playback.paused && !awaitingStart(rs) : true;
            }
          : undefined,
        onSeekInFlightChange: inRoom
          ? (seeking) => {
              remuxSeekingRef.current = seeking;
              checkReadiness.current?.();
              const rs = roomSyncRef.current;
              if (!rs) return;
              if (seeking) {
                rs.syncController.markSeekStart(Date.now());
                rs.onSyncStatusChange?.("seeking");
              } else {
                rs.syncController.markSeekComplete(Date.now());
                const current = videoRef.current;
                if (current) resumeAfterSeekRef.current(current);
              }
            }
          : undefined,
        onBufferUpdate: inRoom ? () => checkReadiness.current?.() : undefined,
        onFirstBufferReady: () => {
          const current = videoRef.current;
          const pb = playbackRef.current;
          if (!current) return;
          setCurrentTime(currentMovieTime(current, pb));
          const rs = roomSyncRef.current;
          if (!rs?.playback || rs.playback.media_id !== item.id) return;
          const decision = rs.syncController.evaluateDrift(
            videoSnapshot(current, remuxSeekingRef.current, pb),
            Date.now(),
            rs.clockEstimator,
            "drift",
            { isHost: rs.isHost },
          );
          applyRoomDecisionRef.current(decision);
        },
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
        onProgressSaved: (secs) => {
          setSavedAtSecs(secs);
          forgetStartOver();
        },
        onNotice: (message) => showRoomToast(message, 4_000),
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

  useEffect(() => {
    if (!translateJob) return;
    if (translateJob.status !== "done" && translateJob.status !== "error") {
      rememberTranslation(translateJob);
    } else if (consumeTranslation(translateJob)) {
      void playbackRef.current?.selectTranslatedSubtitles();
    }
  }, [translateJob?.job_id, translateJob?.status]);

  // Watch Room synchronization: applies authoritative server events and evaluates drift.
  const applyRoomDecision = useCallback(
    (decision: SyncDecision) => {
      const video = videoRef.current;
      const rs = roomSyncRef.current;
      if (!video || !rs || localCommand()) return;

      if (decision.action === "none") {
        if (
          !rs.syncController.getIsRateAdjusting() &&
          decision.reason !== "seek_cooldown" &&
          decision.reason !== "buffering" &&
          decision.reason !== "seeking"
        ) {
          rs.onSyncStatusChange?.("synced");
        }
        return;
      }

      const now = Date.now();
      rs.syncController.markRemoteAction(now);

      if (decision.action === "pause") {
        if (!video.paused) video.pause();
        if (decision.playbackRate !== undefined && Math.abs(video.playbackRate - decision.playbackRate) > 0.001) {
          video.playbackRate = decision.playbackRate;
          setPlaybackRateState(decision.playbackRate);
        }
        if (
          decision.targetSecs !== undefined &&
          video.readyState >= HTMLMediaElement.HAVE_METADATA &&
          Math.abs(currentMovieTime(video, playbackRef.current) - decision.targetSecs) > 0.25
        ) {
          rs.syncController.markSeekStart(now);
          applySeekTo(decision.targetSecs, false);
        }
        rs.onSyncStatusChange?.("synced");
        return;
      }

      if (decision.action === "play") {
        if (decision.playbackRate !== undefined && Math.abs(video.playbackRate - decision.playbackRate) > 0.001) {
          video.playbackRate = decision.playbackRate;
          setPlaybackRateState(decision.playbackRate);
        }
        if (decision.needsSeek && decision.targetSecs !== undefined) {
          rs.onSyncStatusChange?.("seeking");
          rs.syncController.markSeekStart(now);
          applySeekTo(decision.targetSecs, false);
        } else {
          rs.onSyncStatusChange?.("synced");
        }
        if (video.paused) {
          void video.play().catch((error: unknown) => {
            if (isAutoplayBlocked(error) && !video.muted) {
              video.muted = true;
              setMutedState(true);
              setAutoplayMutedNotice(true);
              void video.play().catch(() => undefined);
            }
          });
        }
        return;
      }

      if (decision.action === "seek") {
        rs.onSyncStatusChange?.("seeking");
        // Pause BEFORE seeking so playback.ts captures remuxSeekWasPlaying = false on paused remux seeks.
        if (decision.paused === true && !video.paused) {
          video.pause();
        }
        if (decision.playbackRate !== undefined && Math.abs(video.playbackRate - decision.playbackRate) > 0.001) {
          video.playbackRate = decision.playbackRate;
          setPlaybackRateState(decision.playbackRate);
        }
        if (decision.targetSecs !== undefined) {
          rs.syncController.markSeekStart(now);
          applySeekTo(decision.targetSecs, false);
        }
        return;
      }

      if (decision.action === "rate" && decision.playbackRate !== undefined) {
        video.playbackRate = decision.playbackRate;
        // A catch-up nudge is the room's doing, not a speed anyone picked: show the room's.
        setPlaybackRateState(rs.syncController.getAuthoritative()?.playback_rate ?? 1);
        rs.onSyncStatusChange?.(rs.syncController.getIsRateAdjusting() ? "catching_up" : "synced");
      }
    },
    [applySeekTo, localCommand],
  );
  applyRoomDecisionRef.current = applyRoomDecision;

  // A viewer whose seek/buffer finishes after `start_at_ms` has already passed
  // missed `startTimer`: resume immediately on seeked/canplay instead of sitting
  // paused until the 500 ms drift tick (and avoid double-seeking small drift).
  const resumeAfterSeek = useCallback(
    (video: HTMLVideoElement) => {
      const rs = roomSyncRef.current;
      if (!rs?.playback || rs.playback.media_id !== item.id) return;
      if (rs.playback.paused || awaitingStart(rs) || localCommand()) return;
      if (!canResumeAfterSeek(video, remuxSeekingRef.current)) return;
      const decision = rs.syncController.evaluateDrift(
        videoSnapshot(video, remuxSeekingRef.current, playbackRef.current),
        Date.now(),
        rs.clockEstimator,
        "drift",
        { isHost: rs.isHost },
      );
      const skipSecondSeekBelow = rs.syncController.isSteady() ? 0.8 : 1.2;
      if (decision.action === "play" && decision.needsSeek && Math.abs(decision.driftSecs ?? 0) < skipSecondSeekBelow) {
        applyRoomDecision({ ...decision, needsSeek: false });
      } else {
        applyRoomDecision(decision);
      }
    },
    [item.id, localCommand, applyRoomDecision],
  );
  resumeAfterSeekRef.current = resumeAfterSeek;

  const hasRoomSync = Boolean(roomSync);
  const roomPlaybackSeq = roomSync?.playback?.seq;
  const roomPlaybackMediaId = roomSync?.playback?.media_id;
  const roomPlaybackUpdatedAt = roomSync?.playback?.updated_at_ms;
  const roomIsHost = Boolean(roomSync?.isHost);
  const roomConnection = roomSync?.connectionId;

  // A paused room can be ready before the host presses play. Re-check when
  // returning from the background, since the server dropped our old report.
  useEffect(() => {
    const rs = roomSyncRef.current;
    const state = rs?.playback;
    const video = videoRef.current;
    if (!video || !rs || !state?.paused || state.media_id !== item.id) return;
    let reported = false;
    const check = () => {
      if (document.hidden) {
        reported = false;
        return;
      }
      if (roomSyncRef.current?.playback?.seq !== state.seq) return;
      const snapshot = videoSnapshot(video, remuxSeekingRef.current, playbackRef.current);
      // Only our own remux restart counts as seeking: Chrome leaves a paused 4K HEVC seek pending until play().
      const ready = canReportReady({ ...snapshot, seeking: remuxSeekingRef.current }, state.position_secs);
      if (ready !== reported && rs.onReady(state, ready, startupMs.current)) reported = ready;
      if (ready) setBuffering(false);
    };
    checkReadiness.current = check;
    const events = ["seeking", "seeked", "canplay", "progress", "loadeddata", "pause", "canplaythrough", "emptied", "waiting"];
    for (const event of events) video.addEventListener(event, check);
    // The socket's visibility listener must register us first.
    let visibilityTimer: number | undefined;
    const visible = () => {
      window.clearTimeout(visibilityTimer);
      if (document.hidden) reported = false;
      else visibilityTimer = window.setTimeout(check, 0);
    };
    document.addEventListener("visibilitychange", visible);
    check();
    // Video events alone race the decoder: a frame can land after "seeked" with no event
    // to follow, and the room would then wait out the server's timeout. Poll until ready.
    const poll = window.setInterval(() => {
      if (!reported) check();
    }, 150);
    return () => {
      checkReadiness.current = undefined;
      for (const event of events) video.removeEventListener(event, check);
      document.removeEventListener("visibilitychange", visible);
      window.clearTimeout(visibilityTimer);
      window.clearInterval(poll);
    };
  }, [roomConnection, roomPlaybackSeq, roomPlaybackMediaId, roomPlaybackUpdatedAt, item.id]);

  useEffect(() => {
    const rs = roomSyncRef.current;
    const video = videoRef.current;
    if (!rs || !rs.playback || !video) return;
    if (rs.playback.media_id !== item.id) return;
    const state = rs.playback;
    const pending = localCommand();
    if (pending) {
      if (rs.lastSyncReason === "heartbeat") return;
      if (rs.lastSyncFromMe && (rs.lastSyncReason !== pending.kind || Math.abs(state.position_secs - pending.position) > 0.25)) return;
    }
    pendingCommand.current = null;
    // Replace an obsolete remux playlist before its first segment lands.
    // Waiting for metadata here would fetch the new position on the old grid.
    if (!rs.lastSyncFromMe && rs.lastSyncReason === "seek" && playbackRef.current?.needsRemuxRetarget(state.position_secs)) {
      rs.syncController.acceptAuthoritative(state);
      applyRoomDecision({ action: "seek", targetSecs: state.position_secs, paused: state.paused, playbackRate: state.playback_rate });
      return;
    }
    if (state.start_at_ms !== undefined) {
      rs.syncController.acceptAuthoritative(state);
      const serverNow = () => rs.clockEstimator.estimatedServerNow(Date.now());
      const delay = startDelayMs(state.start_at_ms, serverNow(), startupMs.current);
      if (delay > 0 && !video.paused) {
        rs.syncController.markRemoteAction(Date.now());
        video.pause();
      }
      let stopMeasuring: (() => void) | undefined;
      startTimer.current = window.setTimeout(() => {
        if (roomSyncRef.current?.playback?.seq !== state.seq || remuxSeekingRef.current) return;
        if (video.seeking) {
          // Still decoding the seeked frame: call play() without seeking again so
          // the browser starts playing the instant the frame lands instead of wedging paused.
          if (video.paused) {
            applyRoomDecision({ action: "play", needsSeek: false, playbackRate: state.playback_rate });
          }
          return;
        }
        const target = projectTargetPosition(state, serverNow());
        const needsSeek = video.readyState >= 1 && Math.abs(currentMovieTime(video, playbackRef.current) - target) > 0.25;
        if (video.paused && !needsSeek) {
          stopMeasuring = measureStartup(video, (sample) => {
            startupMs.current = updateStartupMs(startupMs.current, sample);
          });
        }
        applyRoomDecision({ action: "play", targetSecs: target, needsSeek, playbackRate: state.playback_rate });
      }, delay);
      return () => {
        window.clearTimeout(startTimer.current);
        stopMeasuring?.();
      };
    }
    if (state.preparing) {
      rs.syncController.acceptAuthoritative(state);
      // A local seek already moved the playhead and may be rebuilding the source.
      const alreadySeeking = rs.lastSyncFromMe && rs.lastSyncReason === "seek";
      applyRoomDecision({ action: "pause", targetSecs: alreadySeeking ? undefined : state.position_secs, playbackRate: state.playback_rate });
      rs.onSyncStatusChange?.("seeking");
      return;
    }
    // Never fight this tab's own echoed play/pause/seek/heartbeat. Another device
    // of the same account is someone else here: it is followed like anyone.
    if (rs.lastSyncFromMe === true && rs.lastSyncReason !== "media") {
      rs.syncController.acceptAuthoritative(rs.playback);
      // No barrier if the other viewer went offline or is in the background.
      if (!state.paused && video.paused && (rs.lastSyncReason === "play" || rs.lastSyncReason === "seek")) {
        applyRoomDecision({ action: "play", playbackRate: state.playback_rate });
      }
      return;
    }
    const decision = rs.syncController.onServerSync(
      rs.playback,
      rs.lastSyncReason ?? "sync",
      Date.now(),
      rs.clockEstimator,
      videoSnapshot(video, remuxSeekingRef.current, playbackRef.current),
    );
    applyRoomDecision(decision);
  }, [hasRoomSync, roomPlaybackSeq, roomPlaybackMediaId, roomPlaybackUpdatedAt, item.id, applyRoomDecision]);

  useEffect(() => {
    if (!hasRoomSync) return;
    const timer = window.setInterval(() => {
      const rs = roomSyncRef.current;
      const video = videoRef.current;
      if (!rs || !rs.playback || !video) return;
      if (rs.playback.media_id !== item.id) return;
      if (localCommand() || stateRef.current.scrubbing || pendingSkipTarget.current !== null) return;
      const decision = rs.syncController.evaluateDrift(
        videoSnapshot(video, remuxSeekingRef.current, playbackRef.current),
        Date.now(),
        rs.clockEstimator,
        "drift",
        { isHost: rs.isHost },
      );
      applyRoomDecision(decision);
    }, 500);
    return () => window.clearInterval(timer);
  }, [hasRoomSync, item.id, applyRoomDecision]);

  useEffect(() => {
    if (!hasRoomSync || !roomIsHost) return;
    let prevTick: { posSecs: number; nowMs: number } | null = null;
    const timer = window.setInterval(() => {
      const rs = roomSyncRef.current;
      const video = videoRef.current;
      if (!rs || !rs.isHost || !rs.playback || !video || localCommand() || awaitingStart(rs)) {
        prevTick = null;
        return;
      }
      if (rs.playback.media_id !== item.id) {
        prevTick = null;
        return;
      }
      if (video.paused || video.ended || video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA || stateRef.current.scrubbing) {
        prevTick = null;
        return;
      }
      // Fell off the room clock (a stall, the lock screen, an occluded window):
      // catch up first, or the heartbeat would drag every guest back to replay.
      if (rs.syncController.isHostCatchingUp() || rs.syncController.isSeekInFlight()) {
        prevTick = null;
        return;
      }
      const nowMs = Date.now();
      const pos = currentMovieTime(video, playbackRef.current);
      const expected = projectTargetPosition(rs.playback, rs.clockEstimator.estimatedServerNow(nowMs));
      const ok = shouldSendHostHeartbeat({
        hidden: document.hidden,
        sinceVisibleMs: nowMs - visibleSinceRef.current,
        posSecs: pos,
        expectedSecs: expected,
        rate: rs.playback.playback_rate,
        nowMs,
        prev: prevTick,
      });
      prevTick = document.hidden ? null : { posSecs: pos, nowMs };
      if (!ok) return;
      rs.onHostHeartbeat({
        positionSecs: pos,
        mediaId: item.id,
        seenSeq: rs.syncController.getLastAppliedSeq(),
        durationSecs: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined,
      });
    }, 4_000);
    return () => window.clearInterval(timer);
  }, [hasRoomSync, roomIsHost, item.id]);

  // Leaving the phone's own full-screen player: line up with the room right away.
  useEffect(() => {
    const video = videoRef.current;
    if (!hasRoomSync || !video) return;
    let timer: number | undefined;
    const resync = () => {
      if (document.fullscreenElement) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const rs = roomSyncRef.current;
        const current = videoRef.current;
        if (!rs?.playback || !current || rs.playback.media_id !== item.id) return;
        applyRoomDecision(
          rs.syncController.evaluateDrift(
            videoSnapshot(current, remuxSeekingRef.current, playbackRef.current),
            Date.now(),
            rs.clockEstimator,
            "drift",
            { isHost: rs.isHost },
          ),
        );
      }, 300);
    };
    video.addEventListener("webkitendfullscreen", resync);
    document.addEventListener("fullscreenchange", resync);
    return () => {
      window.clearTimeout(timer);
      video.removeEventListener("webkitendfullscreen", resync);
      document.removeEventListener("fullscreenchange", resync);
    };
  }, [hasRoomSync, item.id, applyRoomDecision]);

  // Auto-hide the "Resumed from MM:SS" pill after 5 s.
  useEffect(() => {
    if (resumedAtSecs <= 0) return;
    const timer = window.setTimeout(() => setResumedAtSecs(0), RESUME_BANNER_MS);
    return () => window.clearTimeout(timer);
  }, [resumedAtSecs]);

  useEffect(() => {
    if (!buffering) {
      setBufferingShown(false);
      return;
    }
    const timer = window.setTimeout(() => setBufferingShown(true), BUSY_RING_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [buffering]);

  // Timers stop only when the player goes away. The effect below runs again whenever a parent
  // hands in a new callback (a watch room re-renders on every update); stopping them there left
  // the ±10 s bubble on screen, the controls up for good and a pending skip dropped.
  useEffect(
    () => () => {
      window.clearTimeout(hudTimer.current);
      window.clearTimeout(flashTimer.current);
      window.clearTimeout(tapTimer.current);
      window.clearTimeout(skipCommitTimer.current);
      pendingSkipTarget.current = null;
      pendingSkipDelta.current = 0;
      clearCountdown();
    },
    [clearCountdown],
  );

  // Fullscreen, PiP support and keyboard shortcuts.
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
          if (!e.repeat) togglePlay();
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
          if (show && !(roomSyncRef.current && !roomSyncRef.current.canControl)) {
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
          if ((!document.fullscreenElement && !stateRef.current.expanded) || Boolean(roomSyncRef.current)) {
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
    const pb = playbackRef.current;
    if (pb) {
      const ranges = pb.bufferedMovieRanges();
      const last = ranges[ranges.length - 1];
      if (last) setBufferedEnd(last[1]);
      return;
    }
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
    // A double tap on a phone skips 10 s; only a mouse double-click means full screen.
    if (lastPointerType.current !== "mouse") return;
    if ((e.target as HTMLElement)?.closest("button, a, input, [role='menu'], [role='slider']")) return;
    void toggleFullscreen();
  };


  // Picking an episode asks first: the list closes and a card with the
  // episode's picture waits for a yes.
  const askToSwitch = (episode: LibraryItem) => {
    const rs = roomSyncRef.current;
    if (rs && !rs.canControl) {
      denyRoomControl();
      return;
    }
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
          const picked = pendingEpisode;
          setPendingEpisode(null);
          const rs = roomSyncRef.current;
          if (rs) {
            if (!rs.canControl) {
              denyRoomControl();
              return;
            }
            rs.onRequestMediaChange?.(picked.id);
            return;
          }
          navigate(watchPath(picked), { replace: true });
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
  const roomPlayback = roomSync?.playback ?? null;
  const showPaused = paused && !(roomSync && awaitingStart(roomSync));
  const roomFinished = Boolean(
    roomPlayback &&
      roomPlayback.media_id === item.id &&
      roomPlayback.paused &&
      (roomSync?.lastSyncReason === "ended" ||
        (roomPlayback.duration_secs != null && roomPlayback.position_secs >= roomPlayback.duration_secs - 1.5)),
  );
  const showUpNext =
    Boolean(next) &&
    !nextDismissed &&
    (roomFinished ||
      inFinalCredits ||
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
          // With its panel away, a room floats its voice and chat buttons top right.
          roomSync && theater && styles.cornerTaken,
          sidePanelOpen && styles.sidePanelOpen,
          menuLeaving && styles.menuLeaving,
          (episodesRowOpen || asking) && styles.centerCovered,
        )}
        onPointerMove={bumpHud}
        onPointerDownCapture={(e) => {
          lastPointerType.current = e.pointerType;
        }}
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
            const rs = roomSyncRef.current;
            const video = videoRef.current;
            if (rs?.playback && video && rs.playback.media_id === item.id) {
              const decision = rs.syncController.evaluateDrift(
                videoSnapshot(video, remuxSeekingRef.current, playbackRef.current),
                Date.now(),
                rs.clockEstimator,
                "drift",
                { isHost: rs.isHost },
              );
              applyRoomDecisionRef.current(decision);
            }
          }}
          onCanPlay={() => {
            setBuffering(false);
            clearFreezeFrame();
            const rs = roomSyncRef.current;
            const video = videoRef.current;
            if (rs && !remuxSeekingRef.current && !video?.seeking && rs.syncController.isSeekInFlight()) {
              rs.syncController.markSeekComplete(Date.now());
            }
            if (video) resumeAfterSeek(video);
          }}
          onPlay={() => {
            setPaused(false);
            bumpHud();
            const rs = roomSyncRef.current;
            if (
              rs &&
              rs.canControl &&
              !localCommand() &&
              !remuxSeekingRef.current &&
              !rs.syncController.shouldSuppressLocalEmit(Date.now()) &&
              rs.syncController.getAuthoritative()?.paused === true
            ) {
              const video = videoRef.current;
              const pos = video ? currentMovieTime(video, playbackRef.current) : stateRef.current.currentTime;
              rs.onLocalPlay(pos);
            }
          }}
          onPause={() => {
            setPaused(true);
            setHudVisible(true);
            const rs = roomSyncRef.current;
            const video = videoRef.current;
            if (
              rs &&
              rs.canControl &&
              !localCommand() &&
              !remuxSeekingRef.current &&
              !video?.ended &&
              // The lock screen or a hidden tab paused it: the room plays on.
              !isSystemPause(document.hidden, Date.now() - visibleSinceRef.current) &&
              !rs.syncController.shouldSuppressLocalEmit(Date.now()) &&
              rs.syncController.getAuthoritative()?.paused === false
            ) {
              const pos = video ? currentMovieTime(video, playbackRef.current) : stateRef.current.currentTime;
              rs.onLocalPause(pos);
            }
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
              setCurrentTime(currentMovieTime(video, playbackRef.current));
            }
            syncBuffer();
          }}
          onSeeked={() => {
            const video = videoRef.current;
            if (!video) return;
            setCurrentTime(currentMovieTime(video, playbackRef.current));
            // A paused 4K HEVC video shows its frame at HAVE_CURRENT_DATA and goes no further until it plays.
            const shown = video.paused ? HTMLMediaElement.HAVE_CURRENT_DATA : HTMLMediaElement.HAVE_FUTURE_DATA;
            if (video.readyState >= shown) setBuffering(false);
            clearFreezeFrame();
            const rs = roomSyncRef.current;
            if (rs && !remuxSeekingRef.current && rs.syncController.isSeekInFlight()) {
              rs.syncController.markSeekComplete(Date.now());
            }
            resumeAfterSeek(video);
          }}
          onEnded={() => {
            setPaused(true);
            setHudVisible(true);
            const rs = roomSyncRef.current;
            const video = videoRef.current;
            if (rs) {
              // The room stops at the end for everyone; the host picks what's next.
              if (rs.playback?.media_id === item.id && video && !localCommand() && !awaitingStart(rs) && video.ended) {
                rs.onEnded?.(item.id, currentMovieTime(video, playbackRef.current));
              }
              return;
            }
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

        {autoplayMutedNotice && !mini && (
          <button
            type="button"
            className={styles.unmutePill}
            aria-label={local("Click to unmute")}
            onClick={(e) => {
              e.stopPropagation();
              setAutoplayMutedNotice(false);
              setMutedState(false);
              const video = videoRef.current;
              if (video) {
                video.muted = false;
                if (video.volume === 0) {
                  video.volume = 0.7;
                  setVolumeState(0.7);
                }
                const rs = roomSyncRef.current;
                if (rs && tapInRoom(rs.syncController.getAuthoritative()?.paused === false, video.paused, video.ended) === "play_locally") {
                  joinRoomPlayback(video, rs);
                }
              }
            }}
          >
            <Volume2 aria-hidden />
            <span>{local("Click to unmute")}</span>
          </button>
        )}

        {!mini && (
          <PlayerOverlays
            title={title}
            subtitle={subtitle}
            backTo={backTo}
            phase={phase}
            paused={showPaused}
            buffering={bufferingShown}
            savedAtSecs={roomViewer ? 0 : savedAtSecs}
            resolution={resolution}
            sourceHeight={session?.source_height ?? 0}
            maxQuality={maxQuality}
            streamLevels={item.explore ? levels : undefined}
            quality={item.explore ? level : quality}
            qualityOpen={activeMenu === "quality"}
            onToggleQuality={() => {
              bumpHud();
              setActiveMenu((prevMenu) => (prevMenu === "quality" ? "none" : "quality"));
            }}
            onSelectQuality={(value) => {
              if (typeof value !== "number") return setQuality(value);
              remoteRef.current?.select(value);
              setActiveMenu("none");
              bumpHud();
            }}
            sheet={sheet}
            seekFlash={seekFlash}
            resumedAtSecs={roomSync ? 0 : resumedAtSecs}
            subNotice={roomToast ?? subtitles.notice}
            skipChapter={activeMenu !== "none" || asking ? null : activeSkippable}
            next={next}
            showUpNext={showUpNext}
            nextCountdown={nextCountdown}
            nextLocked={Boolean(roomSync && !roomSync.canControl)}
            roomEnd={roomFinished && !next ? (roomSync?.canControl ? "host" : "guest") : null}
            onTogglePlay={roomViewer ? undefined : togglePlay}
            onSkip={roomViewer ? undefined : skipBy}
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
            <PlayerSheet placement={sheet} title={local("Switch episode")} aside={show?.name} onClose={() => setPendingEpisode(null)}>
              {switchPrompt(true)}
            </PlayerSheet>
          ) : (
            switchPrompt(false)
          ))}

        {!mini && activeMenu === "episodes" && show && sheet && (
          <PlayerSheet placement={sheet} title={local("Episodes")} aside={show.name} fill onClose={() => setActiveMenu("none")}>
            {episodesDrawer(true)}
          </PlayerSheet>
        )}

        {!isError && !mini && (
          <PlayerBar
            paused={showPaused}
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
            hasEpisodes={Boolean(show) && !roomViewer}
            showSkip={!roomViewer}
            showSpeed={!roomViewer}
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
            showTheater={!immersive || Boolean(roomSync)}
            onToggleTheater={() => {
              bumpHud();
              onToggleTheater();
            }}
            canControl={roomSync ? roomSync.canControl : true}
            onControlDenied={roomSync ? denyRoomControl : undefined}
          />
        )}
      </div>
    </SheetHostsContext>
  );
}
