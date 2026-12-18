import type {
  Permissions,
  ActivityResponse,
  CreateRoomRequest,
  FilmSearch,
  FilmFormat,
  FriendRequestResult,
  FriendsOverview,
  JoinRoomResponse,
  AdaptRequest,
  AdminSessionResponse,
  CatalogStatusResponse,
  ExploreBecauseResponse,
  ExploreCatalogParams,
  ExploreCatalogResponse,
  ExploreDiscoveryResponse,
  ExploreStreamResponse,
  ExploreWhatsNewResponse,
  ExploreDownloadJob,
  ExploreFacetsResponse,
  ExploreForYouResponse,
  ExploreRadioResponse,
  ExploreSeasonEpisodesResponse,
  ExploreSuggestionsResponse,
  ExploreTastePrefs,
  LiveChannelsResponse,
  LiveGuideResponse,
  LiveWatchResponse,
  MediaId,
  MediaProbe,
  MovieSummary,
  PersonDetailResponse,
  ProgressReport,
  ProgressResponse,
  RescanResponse,
  RoomGuestJoinResponse,
  RoomGuestPreview,
  RoomListItem,
  RoomMediaResponse,
  RoomNotifications,
  RoomView,
  SeekSessionResponse,
  SessionResponse,
  ShowcaseTitle,
  SignInResponse,
  StartSessionRequest,
  StatsResponse,
  SubtitleSyncResponse,
  SubtitleTrackResponse,
  TemporaryPasswordResponse,
  TitleSummary,
  TrailerResponse,
  TranslateJobSnapshot,
  UpdateRoomRequest,
  UserId,
  UserResponse,
  VoiceTokenResponse,
} from "./types";

/**
 * What the app may ask of the backend. Pages use this interface rather than
 * fetch, so a test can hand them a fake. Add a method here only for a route
 * that exists in crates/movie-api/src/router.rs.
 */
