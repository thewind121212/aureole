/** Every in-app URL is built here, so a route renamed is one edit. */
export const paths = {
  home: "/",
  movies: "/movies",
  movie: (movieId: string) => `/movies/${encodeURIComponent(movieId)}`,
  shows: "/shows",
  /** `key` is ShowGroup.key: the HolyArrs id, or the name from file names. */
  show: (key: string) => `/shows/${encodeURIComponent(key)}`,
  person: (personId: string) => `/people/${encodeURIComponent(personId)}`,
  signIn: (next?: string) => (next && next !== "/" ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in"),
  choosePassword: "/choose-password",
  watch: (movieId: string, options: { startOver?: boolean } = {}) =>
    `/watch/${encodeURIComponent(movieId)}${options.startOver ? "?from=start" : ""}`,
  admin: "/admin",
} as const;
