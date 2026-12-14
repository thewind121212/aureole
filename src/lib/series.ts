import type { MediaId, ProgressResponse } from "@/api";
import { CONTINUE_MIN_SECS, type ShowGroup } from "./library";

export type StreamHistory = Map<string, ProgressResponse & { episode_count?: number }>;
export type SeasonSources = Record<number, string>;

export function streamKey(id: string, user?: number) {
  return "aureole.stream." + user + "." + id;
}

// Read existing browser playback history once per library snapshot, without
// importing the HLS player into the browsing bundle.
export function streamHistory(user?: number): StreamHistory {
  const history: StreamHistory = new Map();
  if (user == null) return history;
  const prefix = streamKey("", user);
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix + "explore:")) continue;
      try {
        const row = JSON.parse(localStorage.getItem(key) ?? "null");
        if (row?.movie_id === key.slice(prefix.length) && Number.isFinite(row.updated_at)) history.set(row.movie_id, row);
      } catch { /* Ignore an unreadable entry. */ }
    }
  } catch { /* Storage can be disabled. */ }
  return history;
}

function preferenceKey(user: number, series: string) {
  return `aureole.season.${user}.${series}`;
}

export function rememberSeason(user: number | undefined, series: string, season: number) {
  if (user == null) return;
  try {
    localStorage.setItem(preferenceKey(user, series), JSON.stringify({ season, at: Date.now() / 1000 }));
  } catch { /* Keep selection in component state in private browsing. */ }
}

export function seriesKey(show: ShowGroup) {
  return show.title?.tmdb_id && show.title.tmdb_id !== "0" ? show.title.tmdb_id : "library:" + show.key;
}

export function knownSeasons(show: ShowGroup): number[] {
  return [...new Set([
    ...show.seasons,
    ...Object.keys(show.title?.season_episodes ?? {}).map(Number),
    ...Object.keys(show.title?.online_seasons ?? {}).map(Number),
  ])].sort((a, b) => a - b);
}

export function preferredSeason(
  user: number | undefined, series: string, sources: SeasonSources,
  history: StreamHistory, show?: ShowGroup, progress?: ReadonlyMap<MediaId, ProgressResponse>,
): number {
  const playable = [...new Set([...(show?.seasons ?? []), ...Object.keys(sources).map(Number)])].sort((a,b) => a-b);
  let latest: { season: number; episode: number; row: ProgressResponse } | undefined;
  for (const ep of show?.episodes ?? []) {
    const row = progress?.get(ep.id);
    if (row && (!latest || row.updated_at > latest.row.updated_at)) {
      latest = { season: ep.season!, episode: ep.episode!, row };
    }
  }
  for (const [number, slug] of Object.entries(sources)) {
    for (const [id, row] of history) {
      if (id.startsWith("explore:" + slug + ":") && (!latest || row.updated_at > latest.row.updated_at)) {
        latest = { season: Number(number), episode: Number(id.split(":").at(-1)) + 1, row };
      }
    }
  }
  try {
    if (user != null) {
      const saved = JSON.parse(localStorage.getItem(preferenceKey(user, series)) ?? "null");
      if (saved?.at > (latest?.row.updated_at ?? 0) && playable.includes(saved.season)) return saved.season;
    }
  } catch { /* Use progress instead. */ }
  if (latest) {
    const { season, episode, row } = latest;
    const last = Math.max(history.get(row.movie_id)?.episode_count ?? 0, ...(show?.title?.season_episodes?.[season] ?? []),
      ...(show?.episodes.filter(e => e.season === season).map(e => e.episode ?? 0) ?? []));
    if (row.finished && last > 0 && episode >= last) {
      return playable.find(n => n > season) ?? season;
    }
    return season;
  }
  return show?.seasons.find(n => n > 0) ?? playable.find(n => n > 0) ?? playable[0] ?? 1;
}

export function onlineNext(slug: string, history: StreamHistory, count?: number) {
  const latest = [...history.values()].filter(p => p.movie_id.startsWith("explore:" + slug + ":"))
    .sort((a,b) => b.updated_at - a.updated_at)[0];
  if (!latest) return { index: 0, resume: false };
  count ??= latest.episode_count;
  const index = Number(latest.movie_id.split(":").at(-1));
  if (!Number.isSafeInteger(index) || index < 0 || (count && index >= count)) return { index: 0, resume: false };
  if (latest.finished) return { index: count && index + 1 < count ? index + 1 : 0, resume: false };
  return { index, resume: latest.position_secs >= CONTINUE_MIN_SECS };
}
