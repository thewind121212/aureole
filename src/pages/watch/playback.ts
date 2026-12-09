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
import { detectCapabilities, measureBandwidth } from "./capabilities";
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
}

export interface PlaybackEvents {
  onPhase: (phase: Phase) => void;
  onSession: (session: SessionResponse) => void;
  onSubtitles?: (state: SubtitleState) => void;
  onActiveCues?: (cues: string[]) => void;
  onProgressSaved?: (positionSecs: number) => void;
}

/** The server stops a session after 30 s without HLS requests; resuming later needs a new one. */
const IDLE_RESTART_MS = 25_000;
const SAVE_EVERY_MS = 10_000;
const SEEK_SAVE_DELAY_MS = 1_500;
/** Playback counts as stalled after waiting this long for data while playing. */
const STALL_MS = 3_000;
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
/**
 * Paused in the iPhone's own player, the stream is kept alive with a playlist
 * request this often, so playing on needs no new stream. That player cannot
 * follow a change of source; it stops until the viewer closes and reopens it.
 */
const NATIVE_KEEPALIVE_MS = 15_000;
/** A forgotten pause does not hold a stream on the server for ever. */
const NATIVE_KEEPALIVE_MAX_MS = 15 * 60_000;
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
  private h264Only = false;
  private quality: QualityPreset;
  private audioTrack: number | null;
  private subtitleChoice: number | null;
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
  private keepAliveTimer: number | undefined;
  private keptAliveAt = 0;
  private pausedAt: number | null = null;
  private recoveries: number[] = [];
  private saveTimer: number | undefined;
  private seekTimer: number | undefined;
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
    video.addEventListener("seeked", this.onSeeked);
    video.addEventListener("ended", this.onEnded);
    video.addEventListener("waiting", this.onWaiting);
    video.addEventListener("canplay", this.onCanPlay);
    video.textTracks.addEventListener("change", this.onTextTracksChange);
    video.textTracks.addEventListener("addtrack", this.onAddTextTrack);
    video.addEventListener("webkitbeginfullscreen", this.onNativeFullscreenBegin);
    video.addEventListener("webkitendfullscreen", this.onNativeFullscreenEnd);
    window.addEventListener("pagehide", this.onPageHide);
    window.addEventListener("pageshow", this.onPageShow);
    this.saveTimer = window.setInterval(() => {
      if (!video.paused) this.save();
    }, SAVE_EVERY_MS);

    api.listSubtitles(this.options.movieId).then(
      (tracks) => {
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
    video.removeEventListener("seeked", this.onSeeked);
    video.removeEventListener("ended", this.onEnded);
    video.removeEventListener("waiting", this.onWaiting);
    video.removeEventListener("canplay", this.onCanPlay);
    video.textTracks.removeEventListener("change", this.onTextTracksChange);
    video.textTracks.removeEventListener("addtrack", this.onAddTextTrack);
    video.removeEventListener("webkitbeginfullscreen", this.onNativeFullscreenBegin);
    video.removeEventListener("webkitendfullscreen", this.onNativeFullscreenEnd);
    window.removeEventListener("pagehide", this.onPageHide);
    window.removeEventListener("pageshow", this.onPageShow);
    window.clearInterval(this.saveTimer);
    window.clearTimeout(this.seekTimer);
    window.clearTimeout(this.stallTimer);
    window.clearTimeout(this.subSaveTimer);
    window.clearTimeout(this.subNoticeTimer);
    this.stopKeepAlive();
    video.removeAttribute("src");
    video.load();
  }

  /** After a busy server or a failure, try again from where the viewer was. */
  retry(): void {
    this.recoveries = [];
    void this.open(this.position());
  }

  /** Switch streaming quality (Auto / Original / explicit resolution) at the current time. */
  setQuality(preset: QualityPreset): void {
    if (preset === this.quality) return;
    this.quality = preset;
    this.recoveries = [];
    void this.open(this.position());
  }

  /** Reload subtitle tracks (e.g. after AI Vietnamese translation completes). */
  async reloadSubtitles(autoSelectVi = false): Promise<void> {
    try {
      const tracks = await api.listSubtitles(this.options.movieId);
      this.subtitles = tracks.filter((track) => track.is_text);
      for (const track of this.subtitles) {
        if (!this.loadedOffsets.has(track.track_id)) {
          this.loadedOffsets.set(track.track_id, track.offset_ms);
        }
      }
      if (autoSelectVi) {
        const vi = [...this.subtitles]
          .reverse()
          .find((t) => {
            const lang = t.language?.trim().toLowerCase() ?? "";
            return lang === "vi" || lang === "vie" || lang.startsWith("vi-");
          });
        if (vi) {
          this.subtitleChoice = vi.track_id;
          this.subOffsetMs = vi.offset_ms;
        }
      }
      if (this.session?.decision === "DirectPlay") {
        this.attachDirectSubtitles();
        this.applySubtitleChoice();
      } else if (this.session) {
        // Reload master playlist so newly created HLS subtitle tracks appear cleanly.
        this.attach(this.session, this.position(), true);
      }
      this.emitSubtitles();
    } catch {
      // Keep current tracks if the refresh failed.
    }
  }

  async switchAudio(trackId: number): Promise<void> {
    const current = this.session;
    if (!current || trackId === this.audioTrack) return;
    const position = this.position();
    try {
      const updated = await api.switchAudio(current.session_id, trackId, position);
      // Only the start answer carries direct_url, so keep it.
      this.session = { ...updated, direct_url: current.direct_url };
      this.audioTrack = updated.audio_track;
      this.events.onSession(this.session);
      this.attach(this.session, position, true);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        // The session was dropped while paused: a new one starts with this track.
        this.audioTrack = trackId;
        void this.open(position);
      } else {
        this.events.onPhase({ kind: "failed", message: describe(error, "The audio track could not be changed.") });
      }
    }
  }

  selectSubtitleTrack(trackId: number | null): void {
    const active = trackId === null ? null : (this.subtitles.find((t) => t.track_id === trackId) ?? null);
    rememberSubtitleChoice(this.options.movieId, this.options.showKey, active);
    void api
      .setPreferences({
        audio_language: this.options.accountAudioLanguage,
        subtitle_language: active?.language ?? null,
      })
      .catch(() => undefined);

    if (trackId === this.subtitleChoice) return;
    this.flushSubtitleSave(false);
    this.subtitleChoice = trackId;
    this.subOffsetMs = active?.offset_ms ?? 0;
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
    this.subSaveTimer = window.setTimeout(() => {
      void this.saveSubtitleOffset(trackId, clamped, false);
    }, SUB_SAVE_DELAY_MS);
  }

  // ---------------------------------------------------------------- session

  private position(): number {
    const time = this.video.currentTime;
    return Number.isFinite(time) && time > 0 ? time : this.options.startSecs;
  }

  private async open(position: number): Promise<void> {
    const generation = ++this.generation;
    this.events.onPhase({ kind: "starting" });
    await this.stopSession(false);
    const bps = await measureBandwidth();
    if (generation !== this.generation) return;

    const request: StartSessionRequest = {
      movie_id: this.options.movieId,
      measured_bps: bps,
      start_secs: position,
      audio_track: this.audioTrack,
      quality_tier: this.quality === "auto" ? null : this.quality,
      client_capabilities: detectCapabilities(this.video, this.h264Only),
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
    this.attach(session, position, false);
  }

  private async stopSession(keepalive: boolean): Promise<void> {
    const session = this.session;
    this.session = null;
    if (session) await api.stopSession(session.session_id, keepalive).catch(() => undefined);
  }

  // ----------------------------------------------------------------- source

  private attach(session: SessionResponse, position: number, reload: boolean): void {
    this.destroyHls();
    this.unbindCueTrack();
    this.clearDirectSubtitles();
    this.subtitlesApplied = false;
    this.streamBps = 0;
    this.startedAt = Date.now();
    this.hlsCueLead = [];
    this.hlsCueCc = 0;
    // Fresh playlists and DirectPlay tracks serve cues at the latest saved offset.
    for (const track of this.subtitles) this.loadedOffsets.set(track.track_id, track.offset_ms);
    const { video } = this;

    if (session.decision === "DirectPlay" && session.direct_url) {
      video.src = session.direct_url;
      this.attachDirectSubtitles();
      this.seekWhenReady(position);
      video.addEventListener("loadedmetadata", () => this.applySubtitleChoice(), { once: true });
      this.play();
      return;
    }

    let url = session.master_playlist_url ?? session.playlist_url;
    if (!url) {
      this.events.onPhase({ kind: "failed", message: "The server sent no stream to play." });
      return;
    }
    // After an audio or subtitle timing change the playlist changed under the same address.
    if (reload) url += `${url.includes("?") ? "&" : "?"}v=${Date.now()}`;

    if (Hls.isSupported()) {
      // The server keeps only a small window in RAM, so the player must not ask for minutes ahead.
      const hls = new Hls({ startPosition: position, maxBufferLength: 16, maxMaxBufferLength: 24, backBufferLength: 8 });
      this.hls = hls;
      hls.on(Events.MANIFEST_PARSED, () => {
        this.applySubtitleChoice();
        this.play();
      });
      hls.on(Events.SUBTITLE_TRACKS_UPDATED, () => {
        this.applySubtitleChoice();
        this.applyCueShift();
      });
      hls.on(Events.INIT_PTS_FOUND, (_event, data) => {
        if (data.id !== PlaylistLevelType.MAIN) return;
        this.hlsCueLead = data.timestampOffsets.map((offset) => (offset ? offset.baseTime / offset.timescale : undefined));
        this.applyCueShift();
      });
      hls.on(Events.SUBTITLE_FRAG_PROCESSED, (_event, data) => {
        this.hlsCueCc = data.frag.cc;
        if (!this.boundCueTrack && this.subtitleChoice !== null) this.applySubtitleChoice();
        this.applyCueShift();
      });
      hls.on(Events.FRAG_LOADED, (_event, data) => this.onFragLoaded(data));
      hls.on(Events.FRAG_BUFFERED, (_event, data) => {
        if (data.frag.type === PlaylistLevelType.MAIN && data.frag.sn === 0) {
          this.nudgeOverStartGap();
        }
      });
      hls.on(Events.ERROR, (_event, data) => this.onHlsError(data));
      hls.loadSource(url);
      hls.attachMedia(video);
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      // Safari and iPhone play HLS themselves, with their own full-screen controls.
      video.src = url;
      this.seekWhenReady(position);
      video.addEventListener("loadedmetadata", () => this.applySubtitleChoice(), { once: true });
      this.play();
    } else {
      this.events.onPhase({ kind: "failed", message: "This browser cannot play streaming video." });
    }
  }

  private seekWhenReady(position: number): void {
    if (position <= 0) return;
    this.video.addEventListener(
      "loadedmetadata",
      () => {
        this.video.currentTime = position;
      },
      { once: true },
    );
  }

  private play(): void {
    // A browser that blocks autoplay leaves the native play button to the viewer.
    this.video.play().catch(() => this.events.onPhase({ kind: "playing" }));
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
    this.events.onPhase({ kind: "failed", message: `Playback stopped (${data.details}).` });
  }

  /**
   * When a session starts mid-file, hls.js can keep a positive SourceBuffer timestampOffset
   * (for a keyframe before its playlist slot). Seeking back to 0 then buffers segment 0
   * after t=0, leaving [0..firstStart] permanently unbuffered beyond hls.js's 0.5s hole limit.
   */
  private nudgeOverStartGap(): void {
    const { buffered, currentTime } = this.video;
    if (buffered.length === 0) return;
    const firstStart = buffered.start(0);
    if (currentTime < firstStart - 0.05 && firstStart < 15) {
      this.video.currentTime = firstStart + 0.01;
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
        this.video.currentTime = start + 0.01;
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
    if (this.video.paused) return;
    this.stallTimer = window.setTimeout(() => {
      if (!this.video.paused && this.video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) void this.stepDown();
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
      const probe = await measureBandwidth({ fresh: true, bytes: STALL_PROBE_BYTES });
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
      this.attach(this.session, position, true);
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
    for (const track of this.subtitles) {
      if (!track.vtt_url) continue;
      const el = document.createElement("track");
      el.dataset.aureoleSub = String(track.track_id);
      el.kind = "subtitles";
      el.label = track.label;
      if (track.language) el.srclang = track.language;
      el.src = track.vtt_url;
      el.addEventListener("load", () => this.applyCueShift());
      this.video.appendChild(el);
      this.loadedOffsets.set(track.track_id, track.offset_ms);
    }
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
    if (this.usesNativeHls() || !this.boundCueTrack) {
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
    const useCustomOverlay = !this.usesNativeHls() && !this.nativeFullscreen;
    if (this.hls) {
      const tracks = this.hls.subtitleTracks;
      if (tracks.length === 0) {
        this.unbindCueTrack();
        return;
      }
      const index = wanted
        ? tracks.findIndex((track) => track.name === wanted.label || track.url.includes(`sub_${wanted.track_id}.m3u8`))
        : -1;
      this.hls.subtitleTrack = index;
      // Keep cues loaded in hidden mode so our custom animated SubtitleOverlay renders them.
      this.hls.subtitleDisplay = !useCustomOverlay && index >= 0;
      let matchedTextTrack: TextTrack | null = null;
      for (const textTrack of Array.from(this.video.textTracks)) {
        if (textTrack.kind !== "subtitles" && textTrack.kind !== "captions") continue;
        const isWanted = Boolean(wanted && textTrack.label === wanted.label);
        if (isWanted) {
          textTrack.mode = useCustomOverlay ? "hidden" : "showing";
          matchedTextTrack = textTrack;
        } else {
          textTrack.mode = "disabled";
        }
      }
      this.bindCueTrack(useCustomOverlay ? matchedTextTrack : null);
    } else {
      const tracks = [...this.video.textTracks];
      if (tracks.length === 0) {
        this.unbindCueTrack();
        return;
      }
      let matchedTextTrack: TextTrack | null = null;
      for (const track of tracks) {
        const isWanted = Boolean(wanted && track.label === wanted.label);
        if (isWanted) {
          track.mode = useCustomOverlay ? "hidden" : "showing";
          matchedTextTrack = track;
        } else {
          track.mode = "disabled";
        }
      }
      this.bindCueTrack(useCustomOverlay ? matchedTextTrack : null);
    }
    this.subtitlesApplied = true;
    this.applyCueShift();
  }

  /** Moves the cues currently held by the player by (chosen - loaded) offset. */
  private applyCueShift(): void {
    const track = this.activeSubtitle();
    if (!track || this.usesNativeHls()) return;
    const loaded = this.loadedOffsets.get(track.track_id) ?? track.offset_ms;
    const deltaSecs = (this.subOffsetMs - loaded) / 1000;
    const lead = this.hls ? this.hlsCueLead[this.hlsCueCc] : 0;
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
        // hls.js already shifted newly parsed cues by `-lead` (matching SourceBuffer.timestampOffset).
        const base = { start: cue.startTime + lead, end: cue.endTime + lead, delta: -lead };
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

  private flushSubtitleSave(keepalive: boolean): void {
    if (this.subSaveTimer === undefined) return;
    window.clearTimeout(this.subSaveTimer);
    this.subSaveTimer = undefined;
    if (this.subtitleChoice !== null) {
      void this.saveSubtitleOffset(this.subtitleChoice, this.subOffsetMs, keepalive);
    }
  }

  private async saveSubtitleOffset(trackId: number, offsetMs: number, keepalive: boolean): Promise<void> {
    this.subSaveTimer = undefined;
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
      const stillActive = this.subtitleChoice === trackId;
      if (stillActive && this.usesNativeHls() && this.session) {
        // Native HLS cannot shift cues in script; reload the master playlist at the same time.
        this.attach(this.session, this.position(), true);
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
      dirty: Boolean(active && this.subOffsetMs !== active.offset_ms),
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
    if (!this.subtitlesApplied || !(this.usesNativeHls() || this.nativeFullscreen)) return;
    const showing = [...this.video.textTracks].find(
      (track) => track.mode === "showing" && (track.kind === "subtitles" || track.kind === "captions"),
    );
    const match = showing && this.subtitles.find((track) => track.label === showing.label);
    const choice = match?.track_id ?? null;
    if (choice !== this.subtitleChoice) {
      this.selectSubtitleTrack(choice);
    }
  };

  private readonly onNativeFullscreenBegin = () => {
    this.nativeFullscreen = true;
    this.applySubtitleChoice();
    if (this.video.paused) this.startKeepAlive();
  };

  private readonly onNativeFullscreenEnd = () => {
    this.nativeFullscreen = false;
    this.applySubtitleChoice();
    // Our own player can restart the stream, so it no longer needs keeping alive.
    this.stopKeepAlive();
    if (this.stalledInNative) {
      this.stalledInNative = false;
      this.watchForStall();
    }
  };

  private startKeepAlive(): void {
    this.stopKeepAlive();
    const url = this.session?.playlist_url;
    if (!url || this.session?.decision === "DirectPlay") return;
    const startedAt = Date.now();
    const ping = () => {
      if (!this.video.paused || Date.now() - startedAt > NATIVE_KEEPALIVE_MAX_MS) {
        this.stopKeepAlive();
        return;
      }
      void fetch(url, { cache: "no-store" })
        .then((response) => {
          if (response.ok) this.keptAliveAt = Date.now();
        })
        .catch(() => undefined);
    };
    ping();
    this.keepAliveTimer = window.setInterval(ping, NATIVE_KEEPALIVE_MS);
  }

  private stopKeepAlive(): void {
    window.clearInterval(this.keepAliveTimer);
    this.keepAliveTimer = undefined;
  }

  // --------------------------------------------------------------- progress

  private report(): ProgressReport | null {
    const duration = this.video.duration;
    const position = this.video.currentTime;
    if (!Number.isFinite(duration) || duration <= 0 || !(position > 0)) return null;
    return {
      position_secs: Math.min(position, duration),
      duration_secs: duration,
      audio_track: this.audioTrack,
      subtitle_track: this.subtitleChoice,
    };
  }

  private save(keepalive = false): void {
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
    window.clearTimeout(this.stallTimer);
    this.events.onPhase({ kind: "playing" });
  };

  private readonly onWaiting = () => this.watchForStall();

  private readonly onCanPlay = () => window.clearTimeout(this.stallTimer);

  private readonly onPause = () => {
    this.pausedAt = Date.now();
    this.save();
    if (this.nativeFullscreen) this.startKeepAlive();
  };

  private readonly onPlay = () => {
    // A playlist request while paused kept the stream alive, so idle time counts from it.
    const idleSince = this.pausedAt === null ? null : Math.max(this.pausedAt, this.keptAliveAt);
    const pausedFor = idleSince === null ? 0 : Date.now() - idleSince;
    this.pausedAt = null;
    this.stopKeepAlive();
    const direct = this.session?.decision === "DirectPlay";
    // The idle session is gone by now; a fresh one avoids an error on the next segment.
    if (pausedFor > IDLE_RESTART_MS && !direct) void this.open(this.position());
  };

  private readonly onSeeked = () => {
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
