import { Favorite } from "@/components/media/Favorite";
import { showCard } from "@/components/media/cardModels";
import { SeasonDownload } from "@/components/media/SeasonDownload";
import { useSeriesEpisodes } from "./useSeriesEpisodes";
import { ImdbLink, Rating } from "@/components/media/TitleMetadata";
import { Local, useLanguage } from "@/app/Language";
import { Skeleton } from "@/components/ui/Skeleton";
import episode from "./EpisodeRow.module.scss";
import { HeroSummary } from "@/components/media/HeroSummary";
import { useState } from "react";
import { ListVideo, Languages, Play, RotateCw, Trash2, Users } from "lucide-react";
import { useNavigate, useParams } from "react-router";
import { api, type MediaId, type ProgressResponse } from "@/api";
import { useActivity, useRefreshActivity } from "@/app/Activity";
import { useCurrentUser } from "@/app/CurrentUser";
import { paths, watchPath } from "@/app/paths";
import { Notice } from "@/components/feedback/Notice";
import { HeroSkeleton } from "@/components/media/HeroSkeleton";
import { HeroFrame } from "@/components/media/HeroFrame";
import { useHeroTrailer } from "@/components/media/useHeroTrailer";
import hero from "@/components/media/Hero.module.scss";
import { CastRail, CastRailSkeleton } from "@/components/media/CastRail";
import { Button, ButtonAnchor, ButtonLink } from "@/components/ui/Button";
import { ChoiceGroup } from "@/components/ui/ChoiceGroup";
import { useLibrary } from "@/hooks/useLibrary";
import { artStyle } from "@/lib/art";
import { cx } from "@/lib/cx";
import { formatBytes, plural } from "@/lib/format";
import { nextUp, downloadTimeLeft, type LibraryItem, type ShowGroup } from "@/lib/library";
import { clearExploreSessionCache } from "@/pages/explore/exploreCache";
import { findTranslateJob, rememberTranslation } from "@/pages/queue/chapterScan";
import { CreateRoomModal } from "@/pages/rooms/CreateRoomModal";
import { EpisodeRow, PendingEpisodeRow } from "./EpisodeRow";
import styles from "./ShowPage.module.scss";

export function ShowPage() {
  const { show: key = "" } = useParams();
  const { status, error, reload, library } = useLibrary();
  const show = library?.shows.find((group) => group.key === key);

  if (status === "loading")
    return (
      <>
        <HeroSkeleton label="Loading the show" />
        <div className={cx("container", styles.episodes)} aria-hidden>
          <Skeleton style={{ width: "8rem", height: 26 }} />
          <div className={styles.list}>
            {[0, 1].map((index) => (
              <div className={episode.row} key={index}>
                <Skeleton className={episode.still} style={{ aspectRatio: "16 / 9" }} />
                <div className={episode.text}>
                  <Skeleton style={{ width: "65%", height: 18 }} />
                  <Skeleton style={{ width: "85%", height: 14 }} />
                </div>
                <Skeleton className={episode.badges} style={{ width: "4rem", height: 20 }} />
              </div>
            ))}
          </div>
        </div>
        <div className={cx("container", styles.castWrap)}>
          <CastRailSkeleton />
        </div>
      </>
    );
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
  return <ShowDetails key={show.key} show={show} items={library.items} progressById={library.progressById} onDeleted={reload} />;
}

interface ShowDetailsProps {
  show: ShowGroup;
  items: readonly LibraryItem[];
  progressById: ReadonlyMap<MediaId, ProgressResponse>;
  onDeleted: () => void;
}

