import { useState } from "react";
import {
  ArrowDownToLine,
  Clapperboard,
  ExternalLink,
  Play,
  RotateCw,
  Star,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useParams } from "react-router";
import type { MediaId, ProgressResponse } from "@/api";
import { useActivity } from "@/app/Activity";
import { paths } from "@/app/paths";
import { Notice } from "@/components/feedback/Notice";
import { BannerTrailer } from "@/components/media/BannerTrailer";
import { CastRail } from "@/components/media/CastRail";
import { PosterArt } from "@/components/media/PosterArt";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ChoiceGroup } from "@/components/ui/ChoiceGroup";
import { Skeleton } from "@/components/ui/Skeleton";
import { useLibrary } from "@/hooks/useLibrary";
import { artStyle } from "@/lib/art";
import { cx } from "@/lib/cx";
import { plural } from "@/lib/format";
import { nextUp, pendingEpisodes, seasonsWithPending, type ShowGroup } from "@/lib/library";
import { EpisodeRow, PendingEpisodeRow } from "./EpisodeRow";
import styles from "./ShowPage.module.scss";

export function ShowPage() {
  const { show: key = "" } = useParams();
  const { status, error, reload, library } = useLibrary();
  const show = library?.shows.find((group) => group.key === key);

  if (status === "loading") return <ShowSkeleton />;
  if (error) {
    return (
      <div className={cx("container", styles.message)}>
        <Notice
          kind="error"
          title="This show could not be loaded."
          action={
            <Button variant="secondary" icon={RotateCw} onClick={reload}>
              Try again
            </Button>
          }
        >
          {error.message}
        </Notice>
      </div>
    );
  }
  if (!library || !show) {
    return (
      <div className={cx("container", styles.message)}>
        <Notice title="This show is not on the server any more.">
          Its files may have been moved or renamed. Go back to the library to find it again.
        </Notice>
      </div>
    );
  }
  return <ShowDetails show={show} progressById={library.progressById} />;
}

interface ShowDetailsProps {
  show: ShowGroup;
  progressById: ReadonlyMap<MediaId, ProgressResponse>;
}

