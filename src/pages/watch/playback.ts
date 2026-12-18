import Hls, { ErrorDetails, ErrorTypes, Events, PlaylistLevelType, type ErrorData, type FragLoadedData } from "hls.js";
import {
  api,
  ApiError,
  type MediaId,
  type ProgressReport,
  type SessionResponse,
  type StartSessionRequest,
  type SubtitleTrackResponse,
} from "@/api";
import { cachedBandwidth, detectCapabilities, measureBandwidth } from "./capabilities";
import { isRemuxTimeBuffered, startGapNudgeTarget, type TimeRange } from "./bufferBounds";
import { rememberSubtitleChoice, resolveInitialSubtitleTrack, type QualityPreset } from "./playerPrefs";

export type Phase =
  | { kind: "starting" }
  | { kind: "playing" }
  | { kind: "busy" }
  | { kind: "failed"; message: string };

export interface SubtitleState {
  tracks: SubtitleTrackResponse[];
  activeTrackId: number | null;
  offsetMs: number;
  dirty: boolean;
  localOnly: boolean;
  saving: boolean;
  notice: string | null;
}

export interface PlaybackOptions {
  movieId: MediaId;
  showKey: string | null;
  startSecs: number;
  audioTrack: number | null;
  subtitleTrack: number | null;
  accountSubtitleLanguage: string | null;
  accountAudioLanguage: string | null;
  quality: QualityPreset;
  /** Whether to auto-play immediately after attaching media (defaults to true). */
  autoPlay?: boolean;
  /** Optional live start-position callback evaluated right before starting a session (e.g. Watch Room late-join). */
  getLiveStartSecs?: () => number;
  /** Optional live auto-play callback evaluated at attach/manifest time (e.g. Watch Room pause/play state). */
  getLiveAutoPlay?: () => boolean;
  /** Optional notification when an async remux/HLS seek starts or completes. */
  onSeekInFlightChange?: (seeking: boolean) => void;
  /** Optional notification whenever a main media fragment finishes buffering (MSE does not emit <video> progress). */
  onBufferUpdate?: () => void;
  /** Optional notification right after the first media buffer is ready and aligned to live time. */
  onFirstBufferReady?: () => void;
  /** In a watch room: authorizes independent per-member streams for the room's active title. */
  roomId?: string;
  /** A watch room's link guest has no account: save no progress or subtitle timing. */
  readOnly?: boolean;
  /** The account may not save subtitle timing for everyone: keep it on this device. */
  localSubtitleTiming?: boolean;
}

export interface PlaybackEvents {
  onPhase: (phase: Phase) => void;
  onSession: (session: SessionResponse) => void;
  onBeforeDetach?: () => void;
  onSubtitles?: (state: SubtitleState) => void;
  onActiveCues?: (cues: string[]) => void;
  onProgressSaved?: (positionSecs: number) => void;
  /** A short message that needs no error screen. */
  onNotice?: (message: string) => void;
}

/**
 * After a pause this long, check the session still exists before playing on.
 * The server parks an idle session and starts it again on the next segment
 * request, so only one it removed (hours later, or after a restart) needs a new start.
 */
const SESSION_CHECK_AFTER_MS = 60_000;
const SAVE_EVERY_MS = 10_000;
const SEEK_SAVE_DELAY_MS = 1_500;
/** Only native controls emit uncommitted seeks. Player taps are already coalesced. */
const REMUX_SEEK_DEBOUNCE_MS = 120;
/** Playback counts as stalled after waiting this long for data while playing. */
const STALL_MS = 3_000;
/** Reopen automatically if a new stream still has no playable data after this long. */
const START_TIMEOUT_MS = 15_000;
/** Buffering right after a start or a seek is normal, not a slow connection. */
const STALL_GRACE_MS = 6_000;
/** Between two quality drops, so a shaky connection does not restart the stream again and again. */
const ADAPT_COOLDOWN_MS = 30_000;
const STALL_PROBE_BYTES = 512 * 1024;
/** Ask for a quality well under what was being streamed when it stalled. */
const STALL_HEADROOM = 0.65;
/** A stream that keeps failing is reported instead of being retried forever. */
const MAX_RECOVERIES = 3;
const RECOVERY_WINDOW_MS = 2 * 60 * 1000;
const SUB_SAVE_DELAY_MS = 1_500;
const SUB_MAX_OFFSET_MS = 600_000;
const SUB_NOTICE_MS = 3_000;

const isRemux = (session: SessionResponse | null) =>
  typeof session?.decision === "object" && "DirectStreamRemux" in session.decision;

export function formatSubtitleOffset(ms: number): string {
  if (ms === 0) return "0.0s";
  return `${ms > 0 ? "+" : "−"}${(Math.abs(ms) / 1000).toFixed(1)}s`;
}

/**
 * One playback of one file: its server session, the HLS player, saving
 * progress, subtitle timing sync, and recovering when the server dropped an
 * idle session. Pages create it on mount and dispose it on unmount.
 */
export class Playback {
  private readonly video: HTMLVideoElement;
  private readonly options: PlaybackOptions;
  private readonly events: PlaybackEvents;
  private hls: Hls | null = null;
  private session: SessionResponse | null = null;
  /** Bumped by every start and by dispose, so a slow answer for an old start is dropped. */
  private generation = 0;
  private audioRequest = 0;
  private pendingAudio: number | null = null;
  private pendingRemux: number | null = null;
  private sourceEvents = new AbortController();
  private h264Only = false;
  private quality: QualityPreset;
  private audioTrack: number | null;
  private subtitleChoice: number | null;
  private subtitleRevision = 0;
  private guestOffsets = new Map<number, number>();
  private subtitles: SubtitleTrackResponse[] = [];
  private boundCueTrack: TextTrack | null = null;
  private lastCueKey = "";
  /** The offset baked into the cues currently held by the player for each track. */
  private loadedOffsets = new Map<number, number>();
  /** Original start/end times per cue, so repeated nudges never add up. */
  private cueBase = new WeakMap<TextTrackCue, { start: number; end: number; delta: number }>();
  /**
   * Per-discontinuity initPTS lead (decodeTime - playlistSlot) in seconds.
   * hls.js shifts BOTH the video SourceBuffer (`timestampOffset = -lead`) and
   * parsed WebVTT cues by `-lead`, so cues must stay at `movieTime - lead + deltaSecs`.
   * Tracking `lead` lets us recover movieTime for deduplication and rebase existing
   * cues if `initPTS` changes after a far seek.
   */
  private hlsCueLead: (number | undefined)[] = [];
  private hlsCueCc = 0;
  private hlsVideoCc = 0;
  private subOffsetMs = 0;
  private subSaving = false;
  private subNotice: string | null = null;
  private subSaveTimer: number | undefined;
  private subNoticeTimer: number | undefined;
  /** Text track changes are only the viewer's once the saved choice was applied. */
  private subtitlesApplied = false;
  /** The iPhone's own player is open; it draws only text tracks set to showing. */
  private nativeFullscreen = false;
  /** Playback stalled while the iPhone's own player was open; checked again once it closes. */
  private stalledInNative = false;
  private pausedAt: number | null = null;
  private recoveries: number[] = [];
  private saveTimer: number | undefined;
  private seekTimer: number | undefined;
  private remuxSeekTimer: number | undefined;
  private remuxSeekSeq = 0;
  private remuxSeekWasPlaying = true;
  private seekInFlightNotified = false;
  private internalSeekTarget: number | null = null;
  private attachedAtPos = 0;
  private awaitingFirstBuffer = false;
  private startTimer: number | undefined;
  private stallTimer: number | undefined;
  /** Bits per second of the stream being played, from the last segment. */
  private streamBps = 0;
  private startedAt = 0;
  private adaptedAt = 0;
  private adapting = false;

