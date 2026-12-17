import { Rating } from "@/components/media/TitleMetadata";
import { useCurrentUser } from "@/app/CurrentUser";
import { Local } from "@/app/Language";
import { Metadata } from "@/app/Metadata";
import { type ReactNode, useId, useState } from "react";
import { Clock, Film, HardDrive, Info, ListVideo, Play, RotateCcw, Tv } from "lucide-react";
import { GlobalSearch } from "@/pages/search/GlobalSearch";
import { paths } from "@/app/paths";
import { useHeroTrailer } from "@/components/media/useHeroTrailer";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { HeroPlaceholder } from "@/components/media/HeroSkeleton";
import { HeroFrame } from "@/components/media/HeroFrame";
import { MobileSpotlight } from "@/components/media/MobileSpotlight";
import { cx } from "@/lib/cx";
import { formatBytes, formatClock, formatDuration } from "@/lib/format";
import { headline, showKey, widePictureOf } from "@/lib/library";
import type { Featured } from "../featured";
import styles from "@/components/media/Hero.module.scss";

interface HeroProps {
  controls?: ReactNode;
  featured: Featured | null;
  /** False once loading ended without a library, for example when signed out. */
  loading: boolean;
}

export function Hero({ featured, loading, controls }: HeroProps) {
  const titleId = useId();
  const seed = featured ? headline(featured.item) : "Aureole";
  // The title's own background reads best behind the copy; an episode still is the fallback.
  const backdrop = featured ? (featured.item.title?.backdrop_url ?? widePictureOf(featured.item)) : null;
  const title = featured?.item.title ?? null;
  const item = featured?.item;
  const key = item && showKey(item);
  const detailsTo = item?.kind === "movie" ? paths.movie(item.id) : key ? paths.show(key) : null;
  const canTrailer = Boolean(title && (title.trailer_key || title.tmdb_id));
  const trailer = useHeroTrailer(canTrailer ? title?.id : undefined, title?.trailer_key);

  return (
    <HeroFrame
      seed={seed}
      poster={featured ? (title?.poster_url ?? null) : undefined}
      backdrop={backdrop}
      trailer={trailer}
      mobile={item ? (
        <MobileSpotlight
          titleId={titleId}
          title={seed}
          score={title?.score}
          year={item.year}
          kind={item.kind === "episode" ? "TV Show" : "Movie"}
          episode={item.episodeCode}
          playTo={paths.watch(item.id)}
          resume={!!featured?.entry}
          detailsTo={detailsTo}
          controls={controls}
        />
      ) : loading ? (
        <HeroPlaceholder compact titleId={titleId} label="Loading your library" />
      ) : (
        <WelcomeCopy titleId={titleId} />
      )}
      aria-labelledby={titleId}
    >
      {featured ? (
        <FeaturedCopy featured={featured} titleId={titleId} detailsTo={detailsTo} trailerButton={trailer.button} controls={controls} />
      ) : loading ? (
        <HeroPlaceholder titleId={titleId} label="Loading your library" />
      ) : (
        <WelcomeCopy titleId={titleId} />
      )}
      <GlobalSearch />
    </HeroFrame>
  );
}

function FeaturedCopy({
  featured,
  detailsTo,
  titleId,
  controls,
  trailerButton,
}: {
  featured: Featured;
  detailsTo: string | null;
  titleId: string;
  controls?: ReactNode;
  trailerButton: ReactNode;
}) {
  const { item, entry } = featured;
  const { can } = useCurrentUser();
  const KindIcon = item.kind === "episode" ? Tv : Film;
  const name = headline(item);
  const logo = item.title?.logo_url;
  const [logoFailed, setLogoFailed] = useState<string | null>(null);
  const score = item.title?.score;
  const overview = item.title?.overview;

  return (
    <>
      <p className={styles.eyebrow}><Local text={entry ? "Continue watching" : "Featured from your library"}/></p>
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
        <li><Rating score={score} /></li>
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

      {overview && <p className={cx(styles.summary, styles.overview)}><Metadata text={overview}/></p>}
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
        ) : can("explore") ? (
          <ButtonLink size="lg" variant="secondary" icon={ListVideo} to={paths.allMovie}>
            All Movie
          </ButtonLink>
        ) : (
          <ButtonLink size="lg" variant="secondary" icon={ListVideo} to={paths.movies}>
            Movies
          </ButtonLink>
        )}
        {trailerButton}
        {detailsTo && (
          <ButtonLink to={detailsTo} size="lg" variant="ghost" icon={Info}>
            Details
          </ButtonLink>
        )}
        {controls}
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
