import type { MediaId, MovieSummary, ProgressResponse, TitleSummary } from "@/api";

// Names, seasons, episodes, years and pictures come from HolyArrs when it
// knows the file. Otherwise they are read from the file name, and quality
// always is, since HolyArrs does not send it.

export type Quality = "4K" | "1080p" | "720p" | "480p";
export const QUALITIES: readonly Quality[] = ["4K", "1080p", "720p", "480p"];

export interface LibraryItem {
  id: MediaId;
  kind: "movie" | "episode";
  /** Movie title, or the episode's own title when the file names one. */
  name: string;
  show: string | null;
  season: number | null;
  episode: number | null;
  /** "S01E03" */
  episodeCode: string | null;
  year: number | null;
  quality: Quality | null;
  sizeBytes: number;
  source: MovieSummary;
  /** The HolyArrs movie or show, with its poster and wide picture. */
  title: TitleSummary | null;
  /** The episode's own picture. */
  still: string | null;
  /** Brief synopsis for the episode (or movie). */
  overview: string | null;
  /** YYYY-MM-DD */
  airDate: string | null;
  runtimeMins: number | null;
}

const EPISODE = /^(.+?)\s*-\s*S(\d{1,3})E(\d{1,4})\b\s*-?\s*(.*)$/i;
const QUALITY = /\b(2160p|4k|1080p|720p|480p)\b/i;
// Everything from the first of these on is release information.
const RELEASE_INFO =
  /\b(?:2160p|4k|1080p|720p|480p|uhd|hdr(?:10)?|web(?:-?dl|rip)?|blu-?ray|bdrip|brrip|remux|hevc|x26[45]|h 26[45])\b/i;
const TRAILING_YEAR = /^(.+?)[\s([]+((?:19|20)\d{2})[)\]]?$/;

const pad2 = (n: number) => String(n).padStart(2, "0");

function parseQuality(title: string): Quality | null {
  const found = QUALITY.exec(title)?.[1]?.toLowerCase();
  if (!found) return null;
  return found === "2160p" || found === "4k" ? "4K" : (found as Quality);
}