  constructor(video: HTMLVideoElement, options: PlaybackOptions, events: PlaybackEvents) {
    this.video = video;
    this.options = options;
    this.events = events;
    this.quality = options.quality;
    this.audioTrack = options.audioTrack;
    this.subtitleChoice = options.subtitleTrack;
  }

  start(): void {
    const { video } = this;
    video.addEventListener("playing", this.onPlaying);
    video.addEventListener("pause", this.onPause);
    video.addEventListener("play", this.onPlay);
    video.addEventListener("seeking", this.onSeeking);
    video.addEventListener("seeked", this.onSeeked);
    video.addEventListener("ended", this.onEnded);
    video.addEventListener("waiting", this.onWaiting);
    video.addEventListener("canplay", this.onCanPlay);
    video.textTracks.addEventListener("change", this.onTextTracksChange);
    video.textTracks.addEventListener("addtrack", this.onAddTextTrack);
    document.addEventListener("fullscreenchange", this.onFullscreenChange);
    video.addEventListener("webkitbeginfullscreen", this.onNativeFullscreenBegin);
    video.addEventListener("webkitendfullscreen", this.onNativeFullscreenEnd);
    window.addEventListener("pagehide", this.onPageHide);
    window.addEventListener("pageshow", this.onPageShow);
    this.saveTimer = window.setInterval(() => {
      if (!video.paused) this.save();
    }, SAVE_EVERY_MS);

    const revision = this.subtitleRevision;
    api.listSubtitles(this.options.movieId).then(
      (tracks) => {
        if (revision !== this.subtitleRevision) return;
        this.subtitles = tracks.filter((track) => track.is_text);
        for (const track of this.subtitles) {
          if (!this.loadedOffsets.has(track.track_id)) {
            this.loadedOffsets.set(track.track_id, track.offset_ms);
          }
        }
        this.subtitleChoice = resolveInitialSubtitleTrack(
          this.subtitles,
          this.options.movieId,
          this.options.showKey,
          this.options.subtitleTrack,
          this.options.accountSubtitleLanguage,
        );
        const active = this.activeSubtitle();
        this.subOffsetMs = active?.offset_ms ?? 0;
        if (this.session?.decision === "DirectPlay") this.attachDirectSubtitles();
        this.applySubtitleChoice();
        this.emitSubtitles();
      },
      () => undefined,
    );
    void this.open(this.options.startSecs);
  }

  dispose(): void {
    this.generation += 1;
    this.subtitleRevision += 1;
    this.sourceEvents.abort();
    this.flushSubtitleSave(true);
    this.save(true);
    void this.stopSession(true);
    this.destroyHls();
    this.unbindCueTrack();
    this.clearDirectSubtitles();
    const { video } = this;
    video.removeEventListener("playing", this.onPlaying);
    video.removeEventListener("pause", this.onPause);
    video.removeEventListener("play", this.onPlay);
    video.removeEventListener("seeking", this.onSeeking);
    video.removeEventListener("seeked", this.onSeeked);
    video.removeEventListener("ended", this.onEnded);
    video.removeEventListener("waiting", this.onWaiting);
    video.removeEventListener("canplay", this.onCanPlay);
    video.textTracks.removeEventListener("change", this.onTextTracksChange);
    video.textTracks.removeEventListener("addtrack", this.onAddTextTrack);
    document.removeEventListener("fullscreenchange", this.onFullscreenChange);
    video.removeEventListener("webkitbeginfullscreen", this.onNativeFullscreenBegin);
    video.removeEventListener("webkitendfullscreen", this.onNativeFullscreenEnd);
    window.removeEventListener("pagehide", this.onPageHide);
    window.removeEventListener("pageshow", this.onPageShow);
    window.clearInterval(this.saveTimer);
    window.clearTimeout(this.seekTimer);
    window.clearTimeout(this.remuxSeekTimer);
    this.remuxSeekSeq += 1;
    this.setSeekInFlight(false);
    window.clearTimeout(this.startTimer);
    window.clearTimeout(this.stallTimer);
    window.clearTimeout(this.subSaveTimer);
    window.clearTimeout(this.subNoticeTimer);
    video.removeAttribute("src");
    video.load();
  }

  /** After a busy server or a failure, try again from where the viewer was. */
  retry(): void {
    this.recoveries = [];
    void this.open(this.position());
  }

  /**
   * Switch streaming quality (Auto / Original / explicit resolution) at the current time.
   * With `reopen` false the choice only applies to the next start: the stream
   * already plays as it asks.
   */
  setQuality(preset: QualityPreset, reopen = true): void {
    if (preset === this.quality) return;
    this.quality = preset;
    if (!reopen) return;
    this.recoveries = [];
    void this.open(this.position(), !this.video.paused);
  }

  /**
   * Ask whether the server still plays this session. It stops one past a
   * picture limit the super admin just lowered; that one starts again where
   * the viewer was, within the new limit.
   */
  checkSession(): void {
    if (this.session) void this.reopenIfGone(this.session);
  }

  async selectTranslatedSubtitles(): Promise<void> {
    const revision = this.subtitleRevision;
    const tracks = await api.listSubtitles(this.options.movieId).catch(() => null);
    // A later manual choice or disposing this player takes precedence.
    if (!tracks || revision !== this.subtitleRevision) return;
    const text = tracks.filter((track) => track.is_text);
    // The server appends the generated track after embedded and sidecar tracks.
    const vi = [...text].reverse().find((track) => /^vi(?:e|-.+)?$/i.test(track.language?.trim() ?? ""));
    if (!vi) return;
    this.subtitles = text;
    // A playlist opened before translation has no Vietnamese rendition.
    // Add the new VTT to the existing video without touching its source or buffers.
    if (this.session && !Array.from(this.video.textTracks).some((track) => track.label === vi.label)) {
      this.appendSubtitleFile(vi);
    }
    this.selectSubtitleTrack(vi.track_id);
    this.applySubtitleChoice();
    this.emitSubtitles();
  }

  private reloadSubtitlePlaylist(): void {
    // A pending stream switch will load the updated playlist itself.
    if (!this.session || this.remuxSeekTimer !== undefined || this.pendingRemux !== null || this.pendingAudio !== null) return;
    const playing = !this.video.paused && !this.video.ended;
    this.setSeekInFlight(true);
    this.attach(this.session, this.position(), true, playing);
  }

