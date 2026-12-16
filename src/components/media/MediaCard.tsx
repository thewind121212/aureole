import { Rating } from "@/components/media/TitleMetadata";
import { Local, displayTitle, useLanguage } from "@/app/Language";
import { ArrowDownToLine, Check } from "lucide-react";
import { useState } from "react";
import { Metadata } from "@/app/Metadata";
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
  /** Show the card's kind ("Movie" / "TV Show") as a tag on the poster, for mixed lists. */
  showKind?: boolean;
  /** Render as an interactive picker button instead of a navigation Link. */
  onSelect?: () => void;
  /** Highlight the card as currently selected inside a picker. */
  selected?: boolean;
  /** Custom label for the selected badge (e.g. "S01E03" when an episode of a show is chosen). */
  selectedLabel?: string;
  /** Keyboard cursor highlight inside a picker grid. */
  active?: boolean;
  buttonId?: string;
}

export function MediaCard({
  data,
  size = "md",
  showKind = false,
  onSelect,
  selected = false,
  selectedLabel,
  active = false,
  buttonId,
}: MediaCardProps) {
  const { language } = useLanguage();
  const title = data.explore ? displayTitle(data.explore, language) : data.title;
  const [peek, setPeek] = useState(false);
  const hasPeek = Boolean(data.overview || (data.genres && data.genres.length > 0));
  const primaryMeta = data.progressLabel ? data.meta.slice(0, 1) : data.meta.slice(0, 2);
  const chosenText = selectedLabel ?? (language === "vi" ? "Đang chọn" : "Selected");
  const ariaLabel = [
    `${onSelect ? (language === "vi" ? "Chọn" : "Choose") : language === "vi" ? "Chi tiết" : "Details"}: ${title}`,
    selected && `(${chosenText})`,
    data.fresh && `(${data.fresh.detail})`,
    data.downloading && `(${data.downloading.detail})`,
  ]
    .filter(Boolean)
    .join(" ");

  const content = (
    <>
      <div className={styles.artWrap}>
        <PosterArt {...data.art} title={title} />
        <span className={styles.badges}>
          <Rating score={data.score} overlay />
          <span className={styles.rightBadges}>
            {selected && (
              <Badge surface="overlay" tone="accent" icon={Check}>
                {chosenText}
              </Badge>
            )}
            {data.inLibrary && !selected && !data.watched && !data.downloading && (
              <span className={styles.owned} title={language === "vi" ? "Đã tải" : "In library"}>
                <Check aria-hidden />
              </span>
            )}
            {data.explore && !data.inLibrary && !data.downloading && !/trailer/i.test(data.explore.episode_current) && (
              <span className={styles.available} title={language === "vi" ? "Chưa tải" : "Not downloaded"}>
                <ArrowDownToLine aria-hidden />
              </span>
            )}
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
            {data.watched && !selected && !data.downloading && (
              <Badge surface="overlay" tone="success" icon={Check}>
                <Local text="Watched" />
              </Badge>
            )}
            {data.quality && !data.downloading && (
              <Badge surface="overlay" tone={data.quality === "4K" ? "glow" : "neutral"}>
                {data.quality}
              </Badge>
            )}
          </span>
        </span>

        {showKind && (
          <span className={cx(styles.kindTag, data.kindLabel === "TV Show" && styles.kindShow)}>
            <Local text={data.kindLabel} />
          </span>
        )}

        {hasPeek && (
          <div className={styles.peek}>
            {data.genres && data.genres.length > 0 && (
              <div className={styles.peekGenres}>
                {data.genres.map((g) => (
                  <span key={g}>
                    <Local text={g} />
                  </span>
                ))}
              </div>
            )}
            {data.overview && (
              <p className={styles.peekText}>
                {peek && !data.explore ? <Metadata text={data.overview} /> : data.overview}
              </p>
            )}
          </div>
        )}

        {data.progress !== undefined && (
          <ProgressBar
            className={cx(styles.progress, data.downloading && styles.transfer)}
            value={data.progress}
            label={language === "vi"
              ? `${data.downloading ? "Đã tải" : "Đã xem"} ${Math.round(data.progress)}%`
              : `${Math.round(data.progress)}% ${data.downloading ? "downloaded" : "watched"}`}
          />
        )}
      </div>

      <div className={styles.body}>
        <h3 className={styles.title} title={title}>
          {title}
        </h3>
        {(primaryMeta.length > 0 || data.progressLabel) && (
          <p className={styles.meta}>
            {primaryMeta.map((part) => (
              <span key={part}>
                <Local text={part} />
              </span>
            ))}
            {data.progressLabel && (
              <span className={cx(styles.status, data.watched && styles.statusWatched)}><Local text={data.progressLabel} /></span>
            )}
          </p>
        )}
      </div>
    </>
  );

  return (
    <article
      onPointerEnter={() => setPeek(true)}
      onFocus={() => setPeek(true)}
      className={cx(styles.card, size === "lg" && styles.large)}
    >
      {onSelect ? (
        <button
          id={buttonId}
          type="button"
          onClick={onSelect}
          aria-pressed={selected}
          data-active={active || undefined}
          className={cx(styles.link, styles.pickerBtn, selected && styles.pickerSelected)}
          aria-label={ariaLabel}
        >
          {content}
        </button>
      ) : (
        <Link to={data.to} className={styles.link} aria-label={ariaLabel}>
          {content}
        </Link>
      )}
    </article>
  );
}
