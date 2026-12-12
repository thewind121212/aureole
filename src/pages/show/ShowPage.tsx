import { useState } from "react";
import {
  ArrowDownToLine,
  Clapperboard,
  ExternalLink,
  Languages,
  Play,
  RotateCw,
  Star,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useNavigate, useParams } from "react-router";
import { api, type MediaId, type ProgressResponse } from "@/api";
import { useActivity, useRefreshActivity } from "@/app/Activity";
import { useCurrentUser } from "@/app/CurrentUser";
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
import { clearExploreSessionCache } from "@/pages/explore/exploreCache";
import { findTranslateJob } from "@/pages/queue/chapterScan";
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
  return <ShowDetails show={show} progressById={library.progressById} onDeleted={reload} />;
}

interface ShowDetailsProps {
  show: ShowGroup;
  progressById: ReadonlyMap<MediaId, ProgressResponse>;
  onDeleted: () => void;
}

function ShowDetails({ show, progressById, onDeleted }: ShowDetailsProps) {
  const navigate = useNavigate();
  const { isSuperAdmin } = useCurrentUser();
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
  const activity = useActivity();
  const refreshActivity = useRefreshActivity();
  const downloads = activity?.downloads ?? [];
  const subtitleTranslate = activity?.subtitle_translate;
  const translateConfigured = Boolean(subtitleTranslate?.configured);
  const [translateNotice, setTranslateNotice] = useState<string | null>(null);
  const [queueingSeason, setQueueingSeason] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletingShow, setDeletingShow] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleDeleteShow = async () => {
    setDeletingShow(true);
    setDeleteError(null);
    try {
      await api.deleteMovies(show.episodes.map((ep) => ep.id));
      clearExploreSessionCache();
      onDeleted();
      navigate(paths.shows, { replace: true });
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : String(cause));
      setDeletingShow(false);
    }
  };

  const handleTranslateSeason = async () => {
    const targets = seasonRows
      .filter((row): row is Extract<typeof row, { kind: "available" }> => row.kind === "available")
      .map((row) => row.episode)
      .filter((ep) => {
        const job = findTranslateJob(subtitleTranslate, ep.id);
        return !job || job.status === "error";
      });
    if (targets.length === 0) return;
    setQueueingSeason(true);
    setTranslateNotice(null);
    let queued = 0;
    let skipped = 0;
    for (const ep of targets) {
      try {
        await api.translateSubtitle(ep.id);
        queued += 1;
      } catch {
        skipped += 1;
      }
    }
    refreshActivity();
    setQueueingSeason(false);
    if (queued > 0 && skipped > 0) {
      setTranslateNotice(`Queued ${plural(queued, "episode")} for Vietnamese translation (${skipped} skipped).`);
    } else if (queued === 0 && skipped > 0) {
      setTranslateNotice("No English text subtitles were found in this season.");
    }
  };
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
            <img
              ref={(node) => {
                if (node && node.complete && node.naturalWidth > 0 && !backdropLoaded) setBackdropLoaded(true);
              }}
              src={backdrop}
              alt=""
              fetchPriority="high"
              onLoad={() => setBackdropLoaded(true)}
            />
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
              {isSuperAdmin && !confirmDelete && (
                <Button
                  size="lg"
                  variant="ghost"
                  icon={Trash2}
                  onClick={() => {
                    setConfirmDelete(true);
                    setDeleteError(null);
                  }}
                >
                  Remove show
                </Button>
              )}
              {up && <p className={styles.upNext}>{up.item.name}</p>}
            </div>
            {confirmDelete && (
              <div className={styles.deleteConfirm} role="alertdialog" aria-label="Confirm remove show">
                <p className={styles.deleteConfirmText}>
                  Delete <strong>{show.name}</strong> and all {plural(show.episodes.length, "episode")} permanently from
                  disk, downloads, and HolyArrs?
                </p>
                <div className={styles.deleteConfirmActions}>
                  <Button
                    size="sm"
                    variant="danger"
                    icon={Trash2}
                    disabled={deletingShow}
                    onClick={() => void handleDeleteShow()}
                  >
                    {deletingShow ? "Deleting…" : "Delete permanently"}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={deletingShow}
                    onClick={() => setConfirmDelete(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}
            {deleteError && <p className={styles.deleteError}>{deleteError}</p>}
          </div>
        </div>
      </header>

      <section className={cx("container", styles.episodes)} aria-labelledby="episodes-title">
        <div className={styles.episodesHeader}>
          <h2 id="episodes-title" className={styles.episodesTitle}>
            Episodes
          </h2>
          {translateConfigured && (
            <Button
              size="sm"
              variant="secondary"
              icon={Languages}
              disabled={queueingSeason}
              onClick={() => void handleTranslateSeason()}
            >
              {queueingSeason ? "Queueing…" : "Translate season VI"}
            </Button>
          )}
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
        {translateNotice && <p className={styles.overview}>{translateNotice}</p>}
        <ol key={season} className={styles.list}>
          {seasonRows.map((row) =>
            row.kind === "available" ? (
              <li key={row.episode.id}>
                <EpisodeRow
                  episode={row.episode}
                  progress={progressById.get(row.episode.id)}
                  translateJob={findTranslateJob(subtitleTranslate, row.episode.id)}
                />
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
