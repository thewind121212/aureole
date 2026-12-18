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
  original_language?: string | null;
  overview: string | null;
  genres: string[];
  score: number | null;
  runtime_mins: number | null;
  backdrop_url: string;
  logo_url: string | null;
}

/** A HolyArrs movie or show that has files in the library. */
export interface TitleSummary {
  holyarrs_url?: string;
  name_vi?: string;
  /** Source title for matching after choosing a localized display name. */
  source_name?: string;
  id: number;
  kind: TitleKind;
  name: string;
  year: number | null;
  original_language?: string | null;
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
  season_episodes?: Record<number, number[]>;
  online_seasons?: Record<number, string>;
  upcoming_episodes?: UpcomingEpisodeSummary[];
}

export interface TrailerItem {
  key: string;
  name: string;
  kind?: string;
  official?: boolean;
}

export interface TrailerResponse {
  hls_url: string | null;
  youtube_key: string | null;
  alternates?: TrailerItem[];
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

/** What the super admin can let an account use, besides watching the library. */
export type Permission =
  | "explore"
  | "live_tv"
  | "ai_search"
  | "download"
  | "holyarrs_request"
  | "subtitle_translate"
  | "subtitle_sync"
  | "create_rooms"
  | "room_guests"
  | "friends"
  | "see_watching"
  | "refresh_library"
  | "delete_media"
  | "manage_rooms";

/** The best picture an account may stream; "original" is the file as it is, 4K included. */
export type MaxQuality = "720p" | "1080p" | "original";

export interface Permissions {
  granted: Permission[];
  max_quality: MaxQuality;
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
  /** What the account may use: everything for the super admin. */
  permissions: Permissions;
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
  /** Watch room the viewer is in: a needed transcode is shared by the whole room. */
  room_id?: string | null;
}

/** POST /api/sessions/{id}/adapt: a throughput sample; the server may pick another quality. */
export interface AdaptRequest {
  bytes_transferred: number;
  duration_ms: number;
  current_position_secs: number;
  /** Apply a lower quality now instead of waiting for more samples. */
  immediate: boolean;
}

/** POST /api/sessions/{id}/seek: restart or reuse segments at a target movie timestamp. */
export interface SeekSessionResponse {
  cache_hit: boolean;
  segment_index: number | null;
  restarted_at_secs: number | null;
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
  status?: string | { Failed: string };
  source_height?: number;
  master_playlist_url: string | null;
  playlist_url: string | null;
  /** Only in the start response; DirectPlay plays this file as is. */
  direct_url: string | null;
  audio_track: number | null;
  audio_tracks: AudioTrackResponse[];
  chapters?: ChapterResponse[];
  /** One transcode shared by a watch room: quality and audio are the same for everyone. */
  shared?: boolean;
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
  tmdb_id?: string;
  title_id: number;
  kind: TitleKind;
  name: string;
  year: number | null;
  original_language?: string | null;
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
  explore_downloads?: ExploreDownloadSnapshot;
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
  | "missing_permission"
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
  | "source_unavailable"
  | "room_closed"
  | "room_not_found"
  | "invite_required"
  | "room_kicked"
  | "room_declined"
  | "rate_limited"
  | "pending_approval"
  | "not_implemented"
  | "voice_unavailable"
  | "voice_error";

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

export interface ExploreTag {
  slug: string;
  name: string;
}

export type ExploreKind = "all" | "movie" | "show" | "anime" | "animation";
export type ExploreSort = "streaming" | "recommended" | "rating" | "newest" | "popular" | "updated";

export interface ExploreTitle {
  slug: string;
  source: string;
  name: string;
  origin_name: string;
  kind: string;
  animation?: "anime" | "animation" | "";
  year: number;
  quality: string;
  lang: string;
  episode_current: string;
  duration: string;
  theatrical: boolean;
  tmdb_id: string;
  imdb_id: string;
  rating: number;
  vote_count: number;
  poster: string;
  backdrop: string;
  genres: ExploreTag[];
  countries: ExploreTag[];
  actors: string[];
  directors: string[];
  overview: string;
  modified_at: string;
  updated_at: number;
  season_count: number;
}

export interface ExploreSeasonSummary {
  slug: string;
  source: string;
  season_num: number;
  label: string;
  year: number;
  episode_current: string;
  quality: string;
}

export interface ExploreFacetItem {
  slug: string;
  name: string;
  count: number;
}

export interface ExploreSyncStatus {
  syncing: boolean;
  indexed: number;
  target: number;
  movies: number;
  shows: number;
  anime: number;
  animation: number;
  phase: string;
}

export interface ExploreFacetsResponse {
  genres: ExploreFacetItem[];
  countries: ExploreFacetItem[];
  min_year: number;
  max_year: number;
  sync: ExploreSyncStatus;
}

export interface ExploreCatalogParams {
  availability?: string;
  provider?: string;
  actor?: string;
  /** Single page of suggestions. Totals cover this preview only. */
  preview?: boolean;
  q?: string;
  kind?: ExploreKind;
  genres?: string[];
  genre_mode?: "all" | "any";
  countries?: string[];
  year_from?: number;
  year_to?: number;
  min_rating?: number;
  quality?: string;
  lang?: string;
  theatrical?: boolean;
  sort?: ExploreSort;
  apply_prefs?: boolean;
  page?: number;
  limit?: number;
}

export interface ExploreCatalogResponse {
  page: number;
  limit: number;
  total_items: number;
  total_pages: number;
  items: ExploreTitle[];
}

export interface ExploreRadioItem extends ExploreTitle {
  match_pct: number;
  reasons: string[];
}

export interface HolyArrsTitleStatus {
  in_library: boolean;
  tracked: boolean;
  holyarrs_id?: number;
  downloading: boolean;
  download_progress?: number;
}

export interface ExploreRadioResponse {
  cast?: PersonSummary[];
  person_ids?: Record<string, string>;
  seed: ExploreTitle;
  seasons: ExploreSeasonSummary[];
  moods: string[];
  local_path?: string;
  holyarrs_url?: string;
  holyarrs_status?: HolyArrsTitleStatus;
  radio: ExploreRadioItem[];
}

export interface ExploreEpisodeItem {
  index: number;
  number: number;
  label: string;
  slug: string;
  downloadable: boolean;
  name?: string;
  overview?: string;
  air_date?: string;
  runtime_mins?: number;
  still_url?: string;
  local_movie_id?: string;
}

export interface ExploreSeasonEpisodesResponse {
  slug: string;
  season_num: number;
  server_name: string;
  episodes: ExploreEpisodeItem[];
}

export interface ExploreForYouResponse {
  personalized: boolean;
  taste_summary: string[];
  items: ExploreRadioItem[];
}

export type ExploreEraPref = "any" | "modern" | "recent" | "classics";

export interface ExploreTastePrefs {
  min_rating: number;
  formats: ("movie" | "show" | "anime" | "animation")[];
  loved_genres: string[];
  hidden_genres: string[];
  loved_countries: string[];
  hidden_countries: string[];
  era: ExploreEraPref;
}

export interface ExploreBecauseShelf {
  seed_slug: string;
  seed_name: string;
  seed_poster?: string;
  items: ExploreRadioItem[];
}

export interface ExploreSuggestionsResponse {
  for_you: ExploreForYouResponse;
  because_you_watched: ExploreBecauseShelf[];
  trending: ExploreTitle[];
  hidden_gems: ExploreTitle[];
  acclaimed: ExploreTitle[];
}

/** GET /api/explore/stream/{slug}?ep=N: a movie or episode the browser plays straight from the source. */
export interface ExploreStreamResponse {
  slug: string;
  name: string;
  kind: string;
  poster: string;
  backdrop: string;
  server_name: string;
  /** Position in the episode list, as `ExploreEpisodeItem.index`. */
  episode_index: number;
  episode_label: string;
  episode_count: number;
  /** The source's HLS playlist. */
  url: string;
}

/** A title in Explore's "What's new", with when it became new (Unix seconds). */
export interface ExploreNewItem extends ExploreTitle {
  new_at: number;
}

/** GET /api/explore/whats-new: arrivals and shows with new episodes in the last `since_days` days. */
export interface ExploreWhatsNewResponse {
  since_days: number;
  new_titles: ExploreNewItem[];
  new_episodes: ExploreNewItem[];
}

export interface ExploreDiscoveryResponse {
  spotlight: ExploreTitle[];
  trending: ExploreTitle[];
  hidden_gems: ExploreTitle[];
  acclaimed: ExploreTitle[];
}

export interface ExploreBecauseResponse {
  shelf?: ExploreBecauseShelf | null;
}

export type ExploreDownloadStatus = "queued" | "downloading" | "done" | "failed" | "cancelled";

export interface ExploreDownloadJob {
  id: string;
  slug: string;
  episode_idx?: number;
  title: string;
  kind: string;
  year: number;
  status: ExploreDownloadStatus;
  progress: number;
  episode_label: string;
  episode_done: number;
  episode_total: number;
  bytes_written: number;
  destination?: string;
  error?: string;
}

export interface ExploreDownloadSnapshot {
  enabled: boolean;
  active: ExploreDownloadJob | null;
  queued: ExploreDownloadJob[];
  recent: ExploreDownloadJob[];
}

export type FilmFormat = "any" | "movie" | "tv";
export type FilmSearch =
  | { status: "pending"; id: string }
  | { status: "failed" | "busy" }
  | { status: "ready"; ranking_lens: string; items: Array<{
      title: ExploreTitle;
      rank: number;
      cand_id: string;
      match_score: number | null;
      imdb_rating: number | null;
      badge: string;
      why: string;
      difference: string;
    }> };

// --------------------------------------------------------- Friends & Rooms

export interface FriendSummary {
  user_id: UserId;
  username: string;
  since: number;
}

export interface FriendRequestView {
  user_id: UserId;
  username: string;
  direction: "incoming" | "outgoing";
  created_at: number;
}

export interface FriendsOverview {
  my_user_id: UserId;
  /** The code this person shares so others can add them, shown as `K7XQ-29FD`. */
  my_friend_code: string;
  friends: FriendSummary[];
  incoming: FriendRequestView[];
  outgoing: FriendRequestView[];
}

export type FriendRequestResultStatus = "pending" | "accepted" | "already_friends";

export interface FriendRequestResult {
  status: FriendRequestResultStatus;
  /** Who the request went to. */
  username?: string;
}

export type RoomVisibility = "public" | "invite";

export type RoomAccessState =
  | "admitted"
  | "pending"
  | "can_join"
  | "needs_invite"
  | "declined"
  | "kicked"
  | "closed";

export interface VoiceParticipantState {
  joined: boolean;
  muted: boolean;
  deafened: boolean;
  listen_only: boolean;
  host_muted: boolean;
}

export type RoomVoiceState = VoiceParticipantState;

export interface VoiceTokenResponse {
  url: string;
  token: string;
  can_publish: boolean;
  expires_in_secs: number;
}

export interface RoomParticipant {
  user_id: UserId;
  username: string;
  is_host: boolean;
  connected_at_ms: number;
  voice: RoomVoiceState;
}

export interface PendingJoinRequest {
  user_id: UserId;
  username: string;
  requested_at_ms: number;
}

export interface RoomChatMessage {
  id: number;
  user_id: UserId;
  username: string;
  text: string;
  sent_at_ms: number;
}

export interface RoomPlaybackState {
  media_id: MediaId;
  position_secs: number;
  preparing?: boolean;
  start_at_ms?: number;
  paused: boolean;
  playback_rate: number;
  updated_at_ms: number;
  seq: number;
  /** Length of the title once a player reported it; the room clock stops there. */
  duration_secs?: number | null;
}

export interface RoomListItem {
  id: string;
  name: string;
  host_user_id: UserId;
  host_name: string;
  visibility: RoomVisibility;
  require_approval: boolean;
  allow_guest_control: boolean;
  allow_guest_mic: boolean;
  media_id: MediaId;
  paused: boolean;
  viewer_count: number;
  /** The host has the room open right now. */
  host_online: boolean;
  access_state: RoomAccessState;
  created_at: number;
  updated_at: number;
}

export interface RoomView {
  id: string;
  name: string;
  host_user_id: UserId;
  host_name: string;
  visibility: RoomVisibility;
  require_approval: boolean;
  allow_guest_control: boolean;
  allow_guest_mic: boolean;
  media_id: MediaId;
  paused: boolean;
  position_secs: number;
  viewer_count: number;
  /** The host has the room open right now. */
  host_online: boolean;
  access_state: RoomAccessState;
  invite_code: string | null;
  created_at: number;
  updated_at: number;
}

export interface CreateRoomRequest {
  name: string;
  media_id: MediaId;
  visibility: RoomVisibility;
  require_approval?: boolean;
  allow_guest_control?: boolean;
  allow_guest_mic?: boolean;
  invite_user_ids?: UserId[];
  position_secs?: number;
}

export interface UpdateRoomRequest {
  name?: string;
  visibility?: RoomVisibility;
  require_approval?: boolean;
  allow_guest_control?: boolean;
  allow_guest_mic?: boolean;
}

export interface JoinRoomResponse {
  status: "approved" | "pending";
}

/** Who this browser is in one watch room, after joining from its link without an account. */
export interface RoomGuestIdentity {
  /** Negative: a link guest never shares an id with an account. */
  user_id: UserId;
  name: string;
  access_state: RoomAccessState;
}

/** GET /api/rooms/{id}/guest: what a room's link opens, for a visitor who is not signed in. */
export interface RoomGuestPreview {
  id: string;
  name: string;
  host_name: string;
  visibility: RoomVisibility;
  /** Invite-only and no valid code: the name and host stay hidden. */
  requires_invite: boolean;
  /** Whether the host may let visitors without an account in. */
  takes_guests: boolean;
  guest: RoomGuestIdentity | null;
}

/** POST /api/rooms/{id}/guest */
export interface RoomGuestJoinResponse {
  user_id: UserId;
  name: string;
  status: "approved" | "pending";
}

/** GET /api/rooms/{id}/media: the title the room plays, for a member without the library list. */
export interface RoomMediaResponse {
  movie: MovieSummary | null;
  title: TitleSummary | null;
  max_quality: MaxQuality;
}

export interface RoomSnapshot {
  room: RoomView;
  playback: RoomPlaybackState;
  server_ms: number;
  members: RoomParticipant[];
  pending_requests: PendingJoinRequest[];
  messages: RoomChatMessage[];
  /** This socket's id in the room, to tell own echoes from another tab of the same user. */
  connection_id?: number | null;
  /** The host socket whose heartbeats drive the room clock. */
  leader_connection_id?: number | null;
  /** When the server process started; a change across reconnects means it restarted. */
  server_started_ms?: number;
  /** Present when this socket reconnected within the voice rejoin grace window. */
  self_voice_resume?: VoiceParticipantState | null;
}

/** Room invite not yet accepted, for the app-wide badge. */
export interface RoomInviteNotice {
  room_id: string;
  room_name: string;
  host_name: string;
  invited_at: number;
}

/** Someone knocking on a room the user hosts. */
export interface KnockNotice {
  room_id: string;
  room_name: string;
  user_id: UserId;
  username: string;
  requested_at: number;
}

export interface RoomNotifications {
  room_invites: RoomInviteNotice[];
  friend_requests: FriendRequestView[];
  knocks: KnockNotice[];
}

export const ROOM_REACTION_EMOJIS = ["🔥", "😂", "😱", "❤️", "👏", "😭"] as const;
export type RoomReactionEmoji = (typeof ROOM_REACTION_EMOJIS)[number];

export type RoomClientMessage =
  | { v: 1; type: "ping"; client_ms: number }
  | { v: 1; type: "playback.client"; active: boolean }
  | { v: 1; type: "playback.ready"; ready: boolean; seq: number; media_id: MediaId; rtt_ms: number; startup_ms: number }
  | { v: 1; type: "playback.play"; position_secs: number }
  | { v: 1; type: "playback.pause"; position_secs: number }
  | { v: 1; type: "playback.request_pause" }
  | { v: 1; type: "playback.seek"; position_secs: number }
  | {
      v: 1;
      type: "playback.heartbeat";
      position_secs: number;
      /** Title the host plays; a heartbeat for another title is dropped. */
      media_id?: MediaId;
      /** Newest playback seq the host had seen; older than the last change is dropped. */
      seq?: number;
      duration_secs?: number;
    }
  | { v: 1; type: "playback.ended"; seq: number; media_id: MediaId; position_secs: number }
  | { v: 1; type: "playback.media"; media_id: MediaId; position_secs: number }
  | { v: 1; type: "chat.send"; text: string }
  | { v: 1; type: "reaction.send"; emoji: string }
  | { v: 1; type: "voice.join"; muted: boolean; deafened: boolean; listen_only: boolean }
  | { v: 1; type: "voice.leave" }
  | { v: 1; type: "voice.state"; muted: boolean; deafened: boolean; listen_only: boolean }
  | { v: 1; type: "voice.host_mute"; target_user_id: UserId; muted: boolean }
  | { v: 1; type: "voice.signal"; to_user_id: UserId; kind: string; payload: unknown };

export type RoomServerEvent =
  | { v: 1; type: "room.waiting"; room_id: string; room_name: string; host_online?: boolean }
  | { v: 1; type: "room.snapshot"; snapshot: RoomSnapshot }
  | { v: 1; type: "room.admitted"; snapshot: RoomSnapshot }
  | { v: 1; type: "room.declined" }
  | { v: 1; type: "room.kicked" }
  | { v: 1; type: "room.closed" }
  | {
      v: 1;
      type: "playback.sync";
      playback: RoomPlaybackState;
      server_ms: number;
      actor_user_id: UserId;
      actor_name: string;
      reason: string;
      actor_connection_id?: number | null;
      leader_connection_id?: number | null;
    }
  | {
      v: 1;
      type: "presence.update";
      members: RoomParticipant[];
      leader_connection_id?: number | null;
    }
  | { v: 1; type: "request.added"; request: PendingJoinRequest }
  | { v: 1; type: "request.resolved"; user_id: UserId; accepted: boolean }
  | {
      v: 1;
      type: "settings.updated";
      name: string;
      visibility: RoomVisibility;
      require_approval: boolean;
      allow_guest_control: boolean;
      allow_guest_mic: boolean;
      host_user_id: UserId;
    }
  | { v: 1; type: "chat.message"; message: RoomChatMessage }
  | { v: 1; type: "playback.pause_requested"; username: string }
  | { v: 1; type: "reaction.burst"; user_id: UserId; username: string; emoji: string }
  | { v: 1; type: "voice.replaced" }
  | { v: 1; type: "voice.host_muted"; muted: boolean }
  | { v: 1; type: "voice.resume"; voice: VoiceParticipantState }
  | { v: 1; type: "voice.signal"; from_user_id: UserId; to_user_id: UserId; kind: string; payload: unknown }
  | { v: 1; type: "pong"; client_ms: number; server_ms: number }
  | { v: 1; type: "error"; code: string; message: string };