function ShowDetails({ show, items, progressById, onDeleted }: ShowDetailsProps) {
  const navigate = useNavigate();
  const { can } = useCurrentUser();
  const title = show.title;
  const vi = useLanguage().language === "vi";
  const series = useSeriesEpisodes(show, progressById);
  const { season, rows: seasonRows, transfer } = series;
  const up = nextUp(show.episodes, progressById);
  const backdrop = title?.backdrop_url ?? show.episodes.find((e) => e.still)?.still ?? null;
  const [logoFailed, setLogoFailed] = useState(false);
  const trailer = useHeroTrailer(title?.trailer_key || title?.tmdb_id ? title.id : undefined, title?.trailer_key);
  const activity = useActivity();
  const refreshActivity = useRefreshActivity();
  const subtitleTranslate = activity?.subtitle_translate;
  const translateConfigured = can("subtitle_translate") && Boolean(subtitleTranslate?.configured);
  const [translateNotice, setTranslateNotice] = useState<string | null>(null);
  const [queueingSeason, setQueueingSeason] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletingShow, setDeletingShow] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [watchTogetherOpen, setWatchTogetherOpen] = useState(false);
  const watchTogetherEpisode = up?.item ?? show.episodes[0] ?? null;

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
      .filter((row): row is Extract<typeof row, { kind: "available" }> => row.kind === "available" && !row.episode.explore)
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
        rememberTranslation(await api.translateSubtitle(ep.id));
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
  const years = title?.year ?? show.episodes[0]?.year;

  return (
    <article style={artStyle(show.name)}>
      <HeroFrame
        seed={show.name}
        poster={title?.poster_url ?? null}
        backdrop={backdrop}
        trailer={trailer}
        aria-label={show.name}
      >
        <h1 className={hero.title}>
          {title?.logo_url && !logoFailed ? (
            <img className={hero.logo} src={title.logo_url} alt={show.name} onError={() => setLogoFailed(true)} />
          ) : (
            show.name
          )}
        </h1>
        <span aria-hidden className={hero.underline} />

        <ul className={hero.meta}>
          {years && <li>{years}</li>}
          <li>{vi ? series.choices.length + " mùa" : plural(series.choices.length, "season")}</li>
          <li>{vi ? show.episodes.length + " tập đã tải" : plural(show.episodes.length, "episode") + " on this server"}</li>
          <li><Rating score={title?.score} /></li>
          {show.quality && <li className={styles.quality}>{show.quality}</li>}
          <li><ImdbLink id={title?.imdb_id} name={title?.source_name || show.name} /></li>
        </ul>

        {title && title.genres.length > 0 && (
          <ul className={styles.genres} aria-label="Genres">
            {title.genres.map((genre) => (
              <li key={genre}>{genre}</li>
            ))}
          </ul>
        )}

        {title?.overview && <HeroSummary key={title.overview} text={title.overview} />}

        <div className={hero.actions}>
          {up && (
            <ButtonLink to={watchPath(up.item)} size="lg" icon={Play}>
              {up.resume ? (vi ? "Tiếp tục" : "Resume") : (vi ? "Phát" : "Play")} {up.item.episodeCode}
            </ButtonLink>
          )}
          {can("create_rooms") && watchTogetherEpisode && !watchTogetherEpisode.explore && (
            <Button
              size="lg"
              variant="secondary"
              icon={Users}
              onClick={() => setWatchTogetherOpen(true)}
            >
              Watch together
            </Button>
          )}
          <ButtonAnchor href="#episodes" size="lg" variant="secondary" icon={ListVideo}><Local text="Episodes" /></ButtonAnchor>
          {trailer.button}
          <Favorite card={showCard(show)} kind="show" tmdb={title?.tmdb_id} />
          {can("delete_media") && !confirmDelete && (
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
              <Button size="sm" variant="secondary" disabled={deletingShow} onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}
        {deleteError && <p className={styles.deleteError}>{deleteError}</p>}
      </HeroFrame>

      <section id="episodes" className={cx("container", styles.episodes)} aria-labelledby="episodes-title">
        <div className={styles.episodesHeader}>
          <h2 id="episodes-title" className={styles.episodesTitle}>
            <Local text="Episodes"/>
          </h2>
          {series.choices.length > 1 && (
            <ChoiceGroup label="Season" value={String(season)} choices={series.choices}
              onChange={value => { setTranslateNotice(null); series.select(value); }} />
          )}
          <div className={styles.episodeActions}>
            {translateConfigured && show.episodes.some(ep => ep.season === season) && (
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
            <SeasonDownload key={season} season={season} holyUrl={title?.holyarrs_url}
              titleId={title?.id} slug={series.downloadSlug} complete={series.complete} />
          </div>
        </div>
        {transfer && <p className={styles.upNext}>
          {[transfer.bytes_per_sec > 0 && formatBytes(transfer.bytes_per_sec) + "/s",
            downloadTimeLeft(transfer, vi)].filter(Boolean).join(" · ")}
        </p>}
        {translateNotice && <p className={styles.overview}>{translateNotice}</p>}
        {series.loading && <div role="status"><Skeleton style={{ height: 90 }} /></div>}
        {series.failed && <Button variant="secondary" onClick={series.retry} icon={RotateCw}>
          {vi ? "Tải lại danh sách tập" : "Reload episodes"}
        </Button>}
        {!series.loading && !series.failed && !seasonRows.length && <Local text="Unavailable" />}
        <ol key={season} className={styles.list}>
          {seasonRows.map((row) =>
            row.kind === "available" ? (
              <li key={row.episode.id}>
                <EpisodeRow
                  episode={row.episode}
                  progress={series.progress.get(row.episode.id)}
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

      {watchTogetherOpen && watchTogetherEpisode && (
        <CreateRoomModal
          items={items}
          progressById={progressById}
          onClose={() => setWatchTogetherOpen(false)}
          initialMediaId={watchTogetherEpisode.id}
        />
      )}
    </article>
  );
}
