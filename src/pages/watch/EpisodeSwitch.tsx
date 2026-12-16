import { useLabel } from "@/app/Language";
import { Metadata } from "@/app/Metadata";
import type { CSSProperties, SyntheticEvent } from "react";
import { Play } from "lucide-react";
import type { ProgressResponse } from "@/api";
import { PosterArt } from "@/components/media/PosterArt";
import { cx } from "@/lib/cx";
import { formatClock, formatDuration } from "@/lib/format";
import { CONTINUE_MIN_SECS, watchedPercent, widePictureOf, type LibraryItem } from "@/lib/library";
import styles from "./EpisodeSwitch.module.scss";

/** How long the card waits for an answer before it goes away by itself. */
export const SWITCH_PROMPT_MS = 8_000;

interface EpisodeSwitchProps {
  episode: LibraryItem;
  showName: string;
  progress: ProgressResponse | undefined;
  onConfirm: () => void;
  onCancel: () => void;
  /** Inside a sheet on a small player, which brings its own title and close button. */
  inSheet?: boolean;
}

// Clicks on the card must not reach the player, where they would pause or
// toggle fullscreen.
const keep = (e: SyntheticEvent) => e.stopPropagation();

/**
 * Asks before switching to another episode, with the episode's picture. Only
 * the play button switches; cancel, or the bar running out, keeps watching.
 * The bar stops while the mouse is on the card.
 */
export function EpisodeSwitch(props: EpisodeSwitchProps) {
  if (props.inSheet) return <SwitchCard {...props} />;
  // Over the player, a click beside the card is a no.
  return (
    <div className={styles.layer} onClick={props.onCancel} onPointerUp={keep} onDoubleClick={keep}>
      <SwitchCard {...props} />
    </div>
  );
}

function SwitchCard({ episode, showName, progress, onConfirm, onCancel, inSheet = false }: EpisodeSwitchProps) {
  const local = useLabel();
  const code = episode.episodeCode ?? episode.name;
  const resumeAt =
    progress && !progress.finished && progress.position_secs >= CONTINUE_MIN_SECS ? progress.position_secs : null;
  const pct = resumeAt !== null && progress ? watchedPercent(progress) : progress?.finished ? 100 : 0;

  return (
    <div
      className={cx(styles.card, inSheet && styles.inSheet)}
      role={inSheet ? undefined : "dialog"}
      aria-label={inSheet ? undefined : `${local("Switch to")} ${code}`}
      style={{ "--switch-ms": `${SWITCH_PROMPT_MS}ms` } as CSSProperties}
      onClick={keep}
      onPointerUp={keep}
      onDoubleClick={keep}
    >
      <div className={styles.art}>
        <PosterArt ratio="wide" seed={`${showName}-${code}`} src={widePictureOf(episode)} eager className={styles.picture} />
        {!inSheet && <span className={styles.eyebrow}>{local("Switch episode")}</span>}
        {pct > 0 && (
          <span className={styles.watched}>
            <span className={cx(styles.watchedFill, progress?.finished && styles.watchedDone)} style={{ width: `${Math.round(pct)}%` }} />
          </span>
        )}
      </div>

      <div className={styles.body}>
        <p className={styles.meta}>
          <span className={styles.code}>{code}</span>
          {episode.runtimeMins ? <span>{formatDuration(episode.runtimeMins * 60)}</span> : null}
          {progress?.finished && <span>{local("Watched")}</span>}
        </p>
        <h3 className={styles.title}><Metadata text={episode.name}/></h3>
        {episode.overview && <p className={styles.brief}><Metadata text={episode.overview}/></p>}

        <div className={styles.actions}>
          <button type="button" className={styles.play} onClick={onConfirm} autoFocus>
            <Play aria-hidden />
            {resumeAt !== null ? `${local("Resume from")} ${formatClock(resumeAt)}` : local("Play episode")}
          </button>
          <button type="button" className={styles.cancel} onClick={onCancel}>
            {local("Cancel")}
          </button>
        </div>
      </div>

      <span className={styles.timer} aria-hidden onAnimationEnd={onCancel} />
    </div>
  );
}
