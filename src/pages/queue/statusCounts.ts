import type { ActivityResponse } from "@/api";
import { remainingScanCount, remainingTranslateCount } from "./chapterScan";

export function statusCounts(activity: ActivityResponse | null) {
  const direct = activity?.explore_downloads;
  const downloads = (activity?.downloads.length ?? 0) + (direct?.active ? 1 : 0) + (direct?.queued.length ?? 0);
  const translations = remainingTranslateCount(activity?.subtitle_translate);
  const scans = remainingScanCount(activity?.chapter_scan);
  return { downloads, translations, scans, total: downloads + translations + scans };
}
