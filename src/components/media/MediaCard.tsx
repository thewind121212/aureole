import { ArrowDownToLine, Check, Star } from "lucide-react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/Badge";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { cx } from "@/lib/cx";
import type { MediaCardData } from "./cardModels";
import { PosterArt } from "./PosterArt";
import styles from "./MediaCard.module.scss";

interface MediaCardProps {
  data: MediaCardData;
  /** Larger title/radius scale for full Browse & Explore grids. */
  size?: "md" | "lg";
}

export function MediaCard({ data, size = "md" }: MediaCardProps) {
  const hasPeek = Boolean(data.overview || (data.genres && data.genres.length > 0));
  const primaryMeta = data.progressLabel ? data.meta.slice(0, 1) : data.meta.slice(0, 2);

  return (
    <article className={cx(styles.card, size === "lg" && styles.large)}>
      <Link
        to={data.to}
        className={styles.link}
        aria-label={[
          `${data.actionLabel}: ${data.title}`,
          data.fresh && `(${data.fresh.detail})`,
          data.downloading && `(${data.downloading.detail})`,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <div className={styles.artWrap}>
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
              {data.inLibrary && <Badge surface="overlay" tone="success" icon={Check}>Library</Badge>}
              {data.fresh && (
                <span className={styles.fresh} title={data.fresh.detail}>
                  {data.fresh.label}
                </span>
              )}
              {data.downloading && (
                <span className={styles.downloading} title={data.downloading.detail}>
                  <ArrowDownToLine aria-hidden />
                  {data.downloading.label}
                </span>
              )}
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
            <ProgressBar
              className={styles.progress}
              value={data.progress}
              label={`${Math.round(data.progress)}% ${data.downloading ? "downloaded" : "watched"}`}
            />
          )}
        </div>

        <div className={styles.body}>
          <h3 className={styles.title} title={data.title}>
            {data.title}
          </h3>
          {(primaryMeta.length > 0 || data.progressLabel) && (
            <p className={styles.meta}>
              {primaryMeta.map((part) => (
                <span key={part}>{part}</span>
              ))}
              {data.progressLabel && (
                <span className={cx(styles.status, data.watched && styles.statusWatched)}>
                  {data.progressLabel}
                </span>
              )}
            </p>
          )}
        </div>
      </Link>
    </article>
  );
}
