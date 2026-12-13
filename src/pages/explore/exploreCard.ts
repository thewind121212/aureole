import type { ExploreRadioItem, ExploreTitle } from "@/api";
import { paths } from "@/app/paths";
import type { MediaCardData } from "@/components/media/cardModels";

export function exploreKindLabel({ kind, animation }: ExploreTitle): string {
  if (animation === "anime") return "Anime";
  if (animation === "animation") return "Animation";
  if (kind === "show") return "TV Show";
  return "Movie";
}

/** Converts an Explore title into the exact MediaCardData used by Movies & TV Shows (without progress or match %). */
export function exploreToMediaCard(
  item: ExploreTitle,
  options: { actionLabel?: string; reasons?: string[] } = {},
): MediaCardData {
  const meta = [
    item.year > 0 ? String(item.year) : "",
    item.season_count > 1 ? `${item.season_count} seasons` : "",
    item.countries[0]?.name ?? "",
  ].filter(Boolean);

  const peekParts = [
    ...(options.reasons ?? []),
    item.origin_name && item.origin_name !== item.name ? item.origin_name : "",
  ].filter(Boolean);

  return {
    id: item.slug,
    explore: item,
    to: paths.exploreRadio(item.slug),
    playTo: paths.exploreRadio(item.slug),
    title: item.name,
    meta,
    kindLabel: exploreKindLabel(item),
    quality: null,
    score: item.rating > 0 ? item.rating : null,
    actionLabel: options.actionLabel ?? "Details",
    art: {
      seed: item.name,
      title: item.name,
      caption: item.year > 0 ? String(item.year) : undefined,
      src: item.poster,
    },
    genres: item.genres.slice(0, 3).map((g) => g.name),
    overview: peekParts.length > 0 ? peekParts.join(" · ") : null,
  };
}

export function radioToMediaCard(item: ExploreRadioItem): MediaCardData {
  return exploreToMediaCard(item, {
    actionLabel: "Details",
    reasons: item.reasons,
  });
}
