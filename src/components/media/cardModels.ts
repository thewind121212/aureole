import type { MediaId, ProgressResponse } from "@/api";
import { paths } from "@/app/paths";
import { formatBytes, formatClock, formatDuration, plural } from "@/lib/format";
import {
  CONTINUE_MIN_SECS,
  headline,
  nextUp,
  posterOf,
  watchedPercent,
  type LibraryItem,
  type Quality,
  type ShowGroup,
} from "@/lib/library";

/** Everything a MediaCard shows. Built here so every page words cards alike. */
export interface MediaCardData {
  explore?: import("@/api").ExploreTitle;
  inLibrary?: boolean;
  id: string;
  to: string;
  /** Direct playback route, when different from `to`. */
  playTo?: string;
  title: string;
  meta: string[];
  kindLabel: string;
  quality: Quality | null;
  score?: number | null;
  actionLabel: string;
  art: { seed: string; title: string; caption?: string; src?: string | null };
  /** Percent watched (0–100), for an in-progress movie or partially watched show. */
  progress?: number;
  /** Human summary of watch progress, e.g. "42% · 54m left" or "3 / 10 eps". */
  progressLabel?: string;
  /** True when the movie or every episode in the show is finished. */
  watched?: boolean;
  /** Set while more of a title already in the library is downloading: "S01E05", "3 eps". */
  downloading?: { label: string; detail: string };
  /** Set on a title that is new to Explore: "NEW", or "EP 4" for a show's new episode. */
  fresh?: { label: string; detail: string };
  genres?: string[];
  overview?: string | null;
}

export interface ShowProgressStats {
  finishedCount: number;
  totalCount: number;
  inProgress: boolean;
  completed: boolean;
  percent: number;
  latestUpdatedAt: number;
  upNext: ReturnType<typeof nextUp>;
}

export function showProgressStats(
  show: ShowGroup,
  progressById?: ReadonlyMap<MediaId, ProgressResponse>,
): ShowProgressStats {
  const totalCount = show.episodes.length;
  if (!progressById || totalCount === 0) {
    return {
      finishedCount: 0,
      totalCount,
      inProgress: false,
      completed: false,
      percent: 0,
      latestUpdatedAt: 0,
      upNext: show.episodes[0] ? { item: show.episodes[0], resume: false } : null,
    };
  }
  let finishedCount = 0;
  let partialRatio = 0;
  let latestUpdatedAt = 0;
  let anyStarted = false;
  for (const ep of show.episodes) {
    const p = progressById.get(ep.id);
    if (!p) continue;
    if (p.updated_at > latestUpdatedAt) latestUpdatedAt = p.updated_at;
    if (p.finished) {
      finishedCount += 1;
    } else if (p.position_secs >= CONTINUE_MIN_SECS) {
      anyStarted = true;
      partialRatio += watchedPercent(p) / 100;
    }
  }
  const completed = finishedCount === totalCount;
  const inProgress = !completed && (finishedCount > 0 || anyStarted);
  const percent = Math.min(100, Math.max(0, ((finishedCount + partialRatio) / totalCount) * 100));
  return {
    finishedCount,
    totalCount,
    inProgress,
    completed,
    percent,
    latestUpdatedAt,
    upNext: nextUp(show.episodes, progressById),
  };
}

export function itemCard(item: LibraryItem, progress?: ProgressResponse): MediaCardData {
  const resumable = Boolean(progress && !progress.finished && progress.position_secs >= CONTINUE_MIN_SECS);
  const watched = Boolean(progress?.finished);
  const title = headline(item);
  const meta =
    item.kind === "episode"
      ? [item.episodeCode ?? "", item.name]
      : [
          item.year ? String(item.year) : "",
          item.runtimeMins ? formatDuration(item.runtimeMins * 60) : formatBytes(item.sizeBytes),
        ];

  let progressLabel: string | undefined;
  let pct: number | undefined;
  if (resumable && progress) {
    pct = watchedPercent(progress);
    const left = Math.max(0, progress.duration_secs - progress.position_secs);
    progressLabel = `${Math.round(pct)}% · ${formatDuration(left)} left`;
  } else if (watched) {
    progressLabel = "Watched";
  }

  return {
    id: item.id,
    to: item.kind === "movie" ? paths.movie(item.id) : paths.watch(item.id),
    playTo: paths.watch(item.id),
    title,
    meta: meta.filter(Boolean),
    kindLabel: item.kind === "episode" ? "Episode" : "Movie",
    quality: item.quality,
    score: item.title?.score ?? null,
    actionLabel:
      item.kind === "movie"
        ? resumable && progress
          ? `Resume ${formatClock(progress.position_secs)}`
          : "Details"
        : resumable && progress
          ? `Resume ${formatClock(progress.position_secs)}`
          : "Play",
    art: { seed: title, title, caption: item.episodeCode ?? item.year?.toString(), src: posterOf(item) },
    progress: pct,
    progressLabel,
    watched,
    genres: item.title?.genres.slice(0, 2),
    overview: item.overview ?? item.title?.overview ?? null,
  };
}

export function showCard(
  show: ShowGroup,
  progressById?: ReadonlyMap<MediaId, ProgressResponse>,
): MediaCardData {
  const seasons = show.seasons.length;
  const first = show.seasons[0];
  const last = show.seasons.at(-1);
  const stats = showProgressStats(show, progressById);

  let progressLabel: string | undefined;
  let progress: number | undefined;
  if (stats.completed) {
    progressLabel = `All ${plural(stats.totalCount, "ep")} watched`;
  } else if (stats.inProgress) {
    progress = stats.percent;
    progressLabel = stats.upNext?.resume
      ? `Resume ${stats.upNext.item.episodeCode} · ${stats.finishedCount}/${stats.totalCount} eps`
      : `${stats.finishedCount} / ${stats.totalCount} eps watched`;
  }

  return {
    id: `show:${show.key}`,
    to: paths.show(show.key),
    playTo: stats.upNext ? paths.watch(stats.upNext.item.id) : undefined,
    title: show.name,
    meta: [plural(show.episodes.length, "episode"), plural(seasons, "season")],
    kindLabel: "TV Show",
    quality: show.quality,
    score: show.title?.score ?? null,
    actionLabel: stats.upNext?.resume ? `Resume ${stats.upNext.item.episodeCode}` : "Episodes",
    art: {
      seed: show.name,
      title: show.name,
      caption: seasons > 1 ? `Seasons ${first}–${last}` : `Season ${first}`,
      src: show.title?.poster_url,
    },
    progress,
    progressLabel,
    watched: stats.completed,
    genres: show.title?.genres.slice(0, 2),
    overview: show.title?.overview ?? null,
  };
}
