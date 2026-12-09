import type { AureoleApi } from "./contract";
import { apiFetch } from "./http";
import type {
  ActivityResponse,
  AdminSessionResponse,
  CatalogStatusResponse,
  LiveChannelsResponse,
  LiveGuideResponse,
  LiveWatchResponse,
  MediaProbe,
  MovieSummary,
  PersonDetailResponse,
  ProgressResponse,
  RescanResponse,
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
  UserResponse,
} from "./types";

const id = encodeURIComponent;

export const httpApi: AureoleApi = {
  me: (signal) => apiFetch<UserResponse>("/api/me", { signal }),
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
  getTrailer: (titleId, signal) => apiFetch<TrailerResponse>(`/api/titles/${titleId}/trailer`, { signal }),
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
  listUsers: (signal) => apiFetch<UserResponse[]>("/api/admin/users", { signal }),
  createUser: (name) => apiFetch<TemporaryPasswordResponse>("/api/admin/users", { method: "POST", json: { name } }),
  resetUserPassword: (userId) =>
    apiFetch<TemporaryPasswordResponse>(`/api/admin/users/${userId}/reset-password`, { method: "POST" }),
  disableUser: (userId) => apiFetch<UserResponse>(`/api/admin/users/${userId}/disable`, { method: "POST" }),
  enableUser: (userId) => apiFetch<UserResponse>(`/api/admin/users/${userId}/enable`, { method: "POST" }),
  deleteUser: (userId) => apiFetch<void>(`/api/admin/users/${userId}`, { method: "DELETE" }),
  listAdminSessions: (signal) => apiFetch<AdminSessionResponse[]>("/api/admin/sessions", { signal }),
  stats: (signal) => apiFetch<StatsResponse>("/api/stats", { signal }),
  catalogStatus: (signal) => apiFetch<CatalogStatusResponse>("/api/titles/status", { signal }),
  refreshCatalog: () => apiFetch<CatalogStatusResponse>("/api/titles/refresh", { method: "POST" }),
  rescanMovies: () => apiFetch<RescanResponse>("/api/movies/rescan", { method: "POST" }),
};
