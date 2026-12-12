import type { ComponentProps } from "react";
import { MediaCard } from "@/components/media/MediaCard";
import { useSearchLibrary } from "@/pages/search/SearchLibrary";
export function ExploreCard({ data, ...props }: ComponentProps<typeof MediaCard>) {
  const { lookup } = useSearchLibrary();
  const match = data.explore && lookup(data.explore)?.card;
  if (!match) return <MediaCard data={data} {...props} />;
  const available = match.downloading
    ? { downloading: match.downloading }
    : { inLibrary: true, to: match.playTo ?? match.to, actionLabel: match.actionLabel };
  return <MediaCard data={{ ...data, ...available }} {...props} />;
}
