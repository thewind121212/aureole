import { ArrowRight, Check, Play, Star } from "lucide-react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { cx } from "@/lib/cx";
import type { MediaCardData } from "./cardModels";
import { PosterArt } from "./PosterArt";
import styles from "./MediaCard.module.scss";

interface MediaCardProps {
  data: MediaCardData;
  /** Larger card presentation for full Browse grids. */
  size?: "md" | "lg";
}

export function MediaCard({ data, size = "md" }: MediaCardProps) {
  const hasPeek = Boolean(data.overview || (data.genres && data.genres.length > 0));

  return (
    <article className={cx(styles.card, size === "lg" && styles.large)}>
      {/* The footer link is the main keyboard focus target; the poster is a large click target. */}
      <div className={styles.artWrap}>
        <Link to={data.to} className={styles.artLink} tabIndex={-1} aria-hidden>
          <PosterArt {...data.art} />
          <span className={styles.badges}>
            {data.score ? (
              <Badge surface="overlay" tone="warning" icon={Star}>
                {data.score.toFixed(1)}
              </Badge>
            ) : (
              <Badge surface="overlay">{data.kindLabel}</Badge>
            )}
            <span className={styles.rightBadges}>
              {data.watched && (
                <Badge surface="overlay" tone="success" icon={Check}>
                  Watched
                </Badge>
              )}
              {data.quality && (
                <Badge surface="overlay" tone={data.quality === "4K" ? "glow" : "neutral"}>
                  {data.quality}
                </Badge>
              )}
            </span>
          </span>

          {hasPeek && (
            <div className={styles.peek}>
              {data.genres && data.genres.length > 0 && (
                <div className={styles.peekGenres}>
                  {data.genres.map((g) => (
                    <span key={g}>{g}</span>
                  ))}
                </div>
              )}
              {data.overview && <p className={styles.peekText}>{data.overview}</p>}
            </div>
          )}

          {data.progress !== undefined && (
            <ProgressBar className={styles.progress} value={data.progress} label={`${Math.round(data.progress)}% watched`} />
          )}
        </Link>

        {data.playTo && (
          <Link
            to={data.playTo}
            className={styles.play}
            tabIndex={-1}
            aria-label={`Play ${data.title}`}
            title={`Play ${data.title}`}
          >
            <Play aria-hidden />
          </Link>
        )}
      </div>

      <div className={styles.body}>
        <h3 className={styles.title} title={data.title}>
          <Link to={data.to}>{data.title}</Link>
        </h3>
        <p className={styles.meta}>
          {data.meta.map((part) => (
            <span key={part}>{part}</span>
          ))}
        </p>
        {data.progressLabel && (
          <p className={cx(styles.status, data.watched && styles.statusWatched)}>
            {data.watched && <Check aria-hidden />}
            {data.progressLabel}
          </p>
        )}
      </div>

      <div className={styles.footer}>
        <ButtonLink
          to={data.to}
          variant="secondary"
          size="sm"
          block
          trailingIcon={ArrowRight}
          aria-label={`${data.actionLabel}: ${data.title}`}
        >
          {data.actionLabel}
        </ButtonLink>
      </div>
    </article>
  );
}