function ShowDetails({ show, progressById }: ShowDetailsProps) {
  const title = show.title;
  const up = nextUp(show.episodes, progressById);
  const [season, setSeason] = useState(() => String(up?.item.season ?? show.seasons[0] ?? 1));
  const backdrop = title?.backdrop_url ?? show.episodes.find((e) => e.still)?.still ?? null;
  const [backdropLoaded, setBackdropLoaded] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const [trailerOn, setTrailerOn] = useState(false);
  const [trailerMuted, setTrailerMuted] = useState(false);
  const [trailerUnavailable, setTrailerUnavailable] = useState(false);
  const canTrailer = Boolean(title && (title.trailer_key || title.tmdb_id) && !trailerUnavailable);
  const downloads = useActivity()?.downloads ?? [];
  const pending = pendingEpisodes(show, downloads);
  const downloadingCount = pending.filter((ep) => ep.status.kind === "download").length;
  const allSeasons = seasonsWithPending(show, pending);
  const seasonRows = [
    ...show.episodes
      .filter((episode) => String(episode.season) === season)
      .map((episode) => ({ kind: "available" as const, number: episode.episode ?? 0, episode })),
    ...pending
      .filter((ep) => String(ep.season) === season)
      .map((ep) => ({ kind: "pending" as const, number: ep.episode, episode: ep })),
  ].sort((a, b) => a.number - b.number);
  const years = title?.year ?? show.episodes[0]?.year;

  return (
    <article style={artStyle(show.name)}>
      <header className={cx(styles.header, (backdropLoaded || trailerOn) && styles.hasBackdrop)}>
        <div aria-hidden className={styles.backdrop}>
          {backdrop && (
            <img src={backdrop} alt="" fetchPriority="high" onLoad={() => setBackdropLoaded(true)} />
          )}
          {title && trailerOn && (
            <BannerTrailer
              titleId={title.id}
              fallbackKey={title.trailer_key}
              active={trailerOn}
              muted={trailerMuted}
              onUnavailable={() => {
                setTrailerUnavailable(true);
                setTrailerOn(false);
              }}
            />
          )}
        </div>

        {trailerOn && (
          <div className={styles.trailerControls}>
            <span className={styles.trailerBadge}>Trailer</span>
            <button
              type="button"
              className={styles.trailerBtn}
              aria-label={trailerMuted ? "Unmute trailer" : "Mute trailer"}
              onClick={() => setTrailerMuted((m) => !m)}
            >
              {trailerMuted ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}
            </button>
            <button
              type="button"
              className={styles.trailerBtn}
              aria-label="Stop trailer"
              onClick={() => setTrailerOn(false)}
            >
              <X aria-hidden />
            </button>
          </div>
        )}

        <div className={cx("container", styles.headerInner)}>
          <PosterArt className={styles.poster} seed={show.name} title={show.name} src={title?.poster_url} eager />

          <div className={styles.copy}>
            <p className={styles.eyebrow}>TV Show</p>
            <h1 className={styles.title}>
              {title?.logo_url && !logoFailed ? (
                <img className={styles.logo} src={title.logo_url} alt={show.name} onError={() => setLogoFailed(true)} />
              ) : (
                show.name
              )}
            </h1>

            <ul className={styles.meta}>
              {years && <li>{years}</li>}
              <li>{plural(show.seasons.length, "season")}</li>
              <li>{plural(show.episodes.length, "episode")} on this server</li>
              {downloadingCount > 0 && (
                <li className={styles.downloading}>
                  <ArrowDownToLine aria-hidden />
                  {downloadingCount} downloading
                </li>
              )}
              {title?.score ? (
                <li>
                  <Star aria-hidden className={styles.star} />
                  {title.score.toFixed(1)}
                </li>
              ) : null}
              {show.quality && <li className={styles.quality}>{show.quality}</li>}
              {title?.imdb_id && (
                <li>
                  <a
                    href={`https://www.imdb.com/title/${encodeURIComponent(title.imdb_id)}/`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={styles.imdbLink}
                  >
                    IMDb
                    <ExternalLink aria-hidden />
                  </a>
                </li>
              )}
            </ul>

            {title && title.genres.length > 0 && (
              <ul className={styles.genres} aria-label="Genres">
                {title.genres.map((genre) => (
                  <li key={genre}>{genre}</li>
                ))}
              </ul>
            )}

            {title?.overview && <p className={styles.overview}>{title.overview}</p>}

            <div className={styles.actions}>
              {up && (
                <ButtonLink to={paths.watch(up.item.id)} size="lg" icon={Play}>
                  {up.resume ? "Resume" : "Play"} {up.item.episodeCode}
                </ButtonLink>
              )}
              {canTrailer && (
                <Button
                  size="lg"
                  variant="secondary"
                  icon={trailerOn ? X : Clapperboard}
                  onClick={() => {
                    if (trailerOn) setTrailerOn(false);
                    else {
                      setTrailerMuted(false);
                      setTrailerOn(true);
                    }
                  }}
                >
                  {trailerOn ? "Stop trailer" : "Watch trailer"}
                </Button>
              )}
              {up && <p className={styles.upNext}>{up.item.name}</p>}
            </div>
          </div>
        </div>
      </header>

      <section className={cx("container", styles.episodes)} aria-labelledby="episodes-title">
        <div className={styles.episodesHeader}>
          <h2 id="episodes-title" className={styles.episodesTitle}>
            Episodes
          </h2>
          {allSeasons.length > 1 && (
            <ChoiceGroup
              label="Season"
              value={season}
              onChange={setSeason}
              choices={allSeasons.map((number) => ({
                value: String(number),
                label: number === 0 ? "Specials" : `Season ${number}`,
                count:
                  show.episodes.filter((episode) => episode.season === number).length +
                  pending.filter((ep) => ep.season === number).length,
              }))}
            />
          )}
        </div>
        <ol key={season} className={styles.list}>
          {seasonRows.map((row) =>
            row.kind === "available" ? (
              <li key={row.episode.id}>
                <EpisodeRow episode={row.episode} progress={progressById.get(row.episode.id)} />
              </li>
            ) : (
              <li key={`pending:${row.episode.season}:${row.episode.episode}`}>
                <PendingEpisodeRow episode={row.episode} showName={show.name} fallbackBackdrop={backdrop} />
              </li>
            ),
          )}
        </ol>
      </section>

      {title && title.cast.length > 0 && (
        <div className={cx("container", styles.castWrap)}>
          <CastRail people={title.cast} />
        </div>
      )}
    </article>
  );
}

function ShowSkeleton() {
  return (
    <div className={cx("container", styles.skeleton)} role="status">
      <span className="visually-hidden">Loading the show</span>
      <Skeleton className={styles.skeletonPoster} />
      <div className={styles.skeletonCopy}>
        <Skeleton className={styles.skeletonTitle} />
        <Skeleton className={styles.skeletonLine} />
        <Skeleton className={styles.skeletonLine} />
      </div>
    </div>
  );
}
