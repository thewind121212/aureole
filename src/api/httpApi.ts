import type { AureoleApi } from "./contract";
import { apiFetch } from "./http";
import type {
  ActivityResponse,
  FilmSearch,
  FriendRequestResult,
  FriendsOverview,
  JoinRoomResponse,
  AdminSessionResponse,
  CatalogStatusResponse,
  ExploreBecauseResponse,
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
  MediaProbe,
  MovieSummary,
  PersonDetailResponse,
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
  StatsResponse,
  SubtitleSyncResponse,
  SubtitleTrackResponse,
  TemporaryPasswordResponse,
  TitleSummary,
  TrailerResponse,
  TranslateJobSnapshot,
  Permissions,
  UserResponse,
  VoiceTokenResponse,
} from "./types";

const id = encodeURIComponent;

export const httpApi: AureoleApi = {
  me: (signal) => apiFetch<UserResponse>("/api/me", { signal }),
  avatarUrl: (userId) => `/api/users/${userId}/avatar`,
  signIn: (name, password, code) =>
    apiFetch<SignInResponse>("/api/auth/login", { method: "POST", json: { name, password, code } }),
  showcase: (signal) => apiFetch<ShowcaseTitle[]>("/api/showcase", { signal }),
  signOut: () => apiFetch<void>("/api/auth/logout", { method: "POST" }),
  changePassword: (currentPassword, newPassword) =>
    apiFetch<SignInResponse>("/api/me/password", {
      method: "POST",
      json: { current_password: currentPassword, new_password: newPassword },
    }),
  setPreferences: (prefs) => apiFetch<UserResponse>("/api/me/preferences", { method: "PUT", json: prefs }),
  listMovies: (signal) => apiFetch<MovieSummary[]>("/api/movies", { signal }),
  listTitles: (signal) => apiFetch<TitleSummary[]>("/api/titles", { signal }),
  getActivity: (signal) => apiFetch<ActivityResponse>("/api/activity", { signal }),
  getTrailer: (titleId, signal, all) => {
    const base = typeof titleId === "string" ? `/api/explore/trailer/${id(titleId)}` : `/api/titles/${titleId}/trailer`;
    return apiFetch<TrailerResponse>(all ? `${base}?all=true` : base, { signal });
  },
  getPerson: (personId, signal) => apiFetch<PersonDetailResponse>(`/api/people/${id(personId)}`, { signal }),
  probeMovie: (movieId, signal) => apiFetch<MediaProbe>(`/api/movies/${id(movieId)}/probe`, { signal }),
  listSubtitles: (movieId, signal) =>
    apiFetch<SubtitleTrackResponse[]>(`/api/movies/${id(movieId)}/subtitles`, { signal }),
  translateSubtitle: (movieId) =>
    apiFetch<TranslateJobSnapshot>(`/api/movies/${id(movieId)}/subtitles/translate`, { method: "POST" }),
  saveSubtitleSync: (movieId, trackId, offsetMs, keepalive) =>
    apiFetch<SubtitleSyncResponse>(`/api/movies/${id(movieId)}/subtitles/${trackId}/sync`, {
      method: "PUT",
      json: { offset_ms: offsetMs },
      keepalive,
    }),
  listProgress: (signal) => apiFetch<ProgressResponse[]>("/api/progress", { signal }),
  saveProgress: (movieId, report, keepalive) =>
    apiFetch<ProgressResponse>(`/api/progress/${id(movieId)}`, { method: "PUT", json: report, keepalive }),
  forgetProgress: (movieId) => apiFetch<void>(`/api/progress/${id(movieId)}`, { method: "DELETE" }),
  startSession: (request) => apiFetch<SessionResponse>("/api/sessions", { method: "POST", json: request }),
  switchAudio: (sessionId, trackId, positionSecs) =>
    apiFetch<SessionResponse>(`/api/sessions/${id(sessionId)}/audio`, {
      method: "POST",
      json: { track_id: trackId, position_secs: positionSecs },
    }),
  adaptSession: (sessionId, request) =>
    apiFetch<SessionResponse>(`/api/sessions/${id(sessionId)}/adapt`, { method: "POST", json: request }),
  seekSession: (sessionId, targetSecs, forceRestart = true) =>
    apiFetch<SeekSessionResponse>(`/api/sessions/${id(sessionId)}/seek`, {
      method: "POST",
      json: { target_secs: targetSecs, force_restart: forceRestart },
    }),
  getSession: (sessionId) => apiFetch<SessionResponse>(`/api/sessions/${id(sessionId)}`),
  stopSession: (sessionId, keepalive) =>
    apiFetch<void>(`/api/sessions/${id(sessionId)}`, { method: "DELETE", keepalive }),
  liveChannels: (signal) => apiFetch<LiveChannelsResponse>("/api/live/channels", { signal }),
  liveGuide: (window, signal) => {
    const query = new URLSearchParams();
    if (window.from !== undefined) query.set("from", String(Math.floor(window.from)));
    if (window.to !== undefined) query.set("to", String(Math.ceil(window.to)));
    if (window.channel !== undefined) query.set("channel", window.channel);
    const suffix = query.size > 0 ? `?${query}` : "";
    return apiFetch<LiveGuideResponse>(`/api/live/guide${suffix}`, { signal });
  },
  watchLive: (channelId) =>
    apiFetch<LiveWatchResponse>("/api/live/watch", { method: "POST", json: { channel: channelId } }),
  leaveLive: (viewer, keepalive) =>
    apiFetch<void>(`/api/live/watch/${id(viewer)}`, { method: "DELETE", keepalive }),
  exploreFacets: (signal) => apiFetch<ExploreFacetsResponse>("/api/explore/facets", { signal }),
  exploreCatalog: (params, signal) => {
    const query = new URLSearchParams();
    if (params.q?.trim()) query.set("q", params.q.trim());
    if (params.actor?.trim()) query.set("actor", params.actor.trim());
    if (params.availability) query.set("availability", params.availability);
    if (params.provider) query.set("provider", params.provider);
    if (params.preview) query.set("preview", "true");
    if (params.kind && params.kind !== "all") query.set("kind", params.kind);
    if (params.genres && params.genres.length > 0) query.set("genres", params.genres.join(","));
    if (params.genre_mode && params.genre_mode !== "all") query.set("genre_mode", params.genre_mode);
    if (params.countries && params.countries.length > 0) query.set("countries", params.countries.join(","));
    if (params.year_from && params.year_from > 0) query.set("year_from", String(params.year_from));
    if (params.year_to && params.year_to > 0) query.set("year_to", String(params.year_to));
    if (params.min_rating && params.min_rating > 0) query.set("min_rating", String(params.min_rating));
    if (params.quality) query.set("quality", params.quality);
    if (params.lang) query.set("lang", params.lang);
    if (params.theatrical) query.set("theatrical", "true");
    if (params.sort) query.set("sort", params.sort);
    if (params.apply_prefs) query.set("apply_prefs", "true");
    if (params.page && params.page > 1) query.set("page", String(params.page));
    if (params.limit && params.limit > 0) query.set("limit", String(params.limit));
    const suffix = query.size > 0 ? `?${query}` : "";
    return apiFetch<ExploreCatalogResponse>(`/api/explore/catalog${suffix}`, { signal });
  },
  filmSearch: (prompt, format, signal) =>
    apiFetch<FilmSearch>("/api/explore/filmrec", { method: "POST", json: { prompt, format }, signal }),
  filmSearchStatus: (job, signal) => apiFetch<FilmSearch>(`/api/explore/filmrec/${id(job)}`, { signal }),
  exploreForYou: (limit = 20, signal) =>
    apiFetch<ExploreForYouResponse>(`/api/explore/for-you?limit=${limit}`, { signal }),
  exploreSuggestions: (signal) =>
    apiFetch<ExploreSuggestionsResponse>("/api/explore/suggestions", { signal }),
  exploreShelfDiscovery: (signal) =>
    apiFetch<ExploreDiscoveryResponse>("/api/explore/shelves/discovery", { signal }),
  exploreShelfForYou: (signal) =>
    apiFetch<ExploreForYouResponse>("/api/explore/shelves/for-you", { signal }),
  exploreShelfBecause: (signal) =>
    apiFetch<ExploreBecauseResponse>("/api/explore/shelves/because", { signal }),
  explorePrefs: (signal) =>
    apiFetch<ExploreTastePrefs>("/api/explore/prefs", { signal }),
  saveExplorePrefs: (prefs) =>
    apiFetch<ExploreTastePrefs>("/api/explore/prefs", { method: "PUT", json: prefs }),
  exploreRadio: (slug, limit = 24, signal) =>
    apiFetch<ExploreRadioResponse>(`/api/explore/radio/${id(slug)}?limit=${limit}`, { signal }),
  exploreEpisodes: (slug, season, signal) => {
    const suffix = season && season > 0 ? `?season=${season}` : "";
    return apiFetch<ExploreSeasonEpisodesResponse>(`/api/explore/episodes/${id(slug)}${suffix}`, { signal });
  },
  exploreStream: (slug, episodeIndex = 0, signal) =>
    apiFetch<ExploreStreamResponse>(`/api/explore/stream/${id(slug)}?ep=${episodeIndex}`, { signal }),
  exploreWhatsNew: (signal) =>
    apiFetch<ExploreWhatsNewResponse>("/api/explore/whats-new?days=7&limit=24", { signal }),
  exploreSurprise: (kind = "all", signal) => apiFetch<{ slug: string }>(`/api/explore/surprise?kind=${encodeURIComponent(kind)}`, { signal }),
  exploreDownload: (payload) =>
    apiFetch<ExploreDownloadJob>("/api/explore/download", { method: "POST", json: payload }),
  exploreCancelDownload: (jobId) =>
    apiFetch<void>(`/api/explore/download/${id(jobId)}`, { method: "DELETE" }),
  listUsers: (signal) => apiFetch<UserResponse[]>("/api/admin/users", { signal }),
  createUser: (name) => apiFetch<TemporaryPasswordResponse>("/api/admin/users", { method: "POST", json: { name } }),
  resetUserPassword: (userId) =>
    apiFetch<TemporaryPasswordResponse>(`/api/admin/users/${userId}/reset-password`, { method: "POST" }),
  disableUser: (userId) => apiFetch<UserResponse>(`/api/admin/users/${userId}/disable`, { method: "POST" }),
  enableUser: (userId) => apiFetch<UserResponse>(`/api/admin/users/${userId}/enable`, { method: "POST" }),
  setUserPermissions: (userId, permissions) =>
    apiFetch<UserResponse>(`/api/admin/users/${userId}/permissions`, { method: "PUT", json: permissions }),
  permissionDefaults: (signal) => apiFetch<Permissions>("/api/admin/permission-defaults", { signal }),
  savePermissionDefaults: (permissions) =>
    apiFetch<Permissions>("/api/admin/permission-defaults", { method: "PUT", json: permissions }),
  deleteUser: (userId) => apiFetch<void>(`/api/admin/users/${userId}`, { method: "DELETE" }),
  listAdminSessions: (signal) => apiFetch<AdminSessionResponse[]>("/api/admin/sessions", { signal }),
  stats: (signal) => apiFetch<StatsResponse>("/api/stats", { signal }),
  catalogStatus: (signal) => apiFetch<CatalogStatusResponse>("/api/titles/status", { signal }),
  refreshCatalog: () => apiFetch<CatalogStatusResponse>("/api/titles/refresh", { method: "POST" }),
  rescanMovies: () => apiFetch<RescanResponse>("/api/movies/rescan", { method: "POST" }),
  deleteMovie: (movieId) =>
    apiFetch<{ deleted_files: number }>(`/api/movies/${id(movieId)}`, { method: "DELETE" }),
  deleteMovies: (ids) =>
    apiFetch<{ deleted_files: number }>("/api/movies/delete", { method: "POST", json: { ids } }),
  listFriends: (signal) => apiFetch<FriendsOverview>("/api/friends", { signal }),
  sendFriendRequest: (code) =>
    apiFetch<FriendRequestResult>("/api/friends/requests", { method: "POST", json: { code } }),
  acceptFriendRequest: (userId) =>
    apiFetch<void>(`/api/friends/requests/${userId}/accept`, { method: "POST" }),
  deleteFriend: (userId) => apiFetch<void>(`/api/friends/${userId}`, { method: "DELETE" }),
  listRooms: (signal) => apiFetch<RoomListItem[]>("/api/rooms", { signal }),
  createRoom: (request) => apiFetch<RoomView>("/api/rooms", { method: "POST", json: request }),
  getRoom: (roomId, inviteCode, signal) => {
    const suffix = inviteCode ? `?invite=${id(inviteCode)}` : "";
    return apiFetch<RoomView>(`/api/rooms/${id(roomId)}${suffix}`, { signal });
  },
  updateRoom: (roomId, patch) =>
    apiFetch<RoomView>(`/api/rooms/${id(roomId)}`, { method: "PATCH", json: patch }),
  closeRoom: (roomId) => apiFetch<void>(`/api/rooms/${id(roomId)}`, { method: "DELETE" }),
  leaveRoom: (roomId) => apiFetch<void>(`/api/rooms/${id(roomId)}/leave`, { method: "POST" }),
  getNotifications: (signal) => apiFetch<RoomNotifications>("/api/notifications", { signal }),
  joinRoom: (roomId, inviteCode) =>
    apiFetch<JoinRoomResponse>(`/api/rooms/${id(roomId)}/join`, {
      method: "POST",
      json: inviteCode ? { invite_code: inviteCode } : {},
    }),
  roomGuestPreview: (roomId, inviteCode, signal) => {
    const suffix = inviteCode ? `?invite=${id(inviteCode)}` : "";
    return apiFetch<RoomGuestPreview>(`/api/rooms/${id(roomId)}/guest${suffix}`, { signal });
  },
  joinRoomAsGuest: (roomId, name, inviteCode) =>
    apiFetch<RoomGuestJoinResponse>(`/api/rooms/${id(roomId)}/guest`, {
      method: "POST",
      json: inviteCode ? { name, invite_code: inviteCode } : { name },
    }),
  roomMedia: (roomId, signal) => apiFetch<RoomMediaResponse>(`/api/rooms/${id(roomId)}/media`, { signal }),
  inviteToRoom: (roomId, { userIds = [], codes = [] }) =>
    apiFetch<void>(`/api/rooms/${id(roomId)}/invites`, { method: "POST", json: { user_ids: userIds, codes } }),
  acceptRoomRequest: (roomId, userId) =>
    apiFetch<void>(`/api/rooms/${id(roomId)}/requests/${userId}/accept`, { method: "POST" }),
  declineRoomRequest: (roomId, userId) =>
    apiFetch<void>(`/api/rooms/${id(roomId)}/requests/${userId}/decline`, { method: "POST" }),
  kickRoomMember: (roomId, userId) =>
    apiFetch<void>(`/api/rooms/${id(roomId)}/members/${userId}/kick`, { method: "POST" }),
  transferRoomHost: (roomId, userId) =>
    apiFetch<RoomView>(`/api/rooms/${id(roomId)}/host`, { method: "POST", json: { user_id: userId } }),
  roomVoiceToken: (roomId) =>
    apiFetch<VoiceTokenResponse>(`/api/rooms/${id(roomId)}/voice/token`, { method: "POST" }),
};
