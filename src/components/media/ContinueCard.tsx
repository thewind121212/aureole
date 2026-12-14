import { Play, X } from "lucide-react";
import { Link } from "react-router";
import { paths } from "@/app/paths";
import { IconButton } from "@/components/ui/IconButton";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { formatClock, formatDuration } from "@/lib/format";
import { showKey, headline, widePictureOf, type ContinueEntry } from "@/lib/library";
import { PosterArt } from "./PosterArt";
import styles from "./ContinueCard.module.scss";

interface ContinueCardProps {
  entry: ContinueEntry;
  onForget: (movieId: string) => void;
  busy?: boolean;
}

export function ContinueCard({ entry, onForget, busy = false }: ContinueCardProps) {
  const { item, progress, percent, remainingSecs } = entry;
  const title = headline(item);
  const detail =
    item.kind === "episode"
      ? `${item.episodeCode} · ${item.name}`
      : `${formatClock(progress.position_secs)} / ${formatClock(progress.duration_secs)}`;

  return (
    <article className={styles.card} aria-busy={busy}>
      <Link to={item.kind === "movie" ? paths.movie(item.id) : paths.show(showKey(item) ?? item.id)} className={styles.link} aria-label={title}>
        <div className={styles.artWrap}>
          <PosterArt ratio="wide" seed={title} src={widePictureOf(item)} />
          <ProgressBar className={styles.progress} value={percent} label={`${Math.round(percent)}% watched`} />
        </div>
        <div className={styles.info}>
          <h3 className={styles.title}>{title}</h3>
          <p className={styles.detail}>{detail}</p>
          <p className={styles.remaining}>{formatDuration(remainingSecs)} left</p>
        </div>
      </Link>
      <Link className={styles.resume} to={paths.watch(item.id)} aria-label={`Resume ${title}`}>
        <Play size={18} fill="currentColor" aria-hidden />
      </Link>
      <IconButton
        className={styles.forget}
        variant="scrim"
        size="sm"
        icon={X}
        label={`Remove ${title} from Continue watching`}
        disabled={busy}
        onClick={() => onForget(item.id)}
      />
    </article>
  );
}
