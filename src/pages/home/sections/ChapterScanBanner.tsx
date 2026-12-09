import { AudioWaveform, ChevronRight, PauseCircle } from "lucide-react";
import type { ChapterScanSnapshot } from "@/api";
import { paths } from "@/app/paths";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { cx } from "@/lib/cx";
import { plural } from "@/lib/format";
import {
  formatEpisodeCode,
  hasChapterScanActivity,
  overallScanProgress,
  stageLabel,
} from "@/pages/queue/chapterScan";
import styles from "./ChapterScanBanner.module.scss";

export function ChapterScanBanner({ scan }: { scan?: ChapterScanSnapshot | null }) {
  if (!hasChapterScanActivity(scan)) return null;

  const paused = scan.paused_for_playback || scan.phase === "paused";
  const overall = overallScanProgress(scan);
  const current = scan.active ?? scan.queue[0] ?? null;
  const currentPct = current ? Math.round(current.progress * 100) : 0;
  const remaining = scan.queue.length + (scan.active ? 1 : 0);

  return (
    <section className={cx(styles.banner, paused && styles.paused)} aria-label="Intro and credits scan progress">
      <div className={styles.head}>
        <div className={styles.titleRow}>
          <span className={styles.iconWrap} aria-hidden>
            {paused ? <PauseCircle /> : <AudioWaveform />}
          </span>
          <div className={styles.headingGroup}>
            <div className={styles.badges}>
              <h2 className={styles.title}>Intro &amp; Credits Scanner</h2>
              <Badge tone={paused ? "warning" : "glow"}>
                {paused ? "Paused · Watching" : "Scanning"}
              </Badge>
            </div>
            <p className={styles.subtitle}>
              {paused
                ? "Automatically paused while a movie or episode is playing so streaming stays smooth."
                : current
                  ? `${current.show} · ${formatEpisodeCode(current.season, current.episode)} · ${current.title} (${stageLabel(current.stage)}${scan.active ? ` · ${currentPct}%` : ""})`
                  : "Preparing episode queue…"}
            </p>
          </div>
        </div>

        <ButtonLink to={paths.activity} variant="secondary" size="sm">
          <span>View activity ({remaining})</span>
          <ChevronRight aria-hidden />
        </ButtonLink>
      </div>

      <div className={styles.progressBlock}>
        <ProgressBar
          value={overall}
          label="Overall chapter scan progress"
          className={cx(styles.bar, paused && styles.barPaused)}
        />
        <div className={styles.meta}>
          <span>
            {scan.completed_episodes} / {plural(scan.total_episodes, "episode")} · {Math.round(overall)}%
          </span>
          <span>
            {plural(scan.detected_intros, "intro")} · {plural(scan.detected_credits, "credit")} found
          </span>
        </div>
      </div>
    </section>
  );
}
