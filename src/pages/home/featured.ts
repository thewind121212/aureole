import type { ContinueEntry, LibraryItem } from "@/lib/library";

export interface Featured {
  item: LibraryItem;
  /** Set when the hero offers to resume. */
  entry?: ContinueEntry;
}

/** The latest thing in progress, else the first 4K movie, else anything. */
export function pickFeatured(items: readonly LibraryItem[], continueEntries: readonly ContinueEntry[]): Featured | null {
  const [latest] = continueEntries;
  if (latest) return { item: latest.item, entry: latest };
  const item = items.find((i) => i.kind === "movie" && i.quality === "4K") ?? items[0];
  return item ? { item } : null;
}
