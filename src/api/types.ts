// Shapes sent by the Vanguard backend, mirroring crates/movie-api/src/dto.rs.
// Field names stay exactly as the server sends them.

export type MediaId = string;
export type UserId = number;
export type Role = "super_admin" | "user";

export interface MovieSummary {
  id: MediaId;
  /** The file name without extension, with dots and underscores as spaces. */
  title: string;
  filename: string;
  size_bytes: number;
  // The rest comes from HolyArrs and is left out when HolyArrs does not know the file.
  /** The title in GET /api/titles this file belongs to. */
  title_id?: number;
  season?: number;
  episode?: number;
  episode_title?: string;
  episode_overview?: string;
  /** YYYY-MM-DD */
  air_date?: string;
  runtime_mins?: number;
  /** The episode's still picture. */
  still_url?: string;
}

export type TitleKind = "movie" | "show";

export interface PersonSummary {
  id: string | null;
  name: string;
  role: string | null;
  character: string | null;
  profile_url: string | null;
}

export interface UpcomingEpisodeSummary {
  season: number;
  episode: number;
  name: string;
  overview: string | null;
  air_date: string;
  runtime_mins: number | null;
  still_url: string | null;
}

/** A library title shown behind the sign-in form; needs no account. */
export interface ShowcaseTitle {
  id: number;
  kind: TitleKind;
  name: string;
  year: number | null;
  overview: string | null;
  genres: string[];
  score: number | null;
  runtime_mins: number | null;
  backdrop_url: string;
  logo_url: string | null;
}

/** A HolyArrs movie or show that has files in the library. */
export interface TitleSummary {
  id: number;
  kind: TitleKind;
  name: string;
  year: number | null;
  overview: string | null;
  genres: string[];
  /** Members' average out of 10. */
  score: number | null;
  runtime_mins: number | null;
  poster_url: string | null;
  /** A wide picture for behind the title. */
  backdrop_url: string | null;
  /** The title's name drawn as a picture. */
  logo_url: string | null;
  tmdb_id: string | null;
  imdb_id: string | null;
  trailer_key: string | null;
  cast: PersonSummary[];
  upcoming_episodes?: UpcomingEpisodeSummary[];
}

export interface TrailerResponse {
  hls_url: string | null;
  youtube_key: string | null;
}

export interface PersonCreditResponse {
  name: string;
  year: number | null;
  roles: string[];
  characters: string[];
  poster_url: string | null;
  backdrop_url: string | null;
}

export interface PersonDetailResponse {
  id: string;
  name: string;
  department: string | null;
  biography: string | null;
  birthday: string | null;
  birthplace: string | null;
  profile_url: string | null;
  known_for: PersonCreditResponse[];
}

export interface UserResponse {
  id: UserId;
  name: string;
  role: Role;
  must_change_password: boolean;
  disabled: boolean;
  audio_language: string | null;
  subtitle_language: string | null;
  /** Unix seconds. */
  created_at: number;
}

export interface SignInResponse {
  user: UserResponse;
  /** Only for Bearer clients; the web app uses the cookie. */
  token?: string;
}

export interface ProgressReport {
  position_secs: number;
  duration_secs: number;
  audio_track: number | null;
  subtitle_track: number | null;
}

export type VideoCodec = "H264" | "Hevc" | "Vp9" | "Av1";
export type AudioCodec = "Aac" | "Opus" | "Ac3" | "Eac3" | "Dts" | "Mp3";

export interface ClientCapabilities {
  supported_video_codecs: VideoCodec[];
  supported_audio_codecs: AudioCodec[];
  supported_direct_containers: string[];
  max_resolution: { width: number; height: number };
}

export interface StartSessionRequest {
  movie_id: MediaId;
  measured_bps: number;
  start_secs: number;
  audio_track?: number | null;
  quality_tier?: string | null;
  client_capabilities: ClientCapabilities;
}

/** POST /api/sessions/{id}/adapt: a throughput sample; the server may pick another quality. */
export interface AdaptRequest {
  bytes_transferred: number;
  duration_ms: number;
  current_position_secs: number;
  /** Apply a lower quality now instead of waiting for more samples. */
  immediate: boolean;
}