function cutReleaseInfo(text: string): string {
  const match = RELEASE_INFO.exec(text);
  const kept = match ? text.slice(0, match.index) : text;
  return kept.replace(/[\s\-–([]+$/, "").trim();
}

function splitYear(text: string): { name: string; year: number | null } {
  const match = TRAILING_YEAR.exec(text);
  const year = Number(match?.[2]);
  if (match?.[1] && year <= new Date().getFullYear() + 1) {
    return { name: match[1].trim(), year };
  }
  return { name: text, year: null };
}

export function episodeCode(season: number, episode: number): string {
  return `S${pad2(season)}E${pad2(episode)}`;
}

/** What the file name alone says. */
function fromFileName(source: MovieSummary) {
  const episode = EPISODE.exec(source.title);
  if (episode) {
    const number = Number(episode[3]);
    const show = splitYear(cutReleaseInfo(episode[1] ?? ""));
    return {
      kind: "episode" as const,
      name: cutReleaseInfo(episode[4] ?? "") || `Episode ${number}`,
      show: show.name || source.title,
      season: Number(episode[2]),
      episode: number,
      year: show.year,
    };
  }
  const movie = splitYear(cutReleaseInfo(source.title));
  return {
    kind: "movie" as const,
    name: movie.name || source.title,
    show: null,
    season: null,
    episode: null,
    year: movie.year,
  };
}

export function toLibraryItem(source: MovieSummary, titles: ReadonlyMap<number, TitleSummary> = new Map()): LibraryItem {
  const parsed = fromFileName(source);
  const title = (source.title_id !== undefined && titles.get(source.title_id)) || null;
  const season = source.season ?? parsed.season;
  const episode = source.episode ?? parsed.episode;
  const isEpisode = title ? title.kind === "show" && season !== null && episode !== null : parsed.kind === "episode";

  const shared = {
    id: source.id,
    quality: parseQuality(source.title),
    sizeBytes: source.size_bytes,
    source,
    title,
    airDate: source.air_date ?? null,
    runtimeMins: source.runtime_mins ?? title?.runtime_mins ?? null,
  };

  if (isEpisode && season !== null && episode !== null) {
    return {
      ...shared,
      kind: "episode",
      name: source.episode_title ?? (parsed.kind === "episode" ? parsed.name : `Episode ${episode}`),
      show: title?.name ?? parsed.show ?? source.title,
      season,
      episode,
      episodeCode: episodeCode(season, episode),
      year: title?.year ?? parsed.year,
      still: source.still_url ?? null,
      overview: source.episode_overview ?? null,
    };
  }
  return {
    ...shared,
    kind: "movie",
    name: title?.name ?? parsed.name,
    show: null,
    season: null,
    episode: null,
    episodeCode: null,
    year: title?.year ?? parsed.year,
    still: null,
    overview: title?.overview ?? null,
  };
}

/** The poster for a card: the movie's or the show's. */
export function posterOf(item: LibraryItem): string | null {
  return item.title?.poster_url ?? null;
}

/** A wide picture: the episode's still, else the title's background. */
export function widePictureOf(item: LibraryItem): string | null {
  return item.still ?? item.title?.backdrop_url ?? null;
}

/** The name a card leads with: the show for an episode, else the movie. */
export function headline(item: LibraryItem): string {
  return item.show ?? item.name;
}

export function bestQuality(items: readonly LibraryItem[]): Quality | null {
  let best: Quality | null = null;
  for (const item of items) {
    if (item.quality && (best === null || QUALITIES.indexOf(item.quality) < QUALITIES.indexOf(best))) {
      best = item.quality;
    }
  }
  return best;
}

export function countByQuality(items: readonly LibraryItem[]): Map<Quality, number> {
  const counts = new Map<Quality, number>();
  for (const item of items) {
    if (item.quality) counts.set(item.quality, (counts.get(item.quality) ?? 0) + 1);
  }
  return counts;
}

export function matchesQuery(item: LibraryItem, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [item.name, item.show, item.episodeCode, item.source.filename].some((field) =>
    field?.toLowerCase().includes(needle),
  );
}

// ------------------------------------------------------------------ shows

export interface ShowGroup {
  /** The address part of the show's page: its HolyArrs id, else its name. */
  key: string;
  name: string;
  title: TitleSummary | null;
  episodes: LibraryItem[];
  seasons: number[];
  quality: Quality | null;
  sizeBytes: number;
}

/** A show's key: its HolyArrs id when known, so two spellings stay one show. */
export function showKey(item: LibraryItem): string | null {
  if (item.kind !== "episode") return null;
  if (item.title) return String(item.title.id);
  return item.show ? item.show.toLowerCase() : null;
}

export function groupShows(items: readonly LibraryItem[]): ShowGroup[] {
  const groups = new Map<string, LibraryItem[]>();
  for (const item of items) {
    const key = showKey(item);
    if (key === null) continue;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }

  return [...groups.entries()]
    .map(([key, episodes]) => {
      const sorted = [...episodes].sort(
        (a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0),
      );
      return {
        key,
        title: sorted[0]?.title ?? null,
        name: sorted[0]?.show ?? "",
        episodes: sorted,
        seasons: [...new Set(sorted.map((e) => e.season ?? 0))],
        quality: bestQuality(sorted),
        sizeBytes: sorted.reduce((sum, e) => sum + e.sizeBytes, 0),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

// --------------------------------------------------------------- progress

/** Shorter than this is an accidental click, not something to resume. */
export const CONTINUE_MIN_SECS = 30;

export interface ContinueEntry {
  item: LibraryItem;
  progress: ProgressResponse;
  percent: number;
  remainingSecs: number;
}

export function watchedPercent(progress: ProgressResponse): number {
  const ratio = progress.position_secs / Math.max(1, progress.duration_secs);
  return Math.min(100, Math.max(0, ratio * 100));
}

/**
 * Unfinished entries worth resuming whose file is still in the library,
 * newest first. Files can disappear, so an entry without an item is dropped.
 */
export function continueWatching(
  progress: readonly ProgressResponse[],
  items: readonly LibraryItem[],
  limit = 12,
): ContinueEntry[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  return progress
    .filter((entry) => !entry.finished && entry.position_secs >= CONTINUE_MIN_SECS)
    .flatMap((entry) => {
      const item = byId.get(entry.movie_id);
      if (!item) return [];
      return [
        {
          item,
          progress: entry,
          percent: watchedPercent(entry),
          remainingSecs: Math.max(0, entry.duration_secs - entry.position_secs),
        },
      ];
    })
    .sort((a, b) => b.progress.updated_at - a.progress.updated_at)
    .slice(0, limit);
}

// ---------------------------------------------------------------- next up

export interface NextUp {
  item: LibraryItem;
  /** Something to resume, rather than a fresh start. */
  resume: boolean;
}

/**
 * What a show's Play button opens: the episode watched last if it is not
 * finished, else the one after the last finished episode, else the first.
 */
export function nextUp(episodes: readonly LibraryItem[], progressById: ReadonlyMap<MediaId, ProgressResponse>): NextUp | null {
  const started = episodes
    .map((item) => ({ item, progress: progressById.get(item.id) }))
    .filter((entry): entry is { item: LibraryItem; progress: ProgressResponse } => entry.progress !== undefined)
    .sort((a, b) => b.progress.updated_at - a.progress.updated_at);
  const latest = started[0];
  if (latest && !latest.progress.finished && latest.progress.position_secs >= CONTINUE_MIN_SECS) {
    return { item: latest.item, resume: true };
  }
  const lastFinished = episodes.findLastIndex((item) => progressById.get(item.id)?.finished);
  const item = episodes[lastFinished + 1] ?? episodes[0];
  return item ? { item, resume: false } : null;
}

/** The episode before `item` in its show, for the player's Previous episode button. */
export function episodeBefore(items: readonly LibraryItem[], item: LibraryItem): LibraryItem | null {
  const key = showKey(item);
  if (key === null) return null;
  const show = groupShows(items).find((group) => group.key === key);
  if (!show) return null;
  const index = show.episodes.findIndex((episode) => episode.id === item.id);
  return index > 0 ? (show.episodes[index - 1] ?? null) : null;
}

/** The episode after `item` in its show, for the player's Next episode button. */
export function episodeAfter(items: readonly LibraryItem[], item: LibraryItem): LibraryItem | null {
  const key = showKey(item);
  if (key === null) return null;
  const show = groupShows(items).find((group) => group.key === key);
  if (!show) return null;
  const index = show.episodes.findIndex((episode) => episode.id === item.id);
  return show.episodes[index + 1] ?? null;
}