  async switchAudio(trackId: number): Promise<void> {
    const current = this.session;
    if (!current || trackId === (this.pendingAudio ?? this.audioTrack)) return;
    const request = ++this.audioRequest;
    const generation = this.generation;
    const active = () => generation === this.generation && this.session === current && request === this.audioRequest;
    const position = this.position();
    const wasPlaying = !this.video.paused;
    this.pendingAudio = trackId;
    this.setSeekInFlight(true);
    try {
      const updated = await api.switchAudio(current.session_id, trackId, position);
      if (!active()) return;
      this.pendingAudio = null;
      // Only the start answer carries direct_url, so keep it.
      this.session = { ...updated, direct_url: current.direct_url };
      this.audioTrack = updated.audio_track;
      this.events.onSession(this.session);
      this.attach(this.session, this.position(), true, wasPlaying);
    } catch (error) {
      if (!active()) return;
      this.pendingAudio = null;
      this.setSeekInFlight(false);
      if (error instanceof ApiError && error.status === 404) {
        // The session was dropped while paused: a new one starts with this track.
        this.audioTrack = trackId;
        void this.open(this.position(), wasPlaying);
      } else if (error instanceof ApiError && error.status === 409) {
        // A watch room's shared stream: one member cannot switch it for everyone.
        this.events.onNotice?.("The room shares one stream, so its audio track is the same for everyone.");
      } else {
        this.events.onPhase({ kind: "failed", message: describe(error, "The audio track could not be changed.") });
      }
    }
  }

  selectSubtitleTrack(trackId: number | null): void {
    const active = trackId === null ? null : (this.subtitles.find((t) => t.track_id === trackId) ?? null);
    this.subtitleRevision += 1;
    rememberSubtitleChoice(this.options.movieId, this.options.showKey, active);
    if (!this.options.readOnly) {
      void api
        .setPreferences({
          audio_language: this.options.accountAudioLanguage,
          subtitle_language: active?.language ?? null,
        })
        .catch(() => undefined);
    }

    if (trackId === this.subtitleChoice) return;
    this.flushSubtitleSave(false);
    this.subtitleChoice = trackId;
    this.subOffsetMs = active ? (this.guestOffsets.get(active.track_id) ?? active.offset_ms) : 0;
    const loaded = active && (this.loadedOffsets.get(active.track_id) ?? active.offset_ms);
    if (loaded !== null && loaded !== this.subOffsetMs && this.usesNativeSubtitlePlaylist()) {
      this.reloadSubtitlePlaylist();
    }
    this.applySubtitleChoice();
    this.applyCueShift();
    this.save();
    this.emitSubtitles();
  }

  nudgeSubtitleOffset(deltaMs: number): void {
    this.setSubtitleOffset(this.subOffsetMs + deltaMs);
  }

  setSubtitleOffset(offsetMs: number): void {
    const track = this.activeSubtitle();
    if (!track) return;
    const clamped = Math.max(-SUB_MAX_OFFSET_MS, Math.min(SUB_MAX_OFFSET_MS, Math.round(offsetMs)));
    this.subOffsetMs = clamped;
    this.applyCueShift();
    this.emitSubtitles();
    window.clearTimeout(this.subSaveTimer);
    const trackId = track.track_id;
    if (this.timingStaysLocal()) {
      this.guestOffsets.set(trackId, clamped);
      if (!this.usesNativeSubtitlePlaylist() || this.loadedOffsets.get(trackId) === clamped) {
        this.subSaveTimer = undefined;
        return;
      }
    }
    this.subSaveTimer = window.setTimeout(() => {
      this.subSaveTimer = undefined;
      if (this.timingStaysLocal()) {
        if (this.usesNativeSubtitlePlaylist() && this.loadedOffsets.get(trackId) !== clamped) this.reloadSubtitlePlaylist();
      } else {
        void this.saveSubtitleOffset(trackId, clamped, false);
      }
    }, SUB_SAVE_DELAY_MS);
  }

  // ---------------------------------------------------------------- session

  /**
   * `hls.js` shifts `SourceBuffer.timestampOffset = -lead` (`lead = decodeTime - playlistSlot`),
   * so `<video>.currentTime` equals `movieTime - lead`. On DirectStreamRemux MKVs with 5-10 s
   * keyframes, `lead` can be -4 s..+6 s while a Transcode/DirectPlay viewer has `lead ≈ 0 s`.
   * Converting through `lead` keeps every viewer, chapter, progress report and Watch Room clock
   * on the exact same true movie timeline.
   */
  timelineLead(): number {
    if (!this.hls) return 0;
    const lead = this.hlsCueLead[this.hlsVideoCc];
    return typeof lead === "number" && Number.isFinite(lead) ? lead : 0;
  }

  currentMovieTime(): number {
    if (this.awaitingFirstBuffer) return this.attachedAtPos;
    const raw = this.video.currentTime;
    if (!Number.isFinite(raw)) return 0;
    return Math.max(0, raw + this.timelineLead());
  }

  toVideoTime(movieSecs: number): number {
    if (!Number.isFinite(movieSecs)) return 0;
    return Math.max(0, movieSecs - this.timelineLead());
  }

  isMovieTimeBuffered(movieSecs: number): boolean {
    return this.isBuffered(this.toVideoTime(movieSecs));
  }

  // A second seek can supersede the first before this source has metadata.
  needsRemuxRetarget(movieSecs: number): boolean {
    return this.awaitingFirstBuffer && !!this.hls && isRemux(this.session) && Math.abs(movieSecs - this.attachedAtPos) > 0.25;
  }

  bufferedMovieRanges(): Array<[number, number]> {
    const { buffered } = this.video;
    const lead = this.timelineLead();
    const ranges: Array<[number, number]> = [];
    for (let i = 0; i < buffered.length; i += 1) {
      const start = Math.max(0, buffered.start(i) + lead);
      const end = Math.max(start, buffered.end(i) + lead);
      if (end > start) ranges.push([start, end]);
    }
    return ranges;
  }

  seekToMovieTime(movieSecs: number): void {
    const clampedMovie = Number.isFinite(movieSecs) ? Math.max(0, movieSecs) : 0;
    const videoTarget = this.toVideoTime(clampedMovie);
    if (!this.hls || !isRemux(this.session)) {
      this.video.currentTime = videoTarget;
      return;
    }
    // Once a restart request has left the browser the old buffer belongs to
    // a superseded playlist, even when the user jumps straight back into it.
    if (this.pendingRemux === null && this.isBuffered(videoTarget)) {
      if (this.remuxSeekTimer !== undefined) {
        window.clearTimeout(this.remuxSeekTimer);
        this.remuxSeekTimer = undefined;
        this.remuxSeekSeq += 1;
        this.setSeekInFlight(false);
        this.hls.startLoad();
      }
      this.setVideoTimeInternally(videoTarget);
      return;
    }
    // Both the scrubber and the skip buttons commit a final target. A room
    // command is also final, so none of these should wait for a second debounce.
    this.prepareRemuxSeek(clampedMovie);
    this.setVideoTimeInternally(videoTarget);
    void this.performRemuxSeek(clampedMovie);
  }

  private prepareRemuxSeek(movieTarget: number): void {
    if (this.remuxSeekTimer === undefined) {
      this.remuxSeekWasPlaying = this.options.getLiveAutoPlay
        ? this.options.getLiveAutoPlay()
        : !this.video.paused;
    }
    // Stop loading the old keyframe grid before moving the playhead.
    this.hls?.stopLoad();
    window.clearTimeout(this.remuxSeekTimer);
    window.clearTimeout(this.stallTimer);
    this.startedAt = Date.now();
    this.attachedAtPos = movieTarget;
    this.remuxSeekSeq += 1;
    this.setSeekInFlight(true);
  }

  private position(): number {
    const time = this.currentMovieTime();
    if (this.pendingRemux !== null) return this.attachedAtPos;
    return Number.isFinite(time) && (time > 0 || this.video.readyState >= 1) ? time : this.options.startSecs;
  }

