import { EpisodeDownload } from "@/components/media/SeasonDownload";
import { useLanguage } from "@/app/Language";
import { Metadata } from "@/app/Metadata";
import { ArrowDownToLine, AudioLines, Check, Clock, Languages, Play } from "lucide-react";
import { Link } from "react-router";
import type { ProgressResponse, TranslateJobSnapshot } from "@/api";
import { watchPath } from "@/app/paths";
import { PosterArt } from "@/components/media/PosterArt";
import { Badge } from "@/components/ui/Badge";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { cx } from "@/lib/cx";
import { formatDuration, formatReleaseDate } from "@/lib/format";
import {
  CONTINUE_MIN_SECS,
  downloadLabel,
  downloadTimeLeft,
  downloadTone,
  episodeCode,
  watchedPercent,
  type LibraryItem,
  type PendingEpisode,
} from "@/lib/library";
import styles from "./EpisodeRow.module.scss";

const airDateFormat = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" });

interface EpisodeRowProps {
  episode: LibraryItem;
  progress?: ProgressResponse;
  /** The episode playing on this page right now. */
  current?: boolean;
  /** Swap the address instead of adding one, so Back leaves the player. */
  replace?: boolean;
  /** Live Vietnamese subtitle translation status badge for this episode (when active). */
  translateJob?: TranslateJobSnapshot | null;
}

/** One episode: its still, number, name, air date, length and how much was watched. */
export function EpisodeRow({
  episode,
  progress,
  current = false,
  replace = false,
  translateJob = null,
}: EpisodeRowProps) {
  const vi = useLanguage().language === "vi";
  const started = progress && !progress.finished && progress.position_secs >= CONTINUE_MIN_SECS;
  const remaining = started ? formatDuration(progress.duration_secs - progress.position_secs) : null;
  const meta = [
    episode.airDate ? airDateFormat.format(new Date(`${episode.airDate}T00:00:00`)) : null,
    episode.runtimeMins ? formatDuration(episode.runtimeMins * 60) : null,
    remaining && (vi ? `Còn ${remaining}` : `${remaining} left`),
  ].filter(Boolean);

  const content = (
    <>
      <div className={styles.still}>
        <PosterArt ratio="wide" seed={episode.show ?? episode.name} caption={episode.episodeCode ?? undefined} src={episode.still} />
        {started && <ProgressBar className={styles.progress} value={watchedPercent(progress)} label="Watched" />}
      </div>
      <div className={styles.text}>
        <p className={styles.heading}>
          <span className={styles.number}>{episode.episode}.</span>
          <span className={styles.name}><Metadata text={episode.name}/></span>
        </p>
        <p className={styles.meta}>
          {meta.map((part) => (
            <span key={part}>{part}</span>
          ))}
        </p>
        {episode.overview && <p className={styles.overview}><Metadata text={episode.overview}/></p>}
      </div>
      <div className={styles.badges}>
        {!episode.explore && !current && !progress?.finished && (
          <Badge tone="accent" icon={Play}>
            {started ? Math.floor(watchedPercent(progress)) + "%" : vi ? "Phát" : "Play"}
          </Badge>
        )}
        {current && (
          <Badge tone="accent" icon={AudioLines}>
            {vi ? "Đang phát" : "Playing now"}
          </Badge>
        )}
        {!current && progress?.finished && (
          <Badge tone="success" icon={Check}>
            {vi ? "Đã xem" : "Watched"}
          </Badge>
        )}
        {translateJob &&
        (translateJob.status === "queued" ||
          translateJob.status === "extracting" ||
          translateJob.status === "running") ? (
          <Badge tone="glow" icon={Languages}>
            {translateJob.status === "queued" ? "VI queued" : `VI ${Math.round(translateJob.progress * 100)}%`}
          </Badge>
        ) : translateJob?.status === "done" ? (
          <Badge tone="success" icon={Languages}>
            VI ready
          </Badge>
        ) : null}
        {episode.explore && <EpisodeDownload slug={episode.explore.slug} index={episode.explore.index}
          season={episode.season!} episode={episode.episode!} holyUrl={episode.title?.holyarrs_url} titleId={episode.title?.id} />}
        {episode.quality && <Badge tone={episode.quality === "4K" ? "glow" : "neutral"}>{episode.quality}</Badge>}
      </div>
    </>
  );
  if (episode.explore) return <div className={styles.row}>{content}</div>;
  return (
    <Link to={watchPath(episode)} replace={replace} className={cx(styles.row, current && styles.current)}
      aria-label={current ? `Playing now: ${episode.episodeCode}: ${episode.name}` : `Play ${episode.episodeCode}: ${episode.name}`}
      aria-current={current ? "true" : undefined}>
      {content}
    </Link>
  );
}

/**
 * An episode that is not on the server yet: downloading now, with how far it
 * is, or announced, with when it airs. It cannot be played, so it is not a link.
 */
export function PendingEpisodeRow({
  episode,
  showName,
  fallbackBackdrop,
}: {
  episode: PendingEpisode;
  showName: string;
  fallbackBackdrop?: string | null;
}) {
  const vi = useLanguage().language === "vi";
  const code = episodeCode(episode.season, episode.episode);
  const { status } = episode;
  const download = status.kind === "download" ? status.download : null;
  const timeLeft = download ? downloadTimeLeft(download, vi) : null;
  const meta = [
    episode.airDate ? formatReleaseDate(episode.airDate) : null,
    episode.runtimeMins ? formatDuration(episode.runtimeMins * 60) : null,
    timeLeft,
  ].filter(Boolean);
  const label = download ? downloadLabel(download, vi) : status.kind === "upcoming" ? status.countdown : vi ? "Chưa có" : "Unavailable";

  return (
    <div
      className={cx(styles.row, styles.pendingRow, download ? styles.downloadingRow : styles.upcomingRow)}
      aria-disabled="true"
      aria-label={`${code}: ${episode.name}, ${label}`}
    >
      <div className={cx(styles.still, styles.pendingStill)}>
        <PosterArt ratio="wide" seed={`${showName}-${code}`} caption={code} src={episode.still ?? fallbackBackdrop} />
        <span aria-hidden className={styles.pendingOverlay}>
          {download ? <ArrowDownToLine /> : <Clock />}
        </span>
        {download && (
          <ProgressBar
            className={cx(styles.progress, styles.downloadProgress, styles[`tone-${downloadTone(download)}`])}
            value={download.progress * 100}
            label={label}
          />
        )}
      </div>
      <div className={styles.text}>
        <p className={styles.heading}>
          <span className={styles.number}>{episode.episode}.</span>
          <span className={styles.name}><Metadata text={episode.name}/></span>
        </p>
        <p className={styles.meta}>
          {meta.map((part) => (
            <span key={part}>{part}</span>
          ))}
        </p>
        {episode.overview && <p className={styles.overview}><Metadata text={episode.overview}/></p>}
      </div>
      <div className={styles.badges}>
        {download ? (
          <Badge tone={downloadTone(download) === "stuck" ? "warning" : "accent"} icon={ArrowDownToLine}>
            {label}
          </Badge>
        ) : (
          <Badge tone="glow" icon={Clock}>
            {label}
          </Badge>
        )}
      </div>
    </div>
  );
}
