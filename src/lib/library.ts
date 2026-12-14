import type { DownloadSummary, MediaId, MovieSummary, ProgressResponse, TitleSummary } from "@/api";
import { formatDuration, formatReleaseCountdown } from "@/lib/format";

// Names, seasons, episodes, years and pictures come from HolyArrs when it
// knows the file. Otherwise they are read from the file name, and quality
// always is, since HolyArrs does not send it.

export type Quality = "4K" | "1080p" | "720p" | "480p";
export const QUALITIES: readonly Quality[] = ["4K", "1080p", "720p", "480p"];

export interface LibraryItem {
  /** External episodes use their own route, even when a local copy exists. */
  explore?: { slug: string; index: number; count?: number; poster: string; imdb?: string; rating?: number; original?: string };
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
  preferredSeason?: number;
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

// ------------------------------------------------------- on their way

/** An episode that is not on the server yet, and why it will be. */
export interface PendingEpisode {
  season: number;
  episode: number;
  name: string;
  overview: string | null;
  airDate: string | null;
  runtimeMins: number | null;
  still: string | null;
  status: { kind: "download"; download: DownloadSummary } | { kind: "upcoming"; countdown: string } | { kind: "unavailable" };
}

/**
 * A show's episodes that are downloading now or announced to air, leaving
 * out the ones already on the server. A download wins over an air date,
 * since it will be ready sooner.
 */
export function pendingEpisodes(show: ShowGroup, downloads: readonly DownloadSummary[]): PendingEpisode[] {
  const key = (season: number, episode: number) => `${season}:${episode}`;
  const owned = new Set(show.episodes.map((ep) => key(ep.season ?? 0, ep.episode ?? 0)));
  const pending = new Map<string, PendingEpisode>();
  const titleId = show.title?.id;

  for (const download of downloads) {
    if (titleId === undefined || download.title_id !== titleId) continue;
    for (const ep of download.episodes) {
      const k = key(ep.season, ep.episode);
      if (owned.has(k) || pending.has(k)) continue;
      pending.set(k, {
        season: ep.season,
        episode: ep.episode,
        name: ep.name ?? `Episode ${ep.episode}`,
        overview: ep.overview,
        airDate: ep.air_date,
        runtimeMins: ep.runtime_mins,
        still: ep.still_url,
        status: { kind: "download", download },
      });
    }
  }

  for (const ep of show.title?.upcoming_episodes ?? []) {
    const k = key(ep.season, ep.episode);
    if (owned.has(k) || pending.has(k)) continue;
    const countdown = formatReleaseCountdown(ep.air_date);
    if (!countdown) continue;
    pending.set(k, {
      season: ep.season,
      episode: ep.episode,
      name: ep.name,
      overview: ep.overview,
      airDate: ep.air_date,
      runtimeMins: ep.runtime_mins,
      still: ep.still_url,
      status: { kind: "upcoming", countdown },
    });
  }

  return [...pending.values()].sort((a, b) => a.season - b.season || a.episode - b.episode);
}

/** The seasons on the server plus any season that so far only has episodes on their way. */
export function seasonsWithPending(show: ShowGroup, pending: readonly PendingEpisode[]): number[] {
  const seasons = new Set(show.seasons);
  for (const ep of pending) seasons.add(ep.season);
  return [...seasons].sort((a, b) => a - b);
}

/** "Downloading 73%", "Queued", "Almost ready"... */
export function downloadLabel(download: DownloadSummary, vi = false): string {
  const percent = download.progress > 0 && download.progress < 0.01 ? "<1" : Math.floor(download.progress * 100);
  if (vi) return {
    downloading: `Đang tải ${percent}%`,
    stalled: `Chờ nguồn · ${percent}%`,
    paused: `Tạm dừng · ${percent}%`,
    importing: "Đang thêm vào thư viện",
    queued: "Đang chờ",
  }[download.phase];
  switch (download.phase) {
    case "downloading":
      return `Downloading ${percent}%`;
    case "stalled":
      return `Stalled at ${percent}%`;
    case "paused":
      return "Paused";
    case "importing":
      return "Almost ready";
    case "queued":
      return "Queued";
  }
}

/** "About 4m left" while it downloads, else nothing. */
export function downloadTimeLeft(download: DownloadSummary, vi = false): string | null {
  if (download.phase !== "downloading" || !download.eta_secs || download.eta_secs <= 0) return null;
  return vi ? `Còn khoảng ${formatDuration(download.eta_secs)}` : `About ${formatDuration(download.eta_secs)} left`;
}

/** Vietnamese-specific diacritics (Ă/Â/Đ/Ê/Ô/Ơ/Ư & stacked tone marks) for uncatalogued fallback. */
const VIETNAMESE_CHARS = /[ăâđêôơưĂÂĐÊÔƠƯảãạắằẳẵặấầẩẫậẻẽẹếềểễệỉĩịỏõọốồổỗộớờởỡợủũụứừửữựỷỹỵẢÃẠẮẰẲẴẶẤẦẨẪẬẺẼẸẾỀỂỄỆỈĨỊỎÕỌỐỒỔỖỘỚỜỞỠỢỦŨỤỨỪỬỮỰỶỸỴ]/;

/** True when a movie originates from Vietnam (HolyArrs `original_language === "vi"` or Vietnamese filename). */
export function isVietnameseMovie(item: LibraryItem): boolean {
  if (item.kind !== "movie") return false;
  const lang = item.title?.original_language?.trim().toLowerCase();
  if (lang) return lang === "vi" || lang === "vie";
  return VIETNAMESE_CHARS.test(item.name) || VIETNAMESE_CHARS.test(item.source.filename);
}

/** A download's place in the flow: busy, waiting or stuck, for its colour. */
export function downloadTone(download: DownloadSummary): "active" | "waiting" | "stuck" {
  if (download.phase === "downloading" || download.phase === "importing") return "active";
  if (download.phase === "queued") return "waiting";
  return "stuck";
}

/** "S01E06", "S02E01–E10" or "S01E02, S03E01" for the episodes a download brings. */
export function downloadEpisodesLabel(download: DownloadSummary): string | null {
  const eps = [...download.episodes].sort((a, b) => a.season - b.season || a.episode - b.episode);
  const first = eps[0];
  const last = eps[eps.length - 1];
  if (!first || !last) return null;
  if (eps.length === 1) return episodeCode(first.season, first.episode);
  const oneRun =
    first.season === last.season && eps.every((ep, i) => ep.episode === first.episode + i);
  if (oneRun) return `${episodeCode(first.season, first.episode)}–E${pad2(last.episode)}`;
  return `${eps.length} episodes`;
}

/** Everything on its way for one title, for one card. */
export interface DownloadGroup {
  titleId: number;
  name: string;
  kind: DownloadSummary["kind"];
  inLibrary: boolean;
  poster: string | null;
  backdrop: string | null;
  downloads: DownloadSummary[];
  /** The download furthest along, whose progress the card shows. */
  lead: DownloadSummary;
}

const PHASE_ORDER: Record<DownloadSummary["phase"], number> = {
  importing: 0,
  downloading: 1,
  stalled: 2,
  paused: 3,
  queued: 4,
};

/** One group per title, the busiest first. */
export function groupDownloads(downloads: readonly DownloadSummary[]): DownloadGroup[] {
  const byTitle = new Map<number, DownloadSummary[]>();
  for (const download of downloads) {
    byTitle.set(download.title_id, [...(byTitle.get(download.title_id) ?? []), download]);
  }
  const busiest = (a: DownloadSummary, b: DownloadSummary) =>
    PHASE_ORDER[a.phase] - PHASE_ORDER[b.phase] || b.progress - a.progress;
  return [...byTitle.values()]
    .map((list) => {
      const sorted = [...list].sort(busiest);
      const lead = sorted[0]!;
      return {
        titleId: lead.title_id,
        name: lead.name,
        kind: lead.kind,
        inLibrary: lead.in_library,
        poster: lead.poster_url,
        backdrop: lead.backdrop_url,
        downloads: sorted,
        lead,
      };
    })
    .sort((a, b) => busiest(a.lead, b.lead) || a.name.localeCompare(b.name));
}

/**
 * How far the whole group is, from 0 to 1: each download counts by its size,
 * so a show with three seasons halfway and three queued reads about a quarter.
 */
export function downloadGroupProgress(group: DownloadGroup): number {
  const total = group.downloads.reduce((sum, download) => sum + download.size_bytes, 0);
  if (total <= 0) {
    return group.downloads.reduce((sum, download) => sum + download.progress, 0) / group.downloads.length;
  }
  return group.downloads.reduce((sum, download) => sum + download.progress * download.size_bytes, 0) / total;
}

/**
 * The short badge for a library card while more of the title is still on its way:
 * "S01E05" for one episode, "3 eps" for several, else "Downloading".
 */
export function downloadBadgeLabel(group: DownloadGroup): string {
  const episodes = group.downloads.flatMap((download) => download.episodes);
  const only = episodes.length === 1 ? episodes[0] : undefined;
  if (only) return episodeCode(only.season, only.episode);
  if (episodes.length > 1) return `${episodes.length} eps`;
  return "Downloading";
}

/** "2 downloading · 2 queued · 31%", or the lead's own label when there is one download. */
export function downloadGroupStatus(group: DownloadGroup): string {
  if (group.downloads.length === 1) return downloadLabel(group.lead);
  const counts = new Map<string, number>();
  for (const download of group.downloads) {
    const word =
      download.phase === "importing" ? "almost ready" : download.phase === "stalled" ? "stalled" : download.phase;
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  const parts = [...counts.entries()].map(([word, count]) => `${count} ${word}`);
  return [...parts, `${Math.floor(downloadGroupProgress(group) * 100)}%`].join(" · ");
}

/** The episodes a group brings, or a movie's year. */
export function downloadGroupDetail(group: DownloadGroup): string | null {
  if (group.kind === "movie") return group.lead.year ? `Film · ${group.lead.year}` : "Film";
  const episodes = group.downloads.flatMap((download) => download.episodes);
  const first = episodes[0];
  if (episodes.length === 1 && first) {
    const code = episodeCode(first.season, first.episode);
    return first.name ? `${code} · ${first.name}` : code;
  }
  if (group.downloads.length === 1) return downloadEpisodesLabel(group.lead);
  return `${episodes.length} episodes`;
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
  const next = latest?.progress.finished ? episodes[episodes.indexOf(latest.item) + 1] : latest?.item;
  const item = next ?? episodes.find(ep => !progressById.get(ep.id)?.finished) ?? episodes[0];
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

// A season pack is a single transfer even if it covers ten episodes.
export function seasonTransfer(downloads: readonly DownloadSummary[], titleId: number | undefined, season: number) {
  if (titleId == null) return undefined;
  const group = groupDownloads(downloads.filter(d => d.title_id === titleId &&
    d.episodes.some(ep => ep.season === season)))[0];
  if (!group) return undefined;
  if (group.downloads.length === 1) return group.lead;
  return {
    ...group.lead,
    progress: downloadGroupProgress(group),
    bytes_per_sec: group.downloads.reduce((sum, d) => sum + d.bytes_per_sec, 0),
    eta_secs: null,
  };
}
