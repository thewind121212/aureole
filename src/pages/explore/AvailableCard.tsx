import type { ComponentProps } from "react";
import { MediaCard } from "@/components/media/MediaCard";
import { useSearchLibrary } from "@/pages/search/SearchLibrary";
export function ExploreCard({ data, ...props }: ComponentProps<typeof MediaCard>) {
  const { lookup, cards } = useSearchLibrary();
  const match = data.explore ? lookup(data.explore)?.card : data;
  const current = match && (cards.get(match.to) ?? match);
  if (!current) return <MediaCard data={data} {...props} />;
  const resolved = current.inLibrary ? {
    ...current, fresh: data.fresh, art: current.art.src ? current.art : data.art,
    score: current.score ?? data.score,
  } : {
    ...data, downloading: current.downloading, progress: current.progress, progressLabel: current.progressLabel,
  };
  return <MediaCard data={resolved} {...props} />;
}