  private setSeekInFlight(seeking: boolean): void {
    if (!seeking && (this.pendingAudio !== null || this.pendingRemux !== null)) return;
    if (this.seekInFlightNotified === seeking) return;
    this.seekInFlightNotified = seeking;
    this.options.onSeekInFlightChange?.(seeking);
  }

  private async open(position: number, autoPlay = this.options.autoPlay ?? true): Promise<void> {
    const generation = ++this.generation;
    if (this.pendingAudio !== null) this.audioTrack = this.pendingAudio;
    this.pendingAudio = null;
    this.pendingRemux = null;
    this.setSeekInFlight(true);
    this.sourceEvents.abort();
    if (this.hls) {
      this.events.onBeforeDetach?.();
      this.destroyHls();
    }
    window.clearTimeout(this.remuxSeekTimer);
    this.remuxSeekTimer = undefined;
    window.clearTimeout(this.startTimer);
    this.startTimer = undefined;
    this.events.onPhase({ kind: "starting" });
    await this.stopSession(false);
    // An explicit quality choice does not need a 1 MB speed test before starting.
    const bps = this.quality === "auto" ? await measureBandwidth() : cachedBandwidth();
    if (generation !== this.generation) return;

    const livePos = this.options.getLiveStartSecs ? this.options.getLiveStartSecs() : position;
    const request: StartSessionRequest = {
      movie_id: this.options.movieId,
      measured_bps: bps,
      start_secs: livePos,
      audio_track: this.audioTrack,
      quality_tier: this.quality === "auto" ? null : this.quality,
      client_capabilities: detectCapabilities(this.video, this.h264Only),
      room_id: this.options.roomId,
    };
    let session: SessionResponse;
    try {
      session = await api.startSession(request).catch((error: unknown) => {
        // A saved audio track can vanish when the file is replaced; the default then plays.
        if (error instanceof ApiError && error.status === 404 && request.audio_track != null) {
          this.audioTrack = null;
          return api.startSession({ ...request, audio_track: null });
        }
        throw error;
      });
    } catch (error) {
      if (generation !== this.generation) return;
      this.setSeekInFlight(false);
      if (error instanceof ApiError && error.isBusy) this.events.onPhase({ kind: "busy" });
      else this.events.onPhase({ kind: "failed", message: describe(error, "Playback could not start.") });
      return;
    }
    if (generation !== this.generation) {
      void api.stopSession(session.session_id, true).catch(() => undefined);
      return;
    }
    this.session = session;
    this.audioTrack = session.audio_track;
    this.events.onSession(session);
    const shouldAutoPlay = this.options.getLiveAutoPlay
      ? this.options.getLiveAutoPlay()
      : autoPlay;
    this.attach(session, livePos, false, shouldAutoPlay);
  }

  private async stopSession(keepalive: boolean): Promise<void> {
    const session = this.session;
    this.session = null;
    if (session) await api.stopSession(session.session_id, keepalive).catch(() => undefined);
  }

  // ----------------------------------------------------------------- source

  private attach(session: SessionResponse, position: number, reload: boolean, autoPlay = true): void {
    this.sourceEvents.abort();
    this.sourceEvents = new AbortController();
    this.pendingRemux = null;
    window.clearTimeout(this.remuxSeekTimer);
    this.remuxSeekTimer = undefined;
    window.clearTimeout(this.startTimer);
    this.startTimer = undefined;
    this.remuxSeekSeq += 1;
    if (this.hls) this.events.onBeforeDetach?.();
    this.destroyHls();
    this.unbindCueTrack();
    this.clearDirectSubtitles();
    this.subtitlesApplied = false;
    this.streamBps = 0;
    this.startedAt = Date.now();
    this.internalSeekTarget = null;
    this.attachedAtPos = position;
    this.awaitingFirstBuffer = true;
    this.hlsCueLead = [];
    this.hlsCueCc = 0;
    this.hlsVideoCc = 0;
    // Fresh playlists and DirectPlay tracks serve cues at the latest saved offset.
    for (const track of this.subtitles) this.loadedOffsets.set(track.track_id, track.offset_ms);
    const { video } = this;
    const shouldAutoPlayNow = () =>
      this.options.getLiveAutoPlay ? this.options.getLiveAutoPlay() : autoPlay;

    if (session.decision === "DirectPlay" && session.direct_url) {
      video.src = session.direct_url;
      this.attachDirectSubtitles();
      // The file stopped coming: the server refuses it past a lowered picture
      // limit, or the connection broke. A new session plays within the limit,
      // and plays on if the viewer was watching: the browser has already
      // paused the failed video, so ask whether the viewer did.
      video.addEventListener(
        "error",
        () => {
          if (this.session !== session) return;
          this.clearStartTimer();
          if (this.mayRecover()) {
            void this.open(this.position(), this.pausedAt === null);
          } else {
            this.setSeekInFlight(false);
            this.events.onPhase({ kind: "failed", message: "Playback stopped while loading the video." });
          }
        },
        { signal: this.sourceEvents.signal },
      );
      video.addEventListener(
        "loadedmetadata",
        () => {
          const targetPos = this.options.getLiveStartSecs ? this.options.getLiveStartSecs() : position;
          if (targetPos > 0) this.setVideoTimeInternally(targetPos);
          this.awaitingFirstBuffer = false;
          if (!shouldAutoPlayNow()) this.clearStartTimer();
          this.applySubtitleChoice();
          this.setSeekInFlight(false);
          this.options.onFirstBufferReady?.();
          if (!shouldAutoPlayNow()) this.events.onPhase({ kind: "playing" });
        },
        { once: true, signal: this.sourceEvents.signal },
      );
      this.armStartTimer(session, shouldAutoPlayNow);
      if (shouldAutoPlayNow()) this.play();
      return;
    }

    let url = session.master_playlist_url ?? session.playlist_url;
    if (!url) {
      this.setSeekInFlight(false);
      this.events.onPhase({ kind: "failed", message: "The server sent no stream to play." });
      return;
    }
    // After an audio or subtitle timing change the playlist changed under the same address.
    if (reload) url += `${url.includes("?") ? "&" : "?"}v=${Date.now()}`;

    if (Hls.isSupported()) {
      // Keep 30 s behind in browser MSE so short rewinds stay instant without restarting FFmpeg,
      // while capping forward buffer so the server's bounded RAM window stays ahead of playback.
      const hls = new Hls({ startPosition: position, maxBufferLength: 16, maxMaxBufferLength: 24, backBufferLength: 30 });
      this.hls = hls;
      hls.on(Events.MANIFEST_PARSED, () => {
        this.applySubtitleChoice();
        if (shouldAutoPlayNow()) this.play();
        else this.events.onPhase({ kind: "playing" });
      });
      hls.on(Events.SUBTITLE_TRACKS_UPDATED, () => {
        this.applySubtitleChoice();
        this.applyCueShift();
      });
      hls.on(Events.INIT_PTS_FOUND, (_event, data) => {
        if (data.id !== PlaylistLevelType.MAIN) return;
        this.hlsVideoCc = data.frag.cc;
        this.hlsCueLead = data.timestampOffsets.map((offset) => (offset ? offset.baseTime / offset.timescale : undefined));
        this.applyCueShift();
      });
      hls.on(Events.FRAG_CHANGED, (_event, data) => {
        if (this.hlsVideoCc === data.frag.cc) return;
        this.hlsVideoCc = data.frag.cc;
        if (this.activeSubtitleFile()) this.applyCueShift();
      });
      hls.on(Events.SUBTITLE_FRAG_PROCESSED, (_event, data) => {
        this.hlsCueCc = data.frag.cc;
        if (!this.boundCueTrack && this.subtitleChoice !== null) this.applySubtitleChoice();
        this.applyCueShift();
      });
      hls.on(Events.FRAG_LOADED, (_event, data) => this.onFragLoaded(data));
      hls.on(Events.FRAG_BUFFERED, (_event, data) => {
        if (data.frag.type === PlaylistLevelType.MAIN) {
          this.hlsVideoCc = data.frag.cc;
          const firstBuffer = this.awaitingFirstBuffer;
          if (firstBuffer) {
            if (!shouldAutoPlayNow()) this.clearStartTimer();
            // Re-evaluate live Watch Room position AFTER FFmpeg startup + first segment download,
            // and apply `-lead` so DirectStreamRemux and Transcode viewers land on the exact frame.
            const targetMoviePos = this.options.getLiveStartSecs
              ? this.options.getLiveStartSecs()
              : this.attachedAtPos;
            this.awaitingFirstBuffer = false;
            const targetVideoPos = this.toVideoTime(targetMoviePos);
            if (Math.abs(this.video.currentTime - targetVideoPos) > 0.05) {
              this.setVideoTimeInternally(targetVideoPos);
            }
          }
          this.setSeekInFlight(false);
          this.options.onBufferUpdate?.();
          if (firstBuffer || data.frag.sn === 0) {
            this.nudgeOverStartGap(typeof data.frag.sn === "number" ? data.frag.sn : 0);
          }
          if (firstBuffer) {
            this.options.onFirstBufferReady?.();
          }
        }
      });
      hls.on(Events.ERROR, (_event, data) => this.onHlsError(data));
      hls.loadSource(url);
      hls.attachMedia(video);
      this.armStartTimer(session, shouldAutoPlayNow);
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      // Safari and iPhone play HLS themselves, with their own full-screen controls.
      const active = this.activeSubtitle();
      if (active && this.guestOffsets.has(active.track_id)) {
        url += `${url.includes("?") ? "&" : "?"}subtitle_track=${active.track_id}&offset_ms=${this.subOffsetMs}`;
        this.loadedOffsets.set(active.track_id, this.subOffsetMs);
      }
      video.src = url;
      video.addEventListener(
        "error",
        () => {
          if (this.session !== session) return;
          this.clearStartTimer();
          if (this.mayRecover()) {
            void this.open(this.position(), shouldAutoPlayNow());
          } else {
            this.setSeekInFlight(false);
            this.events.onPhase({ kind: "failed", message: "Playback stopped while loading the stream." });
          }
        },
        { signal: this.sourceEvents.signal },
      );
      video.addEventListener(
        "loadedmetadata",
        () => {
          const targetPos = this.options.getLiveStartSecs ? this.options.getLiveStartSecs() : position;
          if (targetPos > 0) this.setVideoTimeInternally(targetPos);
          this.awaitingFirstBuffer = false;
          if (!shouldAutoPlayNow()) this.clearStartTimer();
          this.applySubtitleChoice();
          this.setSeekInFlight(false);
          this.options.onFirstBufferReady?.();
          if (!shouldAutoPlayNow()) this.events.onPhase({ kind: "playing" });
        },
        { once: true, signal: this.sourceEvents.signal },
      );
      this.armStartTimer(session, shouldAutoPlayNow);
      if (shouldAutoPlayNow()) this.play();
    } else {
      this.setSeekInFlight(false);
      this.events.onPhase({ kind: "failed", message: "This browser cannot play streaming video." });
    }
  }

