import { ArrowRight, Play } from "lucide-react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { ProgressBar } from "@/components/ui/ProgressBar";
import type { MediaCardData } from "./cardModels";
import { PosterArt } from "./PosterArt";
import styles from "./MediaCard.module.scss";

export function MediaCard({ data }: { data: MediaCardData }) {
  return (
    <article className={styles.card}>
      {/* The button below is the focusable link; this one is a larger mouse target. */}
      <Link to={data.to} className={styles.artLink} tabIndex={-1} aria-hidden>
        <PosterArt {...data.art} />
        <span className={styles.badges}>
          <Badge surface="overlay">{data.kindLabel}</Badge>
          {data.quality && (
            <Badge surface="overlay" tone={data.quality === "4K" ? "glow" : "neutral"}>
              {data.quality}
            </Badge>
          )}
        </span>
        <span className={styles.play}>
          <Play />
        </span>
        {data.progress !== undefined && (
          <ProgressBar className={styles.progress} value={data.progress} label="Watched" />
        )}
      </Link>

      <div className={styles.body}>
        <h3 className={styles.title} title={data.title}>
          {data.title}
        </h3>
        <p className={styles.meta}>
          {data.meta.map((part) => (
            <span key={part}>{part}</span>
          ))}
        </p>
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
