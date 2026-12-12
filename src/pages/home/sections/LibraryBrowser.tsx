import { useState } from "react";
import type { MediaId, ProgressResponse } from "@/api";
import { itemCard } from "@/components/media/cardModels";
import { DownloadingPosterCard } from "@/components/media/DownloadingPosterCard";
import { MediaCard } from "@/components/media/MediaCard";
import { MediaRail } from "@/components/media/MediaRail";
import { ChoiceGroup, type Choice } from "@/components/ui/ChoiceGroup";
import { countByQuality, QUALITIES, type DownloadGroup, type LibraryItem, type Quality } from "@/lib/library";
import { LIBRARY_SECTION_ID } from "../sectionIds";
import styles from "./LibraryBrowser.module.scss";

type Kind = LibraryItem["kind"];
type QualityFilter = "all" | Quality;

const kindLabels: Record<Kind, string> = { movie: "Movies", episode: "Episodes" };

interface LibraryBrowserProps {
  items: readonly LibraryItem[];
  progressById: ReadonlyMap<MediaId, ProgressResponse>;
  downloadingMovies?: readonly DownloadGroup[];
}

/** The whole library, narrowed by type and by the quality in the file name. */
export function LibraryBrowser({ items, progressById, downloadingMovies = [] }: LibraryBrowserProps) {
  const [pickedKind, setPickedKind] = useState<Kind>("movie");
  const [picked, setPicked] = useState<QualityFilter>("all");

  // A library of only episodes (or only movies) gets no switch and starts on what it has.
  const kinds: Choice<Kind>[] = (["movie", "episode"] as const)
    .map((value) => ({ value, label: kindLabels[value], count: items.filter((i) => i.kind === value).length }))
    .filter((choice) => choice.count > 0);
  const kind = kinds.some((choice) => choice.value === pickedKind) ? pickedKind : (kinds[0]?.value ?? "movie");

  const ofKind = items.filter((item) => item.kind === kind);
  const counts = countByQuality(ofKind);
  // A quality the other type does not have falls back to All.
  const quality: QualityFilter = picked !== "all" && !counts.has(picked) ? "all" : picked;
  const visible = quality === "all" ? ofKind : ofKind.filter((item) => item.quality === quality);
  const inlineDownloads = kind === "movie" && quality === "all" ? downloadingMovies : [];

  const qualities: Choice<QualityFilter>[] = [
    { value: "all", label: "All", count: ofKind.length },
    ...QUALITIES.filter((q) => counts.has(q)).map((q) => ({ value: q, label: q, count: counts.get(q) })),
  ];

  return (
    <MediaRail
      id={LIBRARY_SECTION_ID}
      title="Your library"
      subtitle="Everything on your server, by type and quality."
      total={visible.length + inlineDownloads.length}
      resetKey={`${kind}:${quality}`}
      actions={
        kinds.length > 1 && (
          <ChoiceGroup variant="segmented" label="Type" choices={kinds} value={kind} onChange={setPickedKind} />
        )
      }
      toolbar={
        <ChoiceGroup
          className={styles.qualities}
          label="Quality"
          choices={qualities}
          value={quality}
          onChange={setPicked}
        />
      }
    >
      {visible.map((item) => (
        <MediaCard key={`${kind}:${quality}:${item.id}`} data={itemCard(item, progressById.get(item.id))} size="lg" />
      ))}
      {inlineDownloads.map((group) => (
        <DownloadingPosterCard key={`dl-${group.titleId}`} group={group} />
      ))}
    </MediaRail>
  );
}