  private play(): void {
    // A browser that blocks autoplay leaves the native play button to the viewer.
    this.video.play().catch((err: unknown) => {
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        this.clearStartTimer();
      }
      this.events.onPhase({ kind: "playing" });
    });
  }

  private clearStartTimer(): void {
    window.clearTimeout(this.startTimer);
    this.startTimer = undefined;
  }

  /**
   * If a newly attached stream never actually starts playing (e.g. a dropped quality-switch
   * request on Safari, or a buffered fragment that stalls before `playing` fires), reopen a
   * fresh session automatically instead of spinning forever until the viewer refreshes.
   */
  private armStartTimer(session: SessionResponse, shouldAutoPlayNow: () => boolean): void {
    this.clearStartTimer();
    const generation = this.generation;
    this.startTimer = window.setTimeout(() => {
      this.startTimer = undefined;
      if (generation !== this.generation || this.session !== session) return;
      if (!shouldAutoPlayNow() || this.pausedAt !== null) return;
      if (!this.video.paused && this.video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) return;
      if (this.mayRecover()) {
        void this.open(this.attachedAtPos, shouldAutoPlayNow());
      } else {
        this.setSeekInFlight(false);
        this.events.onPhase({ kind: "failed", message: "Playback timed out while loading. Try again." });
      }
    }, START_TIMEOUT_MS);
  }

  private destroyHls(): void {
    this.hls?.destroy();
    this.hls = null;
  }

  private usesNativeHls(): boolean {
    return !this.hls && this.session !== null && this.session.decision !== "DirectPlay";
  }

  private onHlsError(data: ErrorData): void {
    if (!data.fatal) {
      if (data.details === ErrorDetails.BUFFER_STALLED_ERROR && !this.nudgeOverBufferedHole()) {
        this.watchForStall();
      }
      return;
    }
    if (data.type === ErrorTypes.MEDIA_ERROR && isRemux(this.session) && !this.h264Only) {
      // HEVC copied as is, but this browser cannot decode it: ask for H.264.
      this.h264Only = true;
      void this.open(this.position());
      return;
    }
    if (this.mayRecover()) {
      if (data.type === ErrorTypes.MEDIA_ERROR) this.hls?.recoverMediaError();
      // A network error mostly means the server dropped the session while paused.
      else void this.open(this.position());
      return;
    }
    this.clearStartTimer();
    this.setSeekInFlight(false);
    this.events.onPhase({ kind: "failed", message: `Playback stopped (${data.details}).` });
  }

  private setVideoTimeInternally(time: number): void {
    // Browsers queue "seeking" asynchronously, sometimes more than once
    // (hls.js start position followed by our room-clock correction). Keep
    // the actual video timestamp until "seeked", not just during assignment.
    this.video.currentTime = time;
    this.internalSeekTarget = this.video.currentTime;
  }

  private rawBufferedRanges(): TimeRange[] {
    const { buffered } = this.video;
    const ranges: TimeRange[] = [];
    for (let i = 0; i < buffered.length; i += 1) {
      const start = buffered.start(i);
      const end = buffered.end(i);
      if (end > start) ranges.push([start, end]);
    }
    return ranges;
  }

  private isBuffered(time: number): boolean {
    const duration = Number.isFinite(this.video.duration) && this.video.duration > 0 ? this.video.duration : undefined;
    return isRemuxTimeBuffered(this.rawBufferedRanges(), time, duration);
  }

  /**
   * Remuxed streams split on source keyframes (often 5-10 s apart), so hls.js's
   * nominal 4 s VOD segment numbers drift from real movie time as playback advances.
   * Seeking outside the browser buffer therefore restarts FFmpeg at the exact target
   * time and re-attaches hls.js cleanly so video and subtitles never desync.
   */
  private async performRemuxSeek(target: number): Promise<void> {
    this.remuxSeekTimer = undefined;
    const current = this.session;
    if (!current || !isRemux(current)) {
      this.setSeekInFlight(false);
      return;
    }
    const generation = this.generation;
    const seekSeq = ++this.remuxSeekSeq;
    this.pendingRemux = seekSeq;
    const shouldPlay = this.remuxSeekWasPlaying;
    this.setSeekInFlight(true);
    try {
      await api.seekSession(current.session_id, target, true);
      if (generation !== this.generation || seekSeq !== this.remuxSeekSeq || this.session !== current) return;
      this.attach(current, target, true, shouldPlay);
    } catch (error) {
      if (generation !== this.generation || seekSeq !== this.remuxSeekSeq || this.session !== current) return;
      if (error instanceof ApiError && error.status === 404) {
        void this.open(target);
      } else {
        this.attach(current, target, true, shouldPlay);
      }
    }
  }

  /**
   * When a session starts mid-file, hls.js can keep a positive SourceBuffer timestampOffset
   * (for a keyframe before its playlist slot). Seeking back to 0 then buffers segment 0
   * after t=0, leaving [0..firstStart] permanently unbuffered beyond hls.js's 0.5s hole limit.
   */
  private nudgeOverStartGap(fragSn: number): void {
    const target = startGapNudgeTarget(this.rawBufferedRanges(), this.video.currentTime, fragSn);
    if (target !== null) {
      this.setVideoTimeInternally(target);
    }
  }

  /** Jumps the playhead onto the next already-buffered range when stalled inside a seek gap. */
  private nudgeOverBufferedHole(): boolean {
    const { buffered, currentTime } = this.video;
    if (buffered.length === 0) return false;
    for (let i = 0; i < buffered.length; i += 1) {
      if (currentTime >= buffered.start(i) - 0.05 && currentTime < buffered.end(i) - 0.05) {
        return false;
      }
    }
    for (let i = 0; i < buffered.length; i += 1) {
      const start = buffered.start(i);
      if (start > currentTime + 0.05 && start - currentTime < 12) {
        this.setVideoTimeInternally(start + 0.01);
        return true;
      }
    }
    return false;
  }

  private mayRecover(): boolean {
    const now = Date.now();
    this.recoveries = this.recoveries.filter((at) => now - at < RECOVERY_WINDOW_MS);
    if (this.recoveries.length >= MAX_RECOVERIES) return false;
    this.recoveries.push(now);
    return true;
  }

  // ---------------------------------------------------------------- quality

  private onFragLoaded(data: FragLoadedData): void {
    window.clearTimeout(this.stallTimer);
    const bytes = data.frag.stats.loaded;
    if (bytes > 0) this.streamBps = (bytes * 8) / Math.max(0.5, data.frag.duration);
  }

  private watchForStall(): void {
    window.clearTimeout(this.stallTimer);
    if (this.video.paused || this.video.seeking) return;
    this.stallTimer = window.setTimeout(() => {
      if (!this.video.paused && !this.video.seeking && this.video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
        void this.stepDown();
      }
    }, STALL_MS);
  }

  /**
   * Playback stalled: measure the connection again and tell the server, which
   * may switch to a lower quality. Quality only goes down this way; a new
   * start measures again and can pick a higher one.
   */
  private async stepDown(): Promise<void> {
    const current = this.session;
    const now = Date.now();
    if (this.quality !== "auto") return;
    if (!current || current.decision === "DirectPlay" || this.adapting) return;
    // A watch room's shared stream keeps one quality for everyone.
    if (current.shared) return;
    if (now - this.startedAt < STALL_GRACE_MS || now - this.adaptedAt < ADAPT_COOLDOWN_MS) return;
    // A lower quality is a new stream, which the iPhone's own player cannot
    // follow. It buffers instead, and the stall is looked at again once it closes.
    if (this.nativeFullscreen) {
      this.stalledInNative = true;
      return;
    }
    this.adapting = true;
    const generation = this.generation;
    try {
      const stalledAt = this.video.currentTime;
      const probe = await measureBandwidth({ fresh: true, bytes: STALL_PROBE_BYTES });
      // Playback can recover or the user can seek while the speed test runs.
      if (generation !== this.generation || this.session !== current || this.quality !== "auto") return;
      if (this.video.paused || this.video.seeking || this.nativeFullscreen) return;
      if (this.video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA || this.video.currentTime !== stalledAt) return;
      if (Date.now() - this.startedAt < STALL_GRACE_MS) return;
      const bps = this.streamBps > 0 ? Math.min(probe, this.streamBps * STALL_HEADROOM) : probe;
      const position = this.position();
      const updated = await api.adaptSession(current.session_id, {
        bytes_transferred: Math.max(1000, Math.round(bps / 8)),
        duration_ms: 1000,
        current_position_secs: position,
        immediate: true,
      });
      if (generation !== this.generation || this.session !== current) return;
      this.adaptedAt = Date.now();
      if (JSON.stringify(updated.decision) === JSON.stringify(current.decision)) return;
      this.session = { ...updated, direct_url: current.direct_url };
      this.events.onSession(this.session);
      // The old stream may have advanced while the server switched quality.
      const resumeAt = this.currentMovieTime();
      this.setSeekInFlight(true);
      this.attach(this.session, Number.isFinite(resumeAt) && resumeAt >= 0 ? resumeAt : position, true);
    } catch {
      // The stall goes on and a later one tries again; a dropped session recovers through the error path.
    } finally {
      this.adapting = false;
    }
  }

  // -------------------------------------------------------------- subtitles

  private activeSubtitle(): SubtitleTrackResponse | null {
    if (this.subtitleChoice === null) return null;
    return this.subtitles.find((track) => track.track_id === this.subtitleChoice) ?? null;
  }

  private clearDirectSubtitles(): void {
    for (const el of Array.from(this.video.querySelectorAll("track[data-aureole-sub]"))) {
      el.remove();
    }
  }

  private attachDirectSubtitles(): void {
    this.clearDirectSubtitles();
    for (const track of this.subtitles) this.appendSubtitleFile(track);
  }

  private appendSubtitleFile(track: SubtitleTrackResponse): void {
    if (!track.vtt_url) return;
    const el = document.createElement("track");
    el.dataset.aureoleSub = String(track.track_id);
    el.kind = "subtitles";
    el.label = track.label;
    if (track.language) el.srclang = track.language;
    el.src = track.vtt_url;
    el.addEventListener("load", () => this.applyCueShift());
    this.loadedOffsets.set(track.track_id, track.offset_ms);
    this.video.appendChild(el);
  }

  private activeSubtitleFile(): TextTrack | null {
    if (this.subtitleChoice === null) return null;
    return this.video.querySelector<HTMLTrackElement>(`track[data-aureole-sub="${this.subtitleChoice}"]`)?.track ?? null;
  }

  private usesNativeSubtitlePlaylist(): boolean {
    return this.usesNativeHls() && !this.activeSubtitleFile();
  }

  private unbindCueTrack(): void {
    if (this.boundCueTrack) {
      this.boundCueTrack.removeEventListener("cuechange", this.onCueChange);
      this.boundCueTrack = null;
    }
    this.emitActiveCues([]);
  }

  private bindCueTrack(track: TextTrack | null): void {
    if (this.boundCueTrack === track) {
      this.readActiveCues();
      return;
    }
    if (this.boundCueTrack) {
      this.boundCueTrack.removeEventListener("cuechange", this.onCueChange);
    }
    this.boundCueTrack = track;
    if (track) {
      track.addEventListener("cuechange", this.onCueChange);
      this.readActiveCues();
    } else {
      this.emitActiveCues([]);
    }
  }

  private readonly onCueChange = () => {
    this.readActiveCues();
  };

  private readActiveCues(): void {
    if (!this.boundCueTrack) {
      this.emitActiveCues([]);
      return;
    }
    const active = this.boundCueTrack.activeCues;
    if (!active || active.length === 0) {
      this.emitActiveCues([]);
      return;
    }
    const lines: string[] = [];
    const seen = new Set<string>();
    for (const cue of Array.from(active)) {
      const text = cueText(cue);
      if (text && !seen.has(text)) {
        seen.add(text);
        lines.push(text);
      }
    }
    this.emitActiveCues(lines);
  }

  private emitActiveCues(cues: string[]): void {
    const key = cues.join("\u0000");
    if (key === this.lastCueKey) return;
    this.lastCueKey = key;
    this.events.onActiveCues?.(cues);
  }

  private applySubtitleChoice(): void {
    const wanted = this.activeSubtitle();
    // Our overlay is not seen over the iPhone's own player, so the browser draws the cues there.
    const useCustomOverlay = !this.nativeFullscreen;
    const file = this.activeSubtitleFile();
    if (this.hls) {
      const index =
        wanted && !file
          ? this.hls.subtitleTracks.findIndex(
              (track) => track.name === wanted.label || track.url.includes(`sub_${wanted.track_id}.m3u8`),
            )
          : -1;
      this.hls.subtitleTrack = index;
      this.hls.subtitleDisplay = !useCustomOverlay && index >= 0;
    }
    let matched: TextTrack | null = null;
    for (const track of Array.from(this.video.textTracks)) {
      if (track.kind !== "subtitles" && track.kind !== "captions") continue;
      const selected = file ? track === file : wanted && track.label === wanted.label;
      track.mode = selected ? (useCustomOverlay ? "hidden" : "showing") : "disabled";
      if (selected) matched = track;
    }
    this.bindCueTrack(useCustomOverlay ? matched : null);
    this.subtitlesApplied = this.video.textTracks.length > 0 && (!wanted || matched !== null);
    if (!this.subtitlesApplied) return;
    this.applyCueShift();
  }

  /** Moves the cues currently held by the player by (chosen - loaded) offset. */
  private applyCueShift(): void {
    const track = this.activeSubtitle();
    if (!track) return;
    const file = this.activeSubtitleFile();
    if (!file && this.usesNativeHls()) return;
    const loaded = this.loadedOffsets.get(track.track_id) ?? track.offset_ms;
    const deltaSecs = (this.subOffsetMs - loaded) / 1000;
    const lead = this.hls ? this.hlsCueLead[file ? this.hlsVideoCc : this.hlsCueCc] : 0;
    if (lead === undefined) return;
    const effectiveDelta = deltaSecs - lead;
    for (const textTrack of Array.from(this.video.textTracks)) {
      if ((textTrack.mode !== "showing" && textTrack.mode !== "hidden") || !textTrack.cues) continue;
      const cues = Array.from(textTrack.cues);
      // Track base movie timings by text so re-fetched chunks parsed under a new initPTS
      // do not leave duplicate copies of the same cue on the track.
      const seen = new Map<string, Array<{ start: number; end: number }>>();
      const hasDuplicate = (text: string, start: number, end: number) =>
        seen.get(text)?.some((item) => Math.abs(item.start - start) < 0.02 && Math.abs(item.end - end) < 0.02) ?? false;
      const recordSeen = (text: string, start: number, end: number) => {
        const list = seen.get(text);
        if (list) list.push({ start, end });
        else seen.set(text, [{ start, end }]);
      };
      const pending: TextTrackCue[] = [];
      for (const cue of cues) {
        const base = this.cueBase.get(cue);
        if (!base) {
          pending.push(cue);
          continue;
        }
        const text = cueText(cue);
        if (text) recordSeen(text, base.start, base.end);
        if (base.delta === effectiveDelta) continue;
        const start = Math.max(0, base.start + effectiveDelta);
        cue.startTime = start;
        cue.endTime = Math.max(start, base.end + effectiveDelta);
        base.delta = effectiveDelta;
      }
      for (const cue of pending) {
        // Only playlist cues already include hls.js's timestamp correction.
        // A standalone VTT uses the original movie timeline.
        const appliedLead = file ? 0 : lead;
        const base = { start: cue.startTime + appliedLead, end: cue.endTime + appliedLead, delta: -appliedLead };
        const text = cueText(cue);
        if (text && hasDuplicate(text, base.start, base.end)) {
          try {
            textTrack.removeCue(cue);
          } catch {
            // Ignore if the cue was already removed by the browser.
          }
          continue;
        }
        if (text) recordSeen(text, base.start, base.end);
        this.cueBase.set(cue, base);
        if (base.delta === effectiveDelta) continue;
        const start = Math.max(0, base.start + effectiveDelta);
        cue.startTime = start;
        cue.endTime = Math.max(start, base.end + effectiveDelta);
        base.delta = effectiveDelta;
      }
    }
    this.readActiveCues();
  }

  /** Whether a subtitle offset applies on this device only, never saved for everyone. */
  private timingStaysLocal(): boolean {
    return Boolean(this.options.readOnly || this.options.localSubtitleTiming);
  }

  private flushSubtitleSave(keepalive: boolean): void {
    if (this.subSaveTimer === undefined) return;
    window.clearTimeout(this.subSaveTimer);
    this.subSaveTimer = undefined;
    if (!this.timingStaysLocal() && this.subtitleChoice !== null) {
      void this.saveSubtitleOffset(this.subtitleChoice, this.subOffsetMs, keepalive);
    }
  }

  private async saveSubtitleOffset(trackId: number, offsetMs: number, keepalive: boolean): Promise<void> {
    const track = this.subtitles.find((candidate) => candidate.track_id === trackId);
    if (!track || offsetMs === track.offset_ms) {
      this.emitSubtitles();
      return;
    }
    this.subSaving = true;
    this.emitSubtitles();
    try {
      const saved = await api.saveSubtitleSync(this.options.movieId, trackId, offsetMs, keepalive);
      track.offset_ms = saved.offset_ms;
      this.subSaving = false;
      this.showSubtitleNotice(`Subtitle timing ${formatSubtitleOffset(saved.offset_ms)} saved for everyone`);
      if (!keepalive && this.subtitleChoice === trackId && this.subOffsetMs === saved.offset_ms && this.usesNativeSubtitlePlaylist()) {
        this.reloadSubtitlePlaylist();
      }
    } catch (error) {
      this.subSaving = false;
      this.showSubtitleNotice(describe(error, "Could not save subtitle timing."));
    }
  }

  private showSubtitleNotice(message: string): void {
    this.subNotice = message;
    this.emitSubtitles();
    window.clearTimeout(this.subNoticeTimer);
    this.subNoticeTimer = window.setTimeout(() => {
      this.subNotice = null;
      this.emitSubtitles();
    }, SUB_NOTICE_MS);
  }

  private emitSubtitles(): void {
    const active = this.activeSubtitle();
    this.events.onSubtitles?.({
      tracks: this.subtitles,
      activeTrackId: active?.track_id ?? null,
      offsetMs: active ? this.subOffsetMs : 0,
      dirty: Boolean(!this.timingStaysLocal() && active && this.subOffsetMs !== active.offset_ms),
      localOnly: this.timingStaysLocal(),
      saving: this.subSaving,
      notice: this.subNotice,
    });
  }

  private readonly onAddTextTrack = () => {
    if (this.subtitleChoice !== null && !this.boundCueTrack) {
      this.applySubtitleChoice();
    }
  };

  /** The viewer picked subtitles in native fullscreen controls (Safari iOS): remember it. */
  private readonly onTextTracksChange = () => {
    if (this.awaitingFirstBuffer || !this.subtitlesApplied || !this.nativeFullscreen) return;
    const showing = [...this.video.textTracks].find(
      (track) => track.mode === "showing" && (track.kind === "subtitles" || track.kind === "captions"),
    );
    const match = showing && this.subtitles.find((track) => track.label === showing.label);
    const choice = match?.track_id ?? null;
    if (choice !== this.subtitleChoice) {
      this.selectSubtitleTrack(choice);
    }
  };

  private readonly onFullscreenChange = () => {
    if (document.fullscreenElement === this.video) this.onNativeFullscreenBegin();
    else if (this.nativeFullscreen) this.onNativeFullscreenEnd();
  };

  private readonly onNativeFullscreenBegin = () => {
    this.nativeFullscreen = true;
    this.applySubtitleChoice();
  };

  private readonly onNativeFullscreenEnd = () => {
    this.nativeFullscreen = false;
    this.applySubtitleChoice();
    if (this.stalledInNative) {
      this.stalledInNative = false;
      this.watchForStall();
    }
  };

  /**
   * After a long pause, check whether the server dropped, failed or parked the session.
   * A dropped/failed session starts fresh; a parked remux session is cleanly restarted at
   * the exact playhead time so variable-GOP segment drift never jumps video or subtitles.
   */
  private async reopenIfGone(session: SessionResponse): Promise<void> {
    const generation = this.generation;
    const hls = this.hls;
    const holdRemux = Boolean(hls && isRemux(session));
    // Pause hls.js segment fetches during the check so it cannot wake a parked remux
    // session with a drifted segment index before we inspect its status.
    if (holdRemux) hls?.stopLoad();
    try {
      const live = await api.getSession(session.session_id);
      if (generation !== this.generation || this.session !== session) return;
      if (typeof live.status === "object" && live.status !== null && "Failed" in live.status) {
        void this.open(this.position(), !this.video.paused);
        return;
      }
      if (holdRemux && live.status === "Parked") {
        const pos = this.position();
        await api.seekSession(session.session_id, pos, true);
        if (generation !== this.generation || this.session !== session) return;
        this.attach(session, pos, true, !this.video.paused);
        return;
      }
      if (holdRemux && this.hls === hls) hls?.startLoad();
    } catch (error) {
      if (generation !== this.generation || this.session !== session) return;
      const gone = error instanceof ApiError && error.status === 404;
      if (gone) {
        void this.open(this.position(), !this.video.paused);
      } else if (holdRemux && this.hls === hls) {
        hls?.startLoad();
      }
    }
  }

  // --------------------------------------------------------------- progress

  private report(): ProgressReport | null {
    const duration = this.video.duration;
    const position = this.currentMovieTime();
    if (!Number.isFinite(duration) || duration <= 0 || !(position > 0)) return null;
    return {
      position_secs: Math.min(position, duration),
      duration_secs: duration,
      audio_track: this.audioTrack,
      subtitle_track: this.subtitleChoice,
    };
  }

  private save(keepalive = false): void {
    if (this.options.readOnly) return;
    const report = this.report();
    if (!report) return;
    void api
      .saveProgress(this.options.movieId, report, keepalive)
      .then(() => {
        if (!keepalive) this.events.onProgressSaved?.(report.position_secs);
      })
      .catch(() => undefined);
  }

  // ----------------------------------------------------------- video events

  private readonly onPlaying = () => {
    this.clearStartTimer();
    window.clearTimeout(this.stallTimer);
    this.setSeekInFlight(false);
    this.events.onPhase({ kind: "playing" });
  };

  private readonly onWaiting = () => this.watchForStall();

  private readonly onCanPlay = () => {
    window.clearTimeout(this.stallTimer);
    if (this.remuxSeekTimer === undefined && !this.awaitingFirstBuffer) {
      this.setSeekInFlight(false);
    }
  };

  private readonly onPause = () => {
    // A file that failed pauses the video by itself; the viewer did not pause.
    if (!this.video.error) this.pausedAt = Date.now();
    this.save();
  };

  private readonly onPlay = () => {
    const pausedFor =
      this.pausedAt !== null
        ? Date.now() - this.pausedAt
        : this.startedAt > 0
          ? Date.now() - this.startedAt
          : 0;
    this.pausedAt = null;
    const session = this.session;
    if (!session || session.decision === "DirectPlay" || pausedFor < SESSION_CHECK_AFTER_MS) return;
    void this.reopenIfGone(session);
  };

  private readonly onSeeking = () => {
    // Any seek (including native iOS HLS and Transcode) needs time for FFmpeg/network;
    // never let watchForStall() fire a 512 KB bandwidth probe or stepDown() mid-seek.
    window.clearTimeout(this.stallTimer);
    this.startedAt = Date.now();
    if (!this.hls || !isRemux(this.session)) return;
    const target = this.video.currentTime;
    if (!Number.isFinite(target) || target < 0) return;
    // Do not restart FFmpeg for our own seek or for a clock correction
    // into the next fragment while it is still downloading.
    if (this.internalSeekTarget !== null && Math.abs(target - this.internalSeekTarget) < 0.05) return;
    this.internalSeekTarget = null;
    // Ignore hls.js's own initial seek to startPosition right after attach().
    if (this.awaitingFirstBuffer && Math.abs(target - this.attachedAtPos) < 1.5) return;
    if (this.pendingRemux === null && this.isBuffered(target)) {
      if (this.remuxSeekTimer !== undefined) {
        window.clearTimeout(this.remuxSeekTimer);
        this.remuxSeekTimer = undefined;
        this.remuxSeekSeq += 1;
        this.setSeekInFlight(false);
        this.hls.startLoad();
      }
      return;
    }
    const movieTarget = Math.max(0, target + this.timelineLead());
    this.prepareRemuxSeek(movieTarget);
    this.remuxSeekTimer = window.setTimeout(() => {
      void this.performRemuxSeek(movieTarget);
    }, REMUX_SEEK_DEBOUNCE_MS);
  };

  private readonly onSeeked = () => {
    this.internalSeekTarget = null;
    // The server restarts FFmpeg for a far seek; that wait is not a slow connection.
    this.startedAt = Date.now();
    window.clearTimeout(this.seekTimer);
    this.seekTimer = window.setTimeout(() => this.save(), SEEK_SAVE_DELAY_MS);
  };

  private readonly onEnded = () => this.save();

  private readonly onPageHide = () => {
    this.flushSubtitleSave(true);
    this.save(true);
    void this.stopSession(true);
  };

  /** Back from the browser's page cache: the old session was stopped on the way out. */
  private readonly onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted) void this.open(this.position());
  };
}

function cueText(cue: TextTrackCue): string {
  return "text" in cue && typeof (cue as VTTCue).text === "string" ? (cue as VTTCue).text.trim() : "";
}

function describe(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return `${fallback} ${error.message}`;
  return fallback;
}
