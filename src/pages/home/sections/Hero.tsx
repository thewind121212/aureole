import { useEffect, useId, useRef, useState } from "react";
import { Clock, Clapperboard, Film, HardDrive, Info, ListVideo, Play, RotateCcw, Search, Star, Tv, Volume2, VolumeX, X } from "lucide-react";
import { useLocation } from "react-router";
import { paths } from "@/app/paths";
import { BannerTrailer } from "@/components/media/BannerTrailer";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { Skeleton } from "@/components/ui/Skeleton";
import { artStyle } from "@/lib/art";
import { cx } from "@/lib/cx";
import { scrollToSection } from "@/lib/dom";
import { formatBytes, formatClock, formatDuration, plural } from "@/lib/format";
import { headline, showKey, widePictureOf } from "@/lib/library";
import type { Featured } from "../featured";
import { LIBRARY_SECTION_ID, SEARCH_SECTION_ID } from "../sectionIds";
import styles from "./Hero.module.scss";

interface HeroProps {
  featured: Featured | null;
  /** False once loading ended without a library, for example when signed out. */
  loading: boolean;
  query: string;
  onQueryChange: (query: string) => void;
  /** Number of titles searched; undefined until the library is loaded. */
  total?: number;
}

export function Hero({ featured, loading, query, onQueryChange, total }: HeroProps) {
  const titleId = useId();
  const seed = featured ? headline(featured.item) : "Aureole";
  // The title's own background reads best behind the copy; an episode still is the fallback.
  const backdrop = featured ? (featured.item.title?.backdrop_url ?? widePictureOf(featured.item)) : null;
  const title = featured?.item.title ?? null;
  const canTrailer = Boolean(title && (title.trailer_key || title.tmdb_id));
  const [loadedBackdrop, setLoadedBackdrop] = useState<string | null>(null);
  const [trailerOn, setTrailerOn] = useState(false);
  const [trailerMuted, setTrailerMuted] = useState(true);
  const [trailerUnavailable, setTrailerUnavailable] = useState(false);
  const [trailerDismissed, setTrailerDismissed] = useState(false);
  const showsBackdrop = backdrop !== null && loadedBackdrop === backdrop;

  // Netflix-style silent auto-preview on the featured Hero banner after a short settle.
  useEffect(() => {
    setTrailerOn(false);
    setTrailerUnavailable(false);
    setTrailerDismissed(false);
    setTrailerMuted(true);
    if (!canTrailer || !title) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(() => setTrailerOn(true), 1_600);
    return () => window.clearTimeout(timer);
  }, [canTrailer, title?.id]);

  const showTrailer = Boolean(canTrailer && title && trailerOn && !trailerUnavailable && !trailerDismissed);

  return (
    <section
      className={cx(styles.hero, (showsBackdrop || showTrailer) && styles.hasBackdrop)}
      style={artStyle(seed)}
      aria-labelledby={titleId}
    >
      <div aria-hidden className={styles.backdrop}>
        {backdrop && (
          <img
            key={backdrop}
            className={styles.backdropImage}
            src={backdrop}
            alt=""
            fetchPriority="high"
            onLoad={() => setLoadedBackdrop(backdrop)}
          />
        )}
        {title && showTrailer && (
          <BannerTrailer
            key={title.id}
            titleId={title.id}
            fallbackKey={title.trailer_key}
            active={showTrailer}
            muted={trailerMuted}
            onUnavailable={() => setTrailerUnavailable(true)}
          />
        )}
        <span className={styles.halo} />
        <span className={styles.haloInner} />
      </div>

      {showTrailer && (
        <div className={styles.trailerControls}>
          <span className={styles.trailerBadge}>Trailer</span>
          <button
            type="button"
            className={styles.trailerBtn}
            aria-label={trailerMuted ? "Unmute trailer" : "Mute trailer"}
            title={trailerMuted ? "Unmute trailer" : "Mute trailer"}
            onClick={() => setTrailerMuted((m) => !m)}
          >
            {trailerMuted ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}
          </button>
          <button
            type="button"
            className={styles.trailerBtn}
            aria-label="Stop trailer"
            title="Stop trailer"
            onClick={() => {
              setTrailerDismissed(true);
              setTrailerOn(false);
            }}
          >
            <X aria-hidden />
          </button>
        </div>
      )}

      <div className={cx("container", styles.content)}>
        {featured ? (
          <FeaturedCopy
            featured={featured}
            titleId={titleId}
            canTrailer={canTrailer && !trailerUnavailable}
            trailerPlaying={showTrailer}
            onToggleTrailer={() => {
              if (showTrailer) {
                setTrailerDismissed(true);
                setTrailerOn(false);
              } else {
                setTrailerDismissed(false);
                setTrailerMuted(false);
                setTrailerOn(true);
              }
            }}
          />
        ) : loading ? (
          <CopySkeleton titleId={titleId} />
        ) : (
          <WelcomeCopy titleId={titleId} />
        )}
        {(loading || total !== undefined) && (
          <SearchField query={query} onQueryChange={onQueryChange} total={total} />
        )}
      </div>
    </section>
  );
}

function FeaturedCopy({
  featured,
  titleId,
  canTrailer,
  trailerPlaying,
  onToggleTrailer,
}: {
  featured: Featured;
  titleId: string;
  canTrailer: boolean;
  trailerPlaying: boolean;
  onToggleTrailer: () => void;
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
        {canTrailer && (
          <Button size="lg" variant="secondary" icon={trailerPlaying ? X : Clapperboard} onClick={onToggleTrailer}>
            {trailerPlaying ? "Stop trailer" : "Trailer"}
          </Button>
        )}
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

interface SearchFieldProps {
  query: string;
  onQueryChange: (query: string) => void;
  total?: number;
}

function SearchField({ query, onQueryChange, total }: SearchFieldProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const location = useLocation();
  const focusRequest = (location.state as { focusSearch?: number } | null)?.focusSearch;

  // The search button in the navbar sends a fresh number each click.
  useEffect(() => {
    if (!focusRequest) return;
    inputRef.current?.focus({ preventScroll: true });
    inputRef.current?.scrollIntoView({ block: "center" });
  }, [focusRequest]);

  return (
    <div className={styles.searchWrap}>
      <form
        role="search"
        className={styles.search}
        onSubmit={(event) => {
          event.preventDefault();
          if (query.trim()) scrollToSection(SEARCH_SECTION_ID);
        }}
      >
        <Search aria-hidden className={styles.searchIcon} />
        <label htmlFor={inputId} className="visually-hidden">
          Search the library
        </label>
        <input
          ref={inputRef}
          id={inputId}
          type="search"
          autoComplete="off"
          placeholder="Search movies, shows or episodes…"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
        />
        <Button type="submit" size="sm">
          Search
        </Button>
      </form>
      <p className={styles.searchHint}>
        {total === undefined ? "Loading your library…" : `Searching ${plural(total, "title")} on your server`}
      </p>
    </div>
  );
}
