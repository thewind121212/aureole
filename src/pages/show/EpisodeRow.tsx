import { Check, Play } from "lucide-react";
import { Link } from "react-router";
import type { ProgressResponse } from "@/api";
import { paths } from "@/app/paths";
import { PosterArt } from "@/components/media/PosterArt";
import { Badge } from "@/components/ui/Badge";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { formatDuration } from "@/lib/format";
import { CONTINUE_MIN_SECS, watchedPercent, type LibraryItem } from "@/lib/library";
import styles from "./EpisodeRow.module.scss";

const airDateFormat = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" });

/** One episode: its still, number, name, air date, length and how much was watched. */
export function EpisodeRow({ episode, progress }: { episode: LibraryItem; progress?: ProgressResponse }) {
  const started = progress && !progress.finished && progress.position_secs >= CONTINUE_MIN_SECS;
  const meta = [
    episode.airDate ? airDateFormat.format(new Date(`${episode.airDate}T00:00:00`)) : null,
    episode.runtimeMins ? formatDuration(episode.runtimeMins * 60) : null,
    started ? `${formatDuration(progress.duration_secs - progress.position_secs)} left` : null,
  ].filter(Boolean);

  return (
    <Link to={paths.watch(episode.id)} className={styles.row} aria-label={`Play ${episode.episodeCode}: ${episode.name}`}>
      <div className={styles.still}>
        <PosterArt ratio="wide" seed={episode.show ?? episode.name} caption={episode.episodeCode ?? undefined} src={episode.still} />
        <span aria-hidden className={styles.play}>
          <Play />
        </span>
        {started && <ProgressBar className={styles.progress} value={watchedPercent(progress)} label="Watched" />}
      </div>
      <div className={styles.text}>
        <p className={styles.heading}>
          <span className={styles.number}>{episode.episode}.</span>
          <span className={styles.name}>{episode.name}</span>
        </p>
        <p className={styles.meta}>
          {meta.map((part) => (
            <span key={part}>{part}</span>
          ))}
        </p>
        {episode.overview && <p className={styles.overview}>{episode.overview}</p>}
      </div>
      <div className={styles.badges}>
        {progress?.finished && (
          <Badge tone="success" icon={Check}>
            Watched
          </Badge>
        )}
        {episode.quality && <Badge tone={episode.quality === "4K" ? "glow" : "neutral"}>{episode.quality}</Badge>}
      </div>
    </Link>
  );
}