export interface AudioTrackResponse {
  track_id: number;
  label: string;
  language: string | null;
  codec: unknown;
  channels: number;
  is_default: boolean;
}

/** `"DirectPlay"`, or an object with one key such as `{ "Transcode": {...} }`. */
export type PlaybackDecision = "DirectPlay" | { DirectStreamRemux: unknown } | { Transcode: { tier_name: string } };

export type ChapterKind = "intro" | "recap" | "credits" | "chapter";

export interface ChapterResponse {
  title: string;
  start_secs: number;
  end_secs: number;
  kind: ChapterKind;
}

export interface SessionResponse {
  session_id: string;
  decision: PlaybackDecision;
  source_height?: number;
  master_playlist_url: string | null;
  playlist_url: string | null;
  /** Only in the start response; DirectPlay plays this file as is. */
  direct_url: string | null;
  audio_track: number | null;
  audio_tracks: AudioTrackResponse[];
  chapters?: ChapterResponse[];
}

export interface SubtitleTrackResponse {
  track_id: number;
  label: string;
  language: string | null;
  title?: string | null;
  codec?: unknown;
  is_default: boolean;
  is_forced: boolean;
  is_text: boolean;
  vtt_url: string | null;
  /** Saved timing correction in ms; vtt_url and HLS subtitles already include it. */
  offset_ms: number;
}

export interface SubtitleSyncChangeResponse {
  old_offset_ms: number;
  new_offset_ms: number;
  changed_by: string | null;
  changed_at: number;
}

export interface SubtitleSyncResponse {
  track_id: number;
  offset_ms: number;
  history: SubtitleSyncChangeResponse[];
}

export interface MediaProbeAudioTrack {
  track_id: number;
  language: string | null;
  title: string | null;
  codec: unknown;
  channels: number | null;
  is_default: boolean;
}

export interface MediaProbeSubtitleTrack {
  track_id: number;
  language: string | null;
  title: string | null;
  codec: unknown;
  is_default: boolean;
  is_forced: boolean;
  is_text: boolean;
}

export interface MediaProbe {
  duration_secs: number;
  container: string;
  total_bitrate_bps: number;
  video_codec: unknown;
  audio_tracks: MediaProbeAudioTrack[];
  resolution: { width: number; height: number };
  fps: number;
  subtitles: MediaProbeSubtitleTrack[];
  chapters?: ChapterResponse[];
}

export interface TemporaryPasswordResponse {
  user: UserResponse;
  temporary_password: string;
}

export interface AdminSessionResponse extends SessionResponse {
  encoder: string;
  status: string | { Failed: string };
  usable_bandwidth_bps: number;
  buffered_bytes: number;
  owner_name: string | null;
}

export interface StatsResponse {
  active_sessions: number;
  /** Idle sessions that gave back FFmpeg and RAM and wait for their viewer. */
  parked_sessions: number;
  global_buffered_bytes: number;
  max_global_bytes: number;
  ram_utilization_pct: number;
  best_encoder: string;
}

/** Where a download is on its way into the library. */
export type DownloadPhase = "queued" | "downloading" | "stalled" | "paused" | "importing";

export interface DownloadEpisodeSummary {
  season: number;
  episode: number;
  name: string | null;
  overview: string | null;
  air_date: string | null;
  runtime_mins: number | null;
  still_url: string | null;
}

/** One download HolyArrs is working on, for a movie or episodes of one show. */
export interface DownloadSummary {
  title_id: number;
  kind: TitleKind;
  name: string;
  year: number | null;
  /** Whether the title already has files to watch. */
  in_library: boolean;
  phase: DownloadPhase;
  /** From 0 to 1. */
  progress: number;
  bytes_per_sec: number;
  eta_secs: number | null;
  size_bytes: number;
  poster_url: string | null;
  backdrop_url: string | null;
  /** Empty for a movie. */
  episodes: DownloadEpisodeSummary[];
}

export type ChapterScanPhase = "idle" | "scanning" | "paused";