export interface AureoleApi {
  /** GET /api/me */
  me(signal?: AbortSignal): Promise<UserResponse>;
  /** GET /api/users/{id}/avatar */
  avatarUrl(userId: UserId): string;
  /**
   * POST /api/auth/login. An account with two-step sign-in answers
   * two_factor_required until `code` holds its authenticator's code.
   */
  signIn(name: string, password: string, code?: string): Promise<SignInResponse>;
  /** GET /api/showcase: library titles for behind the sign-in form, no account needed. */
  showcase(signal?: AbortSignal): Promise<ShowcaseTitle[]>;
  /** POST /api/auth/logout */
  signOut(): Promise<void>;
  /** POST /api/me/password; signs out every other device. */
  changePassword(currentPassword: string, newPassword: string): Promise<SignInResponse>;
  /** PUT /api/me/preferences */
  setPreferences(prefs: { audio_language: string | null; subtitle_language: string | null }): Promise<UserResponse>;
  /** GET /api/movies */
  listMovies(signal?: AbortSignal): Promise<MovieSummary[]>;
  /** GET /api/titles: HolyArrs names and pictures for the library. */
  listTitles(signal?: AbortSignal): Promise<TitleSummary[]>;
  /** GET /api/activity: what HolyArrs is downloading, and the library's revision. */
  getActivity(signal?: AbortSignal): Promise<ActivityResponse>;
  /** GET /api/titles/{id}/trailer (pass all=true for fullscreen alternate trailers) */
  getTrailer(titleId: number | string, signal?: AbortSignal, all?: boolean): Promise<TrailerResponse>;
  /** GET /api/people/{id} */
  getPerson(personId: string, signal?: AbortSignal): Promise<PersonDetailResponse>;
  /** GET /api/movies/{id}/probe */
  probeMovie(movieId: MediaId, signal?: AbortSignal): Promise<MediaProbe>;
  /** GET /api/movies/{id}/subtitles */
  listSubtitles(movieId: MediaId, signal?: AbortSignal): Promise<SubtitleTrackResponse[]>;
  /** POST /api/movies/{id}/subtitles/translate */
  translateSubtitle(movieId: MediaId): Promise<TranslateJobSnapshot>;
  /** PUT /api/movies/{id}/subtitles/{track_id}/sync */
  saveSubtitleSync(
    movieId: MediaId,
    trackId: number,
    offsetMs: number,
    keepalive?: boolean,
  ): Promise<SubtitleSyncResponse>;
  /** GET /api/progress, newest first */
  listProgress(signal?: AbortSignal): Promise<ProgressResponse[]>;
  /** PUT /api/progress/{movie_id}; `keepalive` lets it finish as the page closes. */
  saveProgress(movieId: MediaId, report: ProgressReport, keepalive?: boolean): Promise<ProgressResponse>;
  /** DELETE /api/progress/{movie_id} */
  forgetProgress(movieId: MediaId): Promise<void>;
  /** POST /api/sessions (201) */
  startSession(request: StartSessionRequest): Promise<SessionResponse>;
  /** POST /api/sessions/{id}/audio */
  switchAudio(sessionId: string, trackId: number, positionSecs: number): Promise<SessionResponse>;
  /** POST /api/sessions/{id}/adapt */
  adaptSession(sessionId: string, request: AdaptRequest): Promise<SessionResponse>;
  /** POST /api/sessions/{id}/seek */
  seekSession(sessionId: string, targetSecs: number, forceRestart?: boolean): Promise<SeekSessionResponse>;
  /** GET /api/sessions/{id}; does not count as activity, so it never wakes a parked session. */
  getSession(sessionId: string): Promise<SessionResponse>;
  /** DELETE /api/sessions/{id} */
  stopSession(sessionId: string, keepalive?: boolean): Promise<void>;
  /** GET /api/live/channels: every channel with what is on now and next. */
  liveChannels(signal?: AbortSignal): Promise<LiveChannelsResponse>;
  /** GET /api/live/guide: programmes between `from` and `to` (Unix seconds). */
  liveGuide(window: { from?: number; to?: number; channel?: string }, signal?: AbortSignal): Promise<LiveGuideResponse>;
  /** POST /api/live/watch: a viewer pass and the live playlist for a channel. */
  watchLive(channelId: string): Promise<LiveWatchResponse>;
  /** DELETE /api/live/watch/{viewer}; `keepalive` lets it finish as the page closes. */
  leaveLive(viewer: string, keepalive?: boolean): Promise<void>;
  /** GET /api/explore/facets */
  exploreFacets(signal?: AbortSignal): Promise<ExploreFacetsResponse>;
  /** GET /api/explore/catalog */
  exploreCatalog(params: ExploreCatalogParams, signal?: AbortSignal): Promise<ExploreCatalogResponse>;
  filmSearch(prompt: string, format: FilmFormat, signal?: AbortSignal): Promise<FilmSearch>;
  filmSearchStatus(job: string, signal?: AbortSignal): Promise<FilmSearch>;
  /** GET /api/explore/for-you */
  exploreForYou(limit?: number, signal?: AbortSignal): Promise<ExploreForYouResponse>;
  /** GET /api/explore/suggestions */
  exploreSuggestions(signal?: AbortSignal): Promise<ExploreSuggestionsResponse>;
  /** GET /api/explore/shelves/discovery */
  exploreShelfDiscovery(signal?: AbortSignal): Promise<ExploreDiscoveryResponse>;
  /** GET /api/explore/shelves/for-you */
  exploreShelfForYou(signal?: AbortSignal): Promise<ExploreForYouResponse>;
  /** GET /api/explore/shelves/because */
  exploreShelfBecause(signal?: AbortSignal): Promise<ExploreBecauseResponse>;
  /** GET /api/explore/prefs */
  explorePrefs(signal?: AbortSignal): Promise<ExploreTastePrefs>;
  /** PUT /api/explore/prefs */
  saveExplorePrefs(prefs: ExploreTastePrefs): Promise<ExploreTastePrefs>;
  /** GET /api/explore/radio/{slug} */
  exploreRadio(slug: string, limit?: number, signal?: AbortSignal): Promise<ExploreRadioResponse>;
  /** GET /api/explore/episodes/{slug} */
  exploreEpisodes(slug: string, season?: number, signal?: AbortSignal): Promise<ExploreSeasonEpisodesResponse>;
  /** GET /api/explore/stream/{slug}?ep=N */
  exploreStream(slug: string, episodeIndex?: number, signal?: AbortSignal): Promise<ExploreStreamResponse>;
  /** GET /api/explore/whats-new */
  exploreWhatsNew(signal?: AbortSignal): Promise<ExploreWhatsNewResponse>;
  /** GET /api/explore/surprise */
  exploreSurprise(kind?: import("./types").ExploreKind, signal?: AbortSignal): Promise<{ slug: string }>;
  /** POST /api/explore/download */
  exploreDownload(payload: {
    slug: string;
    server_idx?: number;
    episode_idx?: number;
  }): Promise<ExploreDownloadJob>;
  /** DELETE /api/explore/download/{id} */
  exploreCancelDownload(jobId: string): Promise<void>;
  /** GET /api/admin/users */
  listUsers(signal?: AbortSignal): Promise<UserResponse[]>;
  /** POST /api/admin/users (201) */
  createUser(name: string): Promise<TemporaryPasswordResponse>;
  /** POST /api/admin/users/{id}/reset-password */
  resetUserPassword(userId: UserId): Promise<TemporaryPasswordResponse>;
  /** POST /api/admin/users/{id}/disable */
  disableUser(userId: UserId): Promise<UserResponse>;
  /** POST /api/admin/users/{id}/enable */
  enableUser(userId: UserId): Promise<UserResponse>;
  /** DELETE /api/admin/users/{id} */
  /** PUT /api/admin/users/{id}/permissions: what the account may use from now on. */
  setUserPermissions(userId: UserId, permissions: Permissions): Promise<UserResponse>;
  /** GET /api/admin/permission-defaults: what a new account starts with. */
  permissionDefaults(signal?: AbortSignal): Promise<Permissions>;
  /** PUT /api/admin/permission-defaults */
  savePermissionDefaults(permissions: Permissions): Promise<Permissions>;
  deleteUser(userId: UserId): Promise<void>;
  /** GET /api/admin/sessions */
  listAdminSessions(signal?: AbortSignal): Promise<AdminSessionResponse[]>;
  /** GET /api/stats */
  stats(signal?: AbortSignal): Promise<StatsResponse>;
  /** GET /api/titles/status */
  catalogStatus(signal?: AbortSignal): Promise<CatalogStatusResponse>;
  /** POST /api/titles/refresh */
  refreshCatalog(): Promise<CatalogStatusResponse>;
  /** POST /api/movies/rescan */
  rescanMovies(): Promise<RescanResponse>;
  /** DELETE /api/movies/{id} */
  deleteMovie(movieId: MediaId): Promise<{ deleted_files: number }>;
  /** POST /api/movies/delete */
  deleteMovies(ids: MediaId[]): Promise<{ deleted_files: number }>;
  /** GET /api/friends */
  listFriends(signal?: AbortSignal): Promise<FriendsOverview>;
  /** POST /api/friends/requests, by the friend code the other person shared */
  sendFriendRequest(code: string): Promise<FriendRequestResult>;
  /** POST /api/friends/requests/{user_id}/accept */
  acceptFriendRequest(userId: UserId): Promise<void>;
  /** DELETE /api/friends/{user_id} */
  deleteFriend(userId: UserId): Promise<void>;
  /** GET /api/rooms */
  listRooms(signal?: AbortSignal): Promise<RoomListItem[]>;
  /** POST /api/rooms (201) */
  createRoom(request: CreateRoomRequest): Promise<RoomView>;
  /** GET /api/rooms/{id} */
  getRoom(roomId: string, inviteCode?: string | null, signal?: AbortSignal): Promise<RoomView>;
  /** PATCH /api/rooms/{id} */
  updateRoom(roomId: string, patch: UpdateRoomRequest): Promise<RoomView>;
  /** DELETE /api/rooms/{id} (the host, or the super admin) */
  closeRoom(roomId: string): Promise<void>;
  /** POST /api/rooms/{id}/leave: a guest drops the room from their list. */
  leaveRoom(roomId: string): Promise<void>;
  /** GET /api/notifications: invites, friend requests and knocks waiting on the user. */
  getNotifications(signal?: AbortSignal): Promise<RoomNotifications>;
  /** POST /api/rooms/{id}/join */
  joinRoom(roomId: string, inviteCode?: string | null): Promise<JoinRoomResponse>;
  /** GET /api/rooms/{id}/guest (no account): the room a link opens, and this browser's guest identity in it. */
  roomGuestPreview(roomId: string, inviteCode?: string | null, signal?: AbortSignal): Promise<RoomGuestPreview>;
  /** POST /api/rooms/{id}/guest (no account): knock under a display name; sets the room_guest cookie. */
  joinRoomAsGuest(roomId: string, name: string, inviteCode?: string | null): Promise<RoomGuestJoinResponse>;
  /** GET /api/rooms/{id}/media: the room's current title, for an admitted member. */
  roomMedia(roomId: string, signal?: AbortSignal): Promise<RoomMediaResponse>;
  /** POST /api/rooms/{id}/invites */
  inviteToRoom(roomId: string, invite: { userIds?: UserId[]; codes?: string[] }): Promise<void>;
  /** POST /api/rooms/{id}/requests/{user_id}/accept */
  acceptRoomRequest(roomId: string, userId: UserId): Promise<void>;
  /** POST /api/rooms/{id}/requests/{user_id}/decline */
  declineRoomRequest(roomId: string, userId: UserId): Promise<void>;
  /** POST /api/rooms/{id}/members/{user_id}/kick */
  kickRoomMember(roomId: string, userId: UserId): Promise<void>;
  /** POST /api/rooms/{id}/host */
  transferRoomHost(roomId: string, userId: UserId): Promise<RoomView>;
  /** POST /api/rooms/{id}/voice/token: short-lived LiveKit join token for voice chat. */
  roomVoiceToken(roomId: string): Promise<VoiceTokenResponse>;
}
