import type {
  ChapterScanItem,
  ChapterScanSnapshot,
  SubtitleTrackResponse,
  SubtitleTranslateSnapshot,
  TranslateJobSnapshot,
} from "@/api";

export function formatEpisodeCode(season: number, episode: number): string {
  return `S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}`;
}

export function stageLabel(stage: string): string {
  switch (stage) {
    case "probing":
      return "Reading media tracks";
    case "intro":
      return "Analyzing intro audio";
    case "credits":
      return "Analyzing end credits";
    case "matching":
      return "Matching season chapters";
    case "paused":
      return "Paused while playback is active";
    case "queued":
      return "Queued";
    default:
      return stage;
  }
}

export function hasChapterScanActivity(scan?: ChapterScanSnapshot | null): scan is ChapterScanSnapshot {
  if (!scan) return false;
  return scan.phase !== "idle" || scan.active !== null || scan.queue.length > 0;
}

export function overallScanProgress(scan: ChapterScanSnapshot): number {
  if (scan.total_episodes <= 0) return 0;
  const activeFrac = scan.active ? Math.min(1, Math.max(0, scan.active.progress)) : 0;
  return Math.min(100, ((scan.completed_episodes + activeFrac) / scan.total_episodes) * 100);
}

export function remainingScanCount(scan?: ChapterScanSnapshot | null): number {
  if (!scan) return 0;
  return scan.queue.length + (scan.active ? 1 : 0);
}

export function episodeKey(item: ChapterScanItem): string {
  return `${item.show}-${item.season}-${item.episode}-${item.title}`;
}

export function remainingTranslateCount(translate?: SubtitleTranslateSnapshot | null): number {
  if (!translate) return 0;
  return translate.queue.length + (translate.active ? 1 : 0);
}

// A completed job stays in the activity feed. Only switch for a translation
// requested or seen in progress in this tab, once, even across navigation.
const pendingTranslations = new Map<string, string>();

export function rememberTranslation(job: TranslateJobSnapshot): void {
  pendingTranslations.set(job.movie_id, job.job_id);
  try {
    sessionStorage.setItem(`aureole.translation.${job.movie_id}`, job.job_id);
  } catch {
    // The in-memory entry still works when storage is unavailable.
  }
}

export function consumeTranslation(job: TranslateJobSnapshot): boolean {
  const key = `aureole.translation.${job.movie_id}`;
  let pending = pendingTranslations.get(job.movie_id);
  try {
    pending ??= sessionStorage.getItem(key) ?? undefined;
    if (pending === job.job_id) sessionStorage.removeItem(key);
  } catch {
    // Storage is optional.
  }
  if (pending !== job.job_id) return false;
  pendingTranslations.delete(job.movie_id);
  return job.status === "done";
}

export function findTranslateJob(
  translate: SubtitleTranslateSnapshot | null | undefined,
  movieId: string,
): TranslateJobSnapshot | null {
  if (!translate) return null;
  if (translate.active?.movie_id === movieId) return translate.active;
  const queued = translate.queue.find((j) => j.movie_id === movieId);
  if (queued) return queued;
  return translate.recent.find((j) => j.movie_id === movieId) ?? null;
}

export function translateStageLabel(stage: string, progressText?: string): string {
  const suffix = progressText ? ` (${progressText})` : "";
  switch (stage) {
    case "queued":
      return "Queued for translation";
    case "extracting":
      return "Extracting English subtitles";
    case "bible":
      return "Building Show Bible & pronouns";
    case "translate":
      return `Translating dialogue${suffix}`;
    case "polish":
      return `Polishing Vietnamese dialogue${suffix}`;
    case "done":
      return "Vietnamese subtitles ready";
    case "error":
      return "Translation failed";
    default:
      return `${stage}${suffix}`;
  }
}

export function hasVietnameseTrack(tracks: readonly SubtitleTrackResponse[]): boolean {
  return tracks.some((t) => {
    const lang = t.language?.trim().toLowerCase() ?? "";
    const label = t.label.toLowerCase();
    return lang === "vi" || lang === "vie" || lang.startsWith("vi-") || label.includes("vietnamese");
  });
}

export function hasEnglishTrack(tracks: readonly SubtitleTrackResponse[]): boolean {
  return tracks.some((t) => {
    if (!t.is_text) return false;
    const lang = t.language?.trim().toLowerCase() ?? "";
    const label = t.label.toLowerCase();
    return (
      lang === "en" ||
      lang === "eng" ||
      lang.startsWith("en-") ||
      lang.startsWith("en_") ||
      lang.startsWith("en.") ||
      label.includes("english")
    );
  });
}