export interface ChapterScanItem {
  show: string;
  season: number;
  episode: number;
  title: string;
  stage: string;
  /** From 0 to 1. */
  progress: number;
}

export interface ChapterScanSnapshot {
  phase: ChapterScanPhase;
  total_episodes: number;
  completed_episodes: number;
  active: ChapterScanItem | null;
  queue: ChapterScanItem[];
  detected_intros: number;
  detected_credits: number;
  paused_for_playback: boolean;
}

export type TranslateJobStatus = "queued" | "extracting" | "running" | "done" | "error";

export interface TranslateJobSnapshot {
  job_id: string;
  movie_id: MediaId;
  title: string;
  status: TranslateJobStatus;
  stage: string;
  progress_text: string;
  /** From 0 to 1. */
  progress: number;
  elapsed_secs: number;
  error: string | null;
}

export interface SubtitleTranslateSnapshot {
  configured: boolean;
  active: TranslateJobSnapshot | null;
  queue: TranslateJobSnapshot[];
  recent: TranslateJobSnapshot[];
}

export interface ActivityResponse {
  /** Changes whenever files or titles change; load the library again when it does. */
  revision: number;
  connected: boolean;
  checked_at: number | null;
  error: string | null;
  downloads: DownloadSummary[];
  chapter_scan?: ChapterScanSnapshot;
  subtitle_translate?: SubtitleTranslateSnapshot;
}

export interface CatalogStatusResponse {
  connected: boolean;
  titles: number;
  fetched_at: number | null;
  last_error: string | null;
}

export interface RescanResponse {
  discovered: number;
}

export interface ProgressResponse {
  movie_id: MediaId;
  position_secs: number;
  duration_secs: number;
  /** Where to start again: 5 s before the position, or 0 once finished. */
  resume_secs: number;
  audio_track: number | null;
  subtitle_track: number | null;
  finished: boolean;
  /** Unix seconds. */
  updated_at: number;
}

export type ErrorCode =
  | "not_signed_in"
  | "invalid_credentials"
  | "locked"
  | "account_disabled"
  | "password_change_required"
  | "two_factor_required"
  | "invalid_code"
  | "forbidden"
  | "super_admin_protected"
  | "user_not_found"
  | "name_taken"
  | "password_unchanged"
  | "invalid_input"
  | "conflict"
  | "internal"
  | "not_found"
  | "unknown_channel"
  | "stream_ended"
  | "tuners_busy"
  | "not_ready"
  | "tuner_failed"
  | "source_unavailable";

export interface ErrorBody {
  error: string;
  code?: ErrorCode;
}

/** One programme in the TV guide. Times are Unix seconds. */
export interface LiveProgramme {
  start: number;
  stop: number;
  title: string;
  description: string | null;
  category: string | null;
}

/** A channel from the channel list, with what is on now and next. */
export interface LiveChannel {
  /** The channel's number as text; used in URLs. */
  id: string;
  number: number;
  name: string;
  group: string;
  /** Where to load the logo from, when the channel has one. */
  logo: string | null;
  /** Whether the guide lists this channel at all. */
  has_guide: boolean;
  now: LiveProgramme | null;
  next: LiveProgramme | null;
}

export interface LiveChannelsResponse {
  /** False when the server has no channel list set up. */
  configured: boolean;
  /** The server's clock, in Unix seconds. */
  now: number;
  tuners: {
    /** Channels that can play at the same time. */
    max: number;
    /** Ids of channels playing now; any of them starts at once. */
    playing: string[];
  };
  guide: {
    loaded_at: number | null;
    programmes: number;
    error: string | null;
  };
  channels: LiveChannel[];
}

export interface LiveGuideResponse {
  now: number;
  from: number;
  to: number;
  /** Only channels with programmes in the window. */
  channels: { id: string; programmes: LiveProgramme[] }[];
}

export interface LiveWatchResponse {
  /** This viewer's pass; leaving with it frees the tuner sooner. */
  viewer: string;
  /** The live playlist; ready a few seconds after a cold start. */
  playlist: string;
  channel: LiveChannel;
}
