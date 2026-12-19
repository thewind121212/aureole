/** Every in-app URL is built here, so a route renamed is one edit. */
export const paths = {
  home: "/",
  settings: "/settings",
  search: (q = "") => q ? `/search?q=${encodeURIComponent(q)}` : "/search",
  tasteSearch: "/search?mode=taste",
  streaming: (id = "all") => id === "all" ? "/streaming" : `/streaming/${encodeURIComponent(id)}`,
  allMovie: "/all-movie",
  exploreRadio: (slug: string) => `/explore/${encodeURIComponent(slug)}`,
  movies: "/movies",
  movie: (movieId: string) => `/movies/${encodeURIComponent(movieId)}`,
  shows: "/shows",
  /** `key` is ShowGroup.key: the HolyArrs id, or the name from file names. */
  show: (key: string) => `/shows/${encodeURIComponent(key)}`,
  live: "/live",
  /** `channelId` is the channel's number, as LiveChannel.id. */
  liveChannel: (channelId: string) => `/live/${encodeURIComponent(channelId)}`,
  rooms: "/rooms",
  room: (roomId: string, invite?: string | null) =>
    `/rooms/${encodeURIComponent(roomId)}${invite ? `?invite=${encodeURIComponent(invite)}` : ""}`,
  status: "/status",
  person: (id: string | null, name: string, from?: string) => {
    const params = new URLSearchParams({ name });
    if (from) params.set("from", from);
    return `/people${id ? "/" + encodeURIComponent(id) : ""}?${params}`;
  },
  signIn: (next?: string) => (next && next !== "/" ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in"),
  watch: (movieId: string, options: { startOver?: boolean } = {}) =>
    `/watch/${encodeURIComponent(movieId)}${options.startOver ? "?from=start" : ""}`,
  admin: "/admin",
} as const;

/**
 * Takes `?from=start` off the address once the new viewing has a saved position,
 * so a reload carries on from there. Edits the address only: telling the router
 * would move the film that is playing.
 */
export function forgetStartOver(): void {
  const url = new URL(window.location.href);
  if (!url.pathname.startsWith("/watch/") || url.searchParams.get("from") !== "start") return;
  url.searchParams.delete("from");
  window.history.replaceState(window.history.state, "", url);
}

export function watchPath(item: Pick<import("@/lib/library").LibraryItem,"id"|"explore">) {
  return item.explore ? paths.exploreRadio(item.explore.slug) : paths.watch(item.id);
}
