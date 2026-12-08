import type { ProgressResponse } from "@/api";
import { paths } from "@/app/paths";
import { formatBytes, formatClock, plural } from "@/lib/format";
import {
  CONTINUE_MIN_SECS,
  headline,
  posterOf,
  watchedPercent,
  type LibraryItem,
  type Quality,
  type ShowGroup,
} from "@/lib/library";

/** Everything a MediaCard shows. Built here so every page words cards alike. */
export interface MediaCardData {
  id: string;
  to: string;
  title: string;
  meta: string[];
  kindLabel: string;
  quality: Quality | null;
  actionLabel: string;
  art: { seed: string; title: string; caption?: string; src?: string | null };
  /** Percent watched, when there is something to resume. */
  progress?: number;
}

export function itemCard(item: LibraryItem, progress?: ProgressResponse): MediaCardData {
  const resumable = progress && !progress.finished && progress.position_secs >= CONTINUE_MIN_SECS;
  const title = headline(item);
  const meta =
    item.kind === "episode"
      ? [item.episodeCode ?? "", item.name]
      : [item.year ? String(item.year) : "", formatBytes(item.sizeBytes)];

  return {
    id: item.id,
    to: item.kind === "movie" ? paths.movie(item.id) : paths.watch(item.id),
    title,
    meta: meta.filter(Boolean),
    kindLabel: item.kind === "episode" ? "Episode" : "Movie",
    quality: item.quality,
    actionLabel:
      item.kind === "movie"
        ? resumable
          ? `Resume at ${formatClock(progress.position_secs)}`
          : "Details"
        : resumable
          ? `Resume at ${formatClock(progress.position_secs)}`
          : "Play",
    art: { seed: title, title, caption: item.episodeCode ?? item.year?.toString(), src: posterOf(item) },
    progress: resumable ? watchedPercent(progress) : undefined,
  };
}

export function showCard(show: ShowGroup): MediaCardData {
  const seasons = show.seasons.length;
  const first = show.seasons[0];
  const last = show.seasons.at(-1);
  return {
    id: `show:${show.key}`,
    to: paths.show(show.key),
    title: show.name,
    meta: [plural(show.episodes.length, "episode"), plural(seasons, "season")],
    kindLabel: "TV Show",
    quality: show.quality,
    actionLabel: "Episodes",
    art: {
      seed: show.name,
      title: show.name,
      caption: seasons > 1 ? `Seasons ${first}–${last}` : `Season ${first}`,
      src: show.title?.poster_url,
    },
  };
}
