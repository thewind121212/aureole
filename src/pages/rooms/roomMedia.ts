import type { LibraryItem, Quality, ShowGroup } from "@/lib/library";
import { normalizeSearch } from "../../lib/search.ts";

const QUALITY_RANK: readonly Quality[] = ["4K", "1080p", "720p", "480p"];

export type RoomMediaFormat = "all" | "movie" | "show";

export type RoomCatalogEntry =
  | { kind: "item"; id: string; title: string; item: LibraryItem }
  | { kind: "show"; id: string; title: string; show: ShowGroup };

export function indexRoomMedia(items: readonly LibraryItem[]) {
  return items.map((item) => ({
    item,
    text: normalizeSearch(
      [
        item.show,
        item.name,
        item.title?.source_name,
        item.title?.name_vi,
        item.episodeCode,
        item.year,
        item.quality,
      ].join(" "),
    ),
  }));
}

export function searchRoomMedia(index: ReturnType<typeof indexRoomMedia>, query: string) {
  const normalized = normalizeSearch(query);
  if (!normalized) return index;
  // Match “tập 7” exactly, even when the show also has episodes 17 and 70.
  const episode = /\b(?:tap|episode) (\d+)\b/.exec(normalized);
  const words = normalized
    .replace(episode?.[0] ?? "", "")
    .split(" ")
    .filter(Boolean);
  return index.filter(
    ({ text, item }) =>
      (!episode || item.episode === Number(episode[1])) && words.every((word) => text.includes(word)),
  );
}

function showKeyOf(item: LibraryItem): string {
  if (item.title) return String(item.title.id);
  return item.show ? item.show.toLowerCase() : item.id;
}

function bestQualityOf(items: readonly LibraryItem[]): Quality | null {
  let best: Quality | null = null;
  for (const item of items) {
    if (
      item.quality &&
      (best === null || QUALITY_RANK.indexOf(item.quality) < QUALITY_RANK.indexOf(best))
    ) {
      best = item.quality;
    }
  }
  return best;
}

function groupRoomShows(items: readonly LibraryItem[]): ShowGroup[] {
  const groups = new Map<string, LibraryItem[]>();
  for (const item of items) {
    if (item.kind !== "episode") continue;
    const key = showKeyOf(item);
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
        name: sorted[0]?.show ?? sorted[0]?.name ?? "",
        episodes: sorted,
        seasons: [...new Set(sorted.map((ep) => ep.season ?? 0))],
        quality: bestQualityOf(sorted),
        sizeBytes: sorted.reduce((sum, ep) => sum + (ep.sizeBytes ?? 0), 0),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }));
}

export interface RoomCatalog {
  movieCount: number;
  showCount: number;
  showsByKey: ReadonlyMap<string, ShowGroup>;
  movies: ReturnType<typeof indexRoomMedia>;
  shows: readonly {
    show: ShowGroup;
    showText: string;
    episodes: ReturnType<typeof indexRoomMedia>;
  }[];
}

export function buildRoomCatalog(items: readonly LibraryItem[]): RoomCatalog {
  const movieItems = items
    .filter((item) => item.kind === "movie")
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }));
  const groupedShows = groupRoomShows(items);
  const showsByKey = new Map(groupedShows.map((show) => [show.key, show]));
  const shows = groupedShows.map((show) => ({
    show,
    showText: normalizeSearch(
      [
        show.name,
        show.title?.source_name,
        show.title?.name_vi,
        show.title?.year ?? show.episodes[0]?.year,
        show.quality,
      ].join(" "),
    ),
    episodes: indexRoomMedia(show.episodes),
  }));

  return {
    movieCount: movieItems.length,
    showCount: groupedShows.length,
    showsByKey,
    movies: indexRoomMedia(movieItems),
    shows,
  };
}

export function filterRoomCatalog(
  catalog: RoomCatalog,
  query: string,
  format: RoomMediaFormat = "all",
): RoomCatalogEntry[] {
  const normalized = normalizeSearch(query);
  const entries: RoomCatalogEntry[] = [];

  if (!normalized) {
    if (format !== "show") {
      for (const { item } of catalog.movies) {
        entries.push({ kind: "item", id: item.id, title: item.show ?? item.name, item });
      }
    }
    if (format !== "movie") {
      for (const { show } of catalog.shows) {
        entries.push({ kind: "show", id: `show:${show.key}`, title: show.name, show });
      }
    }
    return entries.sort((a, b) =>
      a.title.localeCompare(b.title, undefined, { sensitivity: "base", numeric: true }),
    );
  }

  const explicitEpisode = /\b(?:s\d{1,3}e\d{1,4}|e\d{1,4}|(?:tap|episode|ep) \d+)\b/.test(normalized);
  const episodeNumber = /\b(?:tap|episode) (\d+)\b/.exec(normalized);
  const words = normalized
    .replace(episodeNumber?.[0] ?? "", "")
    .split(" ")
    .filter(Boolean);

  if (format !== "show") {
    for (const { item } of searchRoomMedia(catalog.movies, query)) {
      entries.push({ kind: "item", id: item.id, title: item.show ?? item.name, item });
    }
  }

  if (format !== "movie") {
    for (const entry of catalog.shows) {
      const showDirect =
        !explicitEpisode && words.length > 0 && words.every((word) => entry.showText.includes(word));
      if (showDirect) {
        entries.push({
          kind: "show",
          id: `show:${entry.show.key}`,
          title: entry.show.name,
          show: entry.show,
        });
        continue;
      }
      for (const { item } of searchRoomMedia(entry.episodes, query)) {
        entries.push({ kind: "item", id: item.id, title: item.show ?? item.name, item });
      }
    }
  }

  return entries.sort((a, b) =>
    a.title.localeCompare(b.title, undefined, { sensitivity: "base", numeric: true }),
  );
}

export function suggestedRoomName(item: LibraryItem | undefined, vi: boolean) {
  if (!item) return vi ? "Tối xem phim" : "Movie Night";
  const title = [item.show ?? item.name, item.episodeCode].filter(Boolean).join(" ");
  const name = vi ? `Cùng xem ${title}` : `${title} Watch Party`;
  return Array.from(name).slice(0, 80).join("");
}
