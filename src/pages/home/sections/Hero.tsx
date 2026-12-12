import { type ReactNode, useId, useState } from "react";
import { Clock, Film, HardDrive, Info, ListVideo, Play, RotateCcw, Star, Tv } from "lucide-react";
import { GlobalSearch } from "@/pages/search/GlobalSearch";
import { paths } from "@/app/paths";
import { useHeroTrailer } from "@/components/media/useHeroTrailer";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { Skeleton } from "@/components/ui/Skeleton";
import { HeroFrame } from "@/components/media/HeroFrame";
import { cx } from "@/lib/cx";
import { scrollToSection } from "@/lib/dom";
import { formatBytes, formatClock, formatDuration } from "@/lib/format";
import { headline, showKey, widePictureOf } from "@/lib/library";
import type { Featured } from "../featured";
import { LIBRARY_SECTION_ID } from "../sectionIds";
import styles from "@/components/media/Hero.module.scss";

interface HeroProps {
  featured: Featured | null;
  /** False once loading ended without a library, for example when signed out. */
  loading: boolean;
}

export function Hero({ featured, loading }: HeroProps) {
  const titleId = useId();
  const seed = featured ? headline(featured.item) : "Aureole";
  // The title's own background reads best behind the copy; an episode still is the fallback.
  const backdrop = featured ? (featured.item.title?.backdrop_url ?? widePictureOf(featured.item)) : null;
  const title = featured?.item.title ?? null;
  const canTrailer = Boolean(title && (title.trailer_key || title.tmdb_id));
  const trailer = useHeroTrailer(canTrailer ? title?.id : undefined, title?.trailer_key);

  return (
    <HeroFrame seed={seed} backdrop={backdrop} trailer={trailer} aria-labelledby={titleId}>
      {featured ? (
        <FeaturedCopy featured={featured} titleId={titleId} trailerButton={trailer.button} />
      ) : loading ? (
        <CopySkeleton titleId={titleId} />
      ) : (
        <WelcomeCopy titleId={titleId} />
      )}
      <GlobalSearch />
    </HeroFrame>
  );
}

function FeaturedCopy({
  featured,
  titleId,
  trailerButton,
}: {
  featured: Featured;
  titleId: string;
  trailerButton: ReactNode;
}) {
  const { item, entry } = featured;
  const KindIcon = item.kind === "episode" ? Tv : Film;
  const name = headline(item);
  const logo = item.title?.logo_url;
  const [logoFailed, setLogoFailed] = useState<string | null>(null);
  const score = item.title?.score;
  const overview = item.title?.overview;
  const key = showKey(item);
  const detailsTo = item.kind === "movie" ? paths.movie(item.id) : key ? paths.show(key) : null;

  return (
    <>
      <p className={styles.eyebrow}>{entry ? "Continue watching" : "Featured from your library"}</p>
      <h1 id={titleId} className={styles.title}>
        {logo && logoFailed !== logo ? (
          <img className={styles.logo} src={logo} alt={name} onError={() => setLogoFailed(logo)} />
        ) : (
          name
        )}
      </h1>
      <span aria-hidden className={styles.underline} />

      <ul className={styles.meta}>
        <li>
          <KindIcon aria-hidden />
          {item.kind === "episode" ? `${item.episodeCode} · ${item.name}` : (item.year ?? "Movie")}
        </li>
        {score ? (
          <li>
            <Star aria-hidden className={styles.star} />
            {score.toFixed(1)}
          </li>
        ) : null}
        {item.title && item.title.genres.length > 0 && <li>{item.title.genres.slice(0, 3).join(" · ")}</li>}
        {item.quality && (
          <li>
            <Badge tone="glow">{item.quality}</Badge>
          </li>
        )}
        {!item.title && (
          <li>
            <HardDrive aria-hidden />
            {formatBytes(item.sizeBytes)}
          </li>
        )}
        {entry && (
          <li>
            <Clock aria-hidden />
            {formatDuration(entry.remainingSecs)} left
          </li>
        )}
      </ul>

      {overview && <p className={cx(styles.summary, styles.overview)}>{overview}</p>}
      {(entry || !overview) && (
        <p className={styles.summary}>
          {entry
            ? `You stopped at ${formatClock(entry.progress.position_secs)} of ${formatClock(entry.progress.duration_secs)}.`
            : "Streams straight from your server, at the best quality your connection can hold."}
        </p>
      )}

      {entry && (
        <ProgressBar
          className={styles.progress}
          value={entry.percent}
          label={`${Math.round(entry.percent)}% watched`}
        />
      )}

      <div className={styles.actions}>
        <ButtonLink to={paths.watch(item.id)} size="lg" icon={Play}>
          {entry ? "Resume" : "Play"}
        </ButtonLink>
        {entry ? (
          <ButtonLink to={paths.watch(item.id, { startOver: true })} size="lg" variant="secondary" icon={RotateCcw}>
            Start over
          </ButtonLink>
        ) : (
          <Button size="lg" variant="secondary" icon={ListVideo} onClick={() => scrollToSection(LIBRARY_SECTION_ID)}>
            Browse library
          </Button>
        )}
        {trailerButton}
        {detailsTo && (
          <ButtonLink to={detailsTo} size="lg" variant="ghost" icon={Info}>
            Details
          </ButtonLink>
        )}
      </div>
    </>
  );
}

function WelcomeCopy({ titleId }: { titleId: string }) {
  return (
    <>
      <p className={styles.eyebrow}>Aureole</p>
      <h1 id={titleId} className={styles.title}>
        Your home cinema
      </h1>
      <span aria-hidden className={styles.underline} />
      <p className={styles.summary}>Films and shows from your own server, on every screen.</p>
    </>
  );
}

function CopySkeleton({ titleId }: { titleId: string }) {
  return (
    <>
      <h1 id={titleId} className="visually-hidden">
        Loading your library
      </h1>
      <Skeleton className={styles.skeletonEyebrow} />
      <Skeleton className={styles.skeletonTitle} />
      <Skeleton className={styles.skeletonLine} />
      <Skeleton className={styles.skeletonButton} />
    </>
  );
}
