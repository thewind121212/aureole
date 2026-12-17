import { Favorite } from "@/components/media/Favorite";
import { ImdbLink, Rating } from "@/components/media/TitleMetadata";
import { Local } from "@/app/Language";
import { HeroSummary } from "@/components/media/HeroSummary";
import { useEffect, useState } from "react";
import {
  Check,
  Captions,
  Film,
  HardDrive,
  Languages,
  Play,
  RotateCcw,
  RotateCw,
  Trash2,
  Users,
  Volume2,
  X,
} from "lucide-react";
import { useNavigate, useParams } from "react-router";
import { api, type MediaProbe, type ProgressResponse, type SubtitleTrackResponse } from "@/api";
import { useActivity, useRefreshActivity } from "@/app/Activity";
import { useCurrentUser } from "@/app/CurrentUser";
import { paths } from "@/app/paths";
import { Notice } from "@/components/feedback/Notice";
import { HeroSkeleton } from "@/components/media/HeroSkeleton";
import { HeroFrame } from "@/components/media/HeroFrame";
import { useHeroTrailer } from "@/components/media/useHeroTrailer";
import hero from "@/components/media/Hero.module.scss";
import { CastRail, CastRailSkeleton } from "@/components/media/CastRail";
import { itemCard } from "@/components/media/cardModels";
import { MediaCard } from "@/components/media/MediaCard";
import { MediaRail } from "@/components/media/MediaRail";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { Skeleton } from "@/components/ui/Skeleton";
import { useLibrary } from "@/hooks/useLibrary";
import { artStyle } from "@/lib/art";
import { cx } from "@/lib/cx";
import { formatBytes, formatClock, formatDuration } from "@/lib/format";
import { CONTINUE_MIN_SECS, watchedPercent, type LibraryItem } from "@/lib/library";
import { clearExploreSessionCache } from "@/pages/explore/exploreCache";
import {
  findTranslateJob,
  hasEnglishTrack,
  hasVietnameseTrack,
  rememberTranslation,
  translateStageLabel,
} from "@/pages/queue/chapterScan";
import { CreateRoomModal } from "@/pages/rooms/CreateRoomModal";
import styles from "./MoviePage.module.scss";

export function MoviePage() {
  const { movieId = "" } = useParams();
  const { status, error, reload, library, forgetProgress } = useLibrary();
  const item = library?.items.find((candidate) => candidate.id === movieId && candidate.kind === "movie");

  if (status === "loading")
    return (
      <>
        <HeroSkeleton label="Loading the movie" />
        <div className={cx("container", styles.details)}>
          <Skeleton style={{ width: "10rem", height: 26 }} />
          <InfoSkeleton />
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
          title="This movie could not be loaded."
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
  if (!library || !item) {
    return (
      <div className={cx("container", styles.message)}>
        <Notice
          title="This movie is not on the server any more."
          action={
            <ButtonLink to={paths.movies} variant="secondary">
              All movies
            </ButtonLink>
          }
        >
          Its file may have been moved or renamed. Go back to the library to find it again.
        </Notice>
      </div>
    );
  }

  const others = library.movies.filter((movie) => movie.id !== item.id).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <MovieDetails
      key={item.id}
      item={item}
      items={library.items}
      progress={library.progressById.get(item.id)}
      others={others}
      progressById={library.progressById}
      onForget={forgetProgress}
      onDeleted={reload}
    />
  );
}

interface MovieDetailsProps {
  item: LibraryItem;
  items: readonly LibraryItem[];
  progress: ProgressResponse | undefined;
  others: readonly LibraryItem[];
  progressById: ReadonlyMap<string, ProgressResponse>;
  onForget: (movieId: string) => Promise<void>;
  onDeleted: () => void;
}

function MovieDetails({ item, items, progress, others, progressById, onForget, onDeleted }: MovieDetailsProps) {
  const navigate = useNavigate();
  const { can } = useCurrentUser();
  const title = item.title;
  const backdrop = title?.backdrop_url ?? null;
  const [logoFailed, setLogoFailed] = useState(false);
  const trailer = useHeroTrailer(title?.trailer_key || title?.tmdb_id ? title.id : undefined, title?.trailer_key);
  const [probe, setProbe] = useState<MediaProbe | null>(null);
  const [subtitles, setSubtitles] = useState<SubtitleTrackResponse[] | null>(null);
  const [probeLoading, setProbeLoading] = useState(true);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [translateSubmitting, setTranslateSubmitting] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [watchTogetherOpen, setWatchTogetherOpen] = useState(false);
  const activity = useActivity();
  const refreshActivity = useRefreshActivity();
  const translateConfigured = can("subtitle_translate") && Boolean(activity?.subtitle_translate?.configured);
  const translateJob = findTranslateJob(activity?.subtitle_translate, item.id);
  const translateRunning = Boolean(
    translateJob &&
    (translateJob.status === "queued" || translateJob.status === "extracting" || translateJob.status === "running"),
  );
  const canTranslateVi =
    translateConfigured && subtitles !== null && !hasVietnameseTrack(subtitles) && hasEnglishTrack(subtitles);

  useEffect(() => {
    if (translateJob?.status !== "done") return;
    api.listSubtitles(item.id).then(setSubtitles, () => undefined);
  }, [item.id, translateJob?.job_id, translateJob?.status]);

  const handleTranslateVi = async () => {
    setTranslateSubmitting(true);
    setTranslateError(null);
    try {
      rememberTranslation(await api.translateSubtitle(item.id));
      refreshActivity();
    } catch (cause) {
      setTranslateError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setTranslateSubmitting(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    setProbeLoading(true);
    Promise.allSettled([
      api.probeMovie(item.id, controller.signal),
      api.listSubtitles(item.id, controller.signal),
    ]).then(([probeResult, subsResult]) => {
      if (controller.signal.aborted) return;
      setProbe(probeResult.status === "fulfilled" ? probeResult.value : null);
      setSubtitles(subsResult.status === "fulfilled" ? subsResult.value : null);
      setProbeLoading(false);
    });
    return () => controller.abort();
  }, [item.id]);

  const resumable = Boolean(progress && !progress.finished && progress.position_secs >= CONTINUE_MIN_SECS);
  const percent = progress ? watchedPercent(progress) : 0;
  const remainingSecs = progress ? Math.max(0, progress.duration_secs - progress.position_secs) : 0;
  const runtimeSecs =
    probe && probe.duration_secs > 0 ? probe.duration_secs : item.runtimeMins ? item.runtimeMins * 60 : null;
  const textSubtitles = subtitles?.filter((track) => track.is_text) ?? [];
  const bitmapSubtitles = subtitles?.filter((track) => !track.is_text) ?? [];

  const handleClearProgress = async () => {
    setClearing(true);
    setClearError(null);
    try {
      await onForget(item.id);
    } catch (cause) {
      setClearError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setClearing(false);
    }
  };

  const handleDeleteMovie = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteMovie(item.id);
      clearExploreSessionCache();
      onDeleted();
      navigate(paths.movies, { replace: true });
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : String(cause));
      setDeleting(false);
    }
  };

  return (
    <article style={artStyle(item.name)}>
      <HeroFrame
        seed={item.name}
        poster={title?.poster_url ?? null}
        backdrop={backdrop}
        trailer={trailer}
        aria-label={item.name}
      >
        <h1 className={hero.title}>
          {title?.logo_url && !logoFailed ? (
            <img className={hero.logo} src={title.logo_url} alt={item.name} onError={() => setLogoFailed(true)} />
          ) : (
            item.name
          )}
        </h1>
        <span aria-hidden className={hero.underline} />

        <ul className={hero.meta}>
          {item.year && <li>{item.year}</li>}
          {runtimeSecs && <li>{formatDuration(runtimeSecs)}</li>}
          <li><Rating score={title?.score} /></li>
          {item.quality && <li className={styles.quality}>{item.quality}</li>}
          <li>{formatBytes(item.sizeBytes)}</li>
          <li><ImdbLink id={title?.imdb_id} name={title?.source_name || item.name} /></li>
          {progress?.finished && (
            <li>
              <Badge tone="success" icon={Check}>
                Watched
              </Badge>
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

        {title?.overview && <HeroSummary key={title.overview} text={title.overview} />}

        {resumable && progress && (
          <div className={styles.progressWrap}>
            <ProgressBar value={percent} label={`${Math.round(percent)}% watched`} />
            <p className={styles.progressText}>
              Stopped at {formatClock(progress.position_secs)} · {formatDuration(remainingSecs)} left
            </p>
          </div>
        )}

        <div className={hero.actions}>
          <ButtonLink to={paths.watch(item.id)} size="lg" icon={Play}>
            {resumable && progress ? `Resume at ${formatClock(progress.position_secs)}` : "Play"}
          </ButtonLink>
          {resumable && (
            <ButtonLink to={paths.watch(item.id, { startOver: true })} size="lg" variant="secondary" icon={RotateCcw}>
              Start over
            </ButtonLink>
          )}
          {can("create_rooms") && (
            <Button
              size="lg"
              variant="secondary"
              icon={Users}
              onClick={() => setWatchTogetherOpen(true)}
            >
              Watch together
            </Button>
          )}
          {trailer.button}
          <Favorite card={itemCard(item)} kind="movie" tmdb={title?.tmdb_id} />
          {translateRunning && translateJob ? (
            <ButtonLink to={paths.status} size="lg" variant="secondary" icon={Languages}>
              {translateStageLabel(translateJob.stage, translateJob.progress_text)} ·{" "}
              {Math.round(translateJob.progress * 100)}%
            </ButtonLink>
          ) : canTranslateVi ? (
            <Button
              size="lg"
              variant="secondary"
              icon={Languages}
              disabled={translateSubmitting}
              onClick={() => void handleTranslateVi()}
            >
              {translateSubmitting ? "Queueing…" : "Translate VI"}
            </Button>
          ) : null}
          {progress && (
            <Button variant="ghost" size="lg" icon={X} disabled={clearing} onClick={() => void handleClearProgress()}>
              {clearing ? "Clearing…" : progress.finished ? "Mark unwatched" : "Clear progress"}
            </Button>
          )}
          {can("delete_media") && !confirmDelete && (
            <Button
              variant="ghost"
              size="lg"
              icon={Trash2}
              onClick={() => {
                setConfirmDelete(true);
                setDeleteError(null);
              }}
            >
              Remove
            </Button>
          )}
        </div>
        {confirmDelete && (
          <div className={styles.deleteConfirm} role="alertdialog" aria-label="Confirm remove movie">
            <p className={styles.deleteConfirmText}>
              Delete <strong>{item.name}</strong> permanently from disk, downloads, and HolyArrs?
            </p>
            <div className={styles.deleteConfirmActions}>
              <Button
                size="sm"
                variant="danger"
                icon={Trash2}
                disabled={deleting}
                onClick={() => void handleDeleteMovie()}
              >
                {deleting ? "Deleting…" : "Delete permanently"}
              </Button>
              <Button size="sm" variant="secondary" disabled={deleting} onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}
        {deleteError && <p className={styles.inlineError}>{deleteError}</p>}
        {clearError && <p className={styles.inlineError}>{clearError}</p>}
        {translateError && <p className={styles.inlineError}>{translateError}</p>}
      </HeroFrame>

      <section className={cx("container", styles.details)} aria-labelledby="media-info-title">
        <h2 id="media-info-title" className={styles.sectionTitle}>
          <Local text="Media details"/>
        </h2>

        {probeLoading ? (
          <InfoSkeleton />
        ) : (
          <div className={styles.infoGrid}>
            <div className={styles.infoCard}>
              <p className={styles.infoHeading}>
                <Film aria-hidden />
                Video
              </p>
              {probe ? (
                <dl className={styles.specs}>
                  <div>
                    <dt><Local text="Resolution"/></dt>
                    <dd>
                      {probe.resolution.width} × {probe.resolution.height}
                    </dd>
                  </div>
                  <div>
                    <dt>Codec</dt>
                    <dd>{formatCodec(probe.video_codec)}</dd>
                  </div>
                  <div>
                    <dt><Local text="Frame rate"/></dt>
                    <dd>{probe.fps > 0 ? `${probe.fps.toFixed(probe.fps % 1 === 0 ? 0 : 2)} fps` : "—"}</dd>
                  </div>
                  <div>
                    <dt><Local text="Container"/></dt>
                    <dd>{probe.container.split(",")[0]?.toUpperCase() || probe.container}</dd>
                  </div>
                </dl>
              ) : (
                <p className={styles.infoMuted}>Video details are not available right now.</p>
              )}
            </div>

            <div className={styles.infoCard}>
              <p className={styles.infoHeading}>
                <Volume2 aria-hidden />
                Audio {probe ? `(${probe.audio_tracks.length})` : ""}
              </p>
              {probe && probe.audio_tracks.length > 0 ? (
                <ul className={styles.trackList}>
                  {probe.audio_tracks.map((track) => (
                    <li key={track.track_id}>
                      <span>{formatAudioTrack(track)}</span>
                      {track.is_default && <Badge tone="accent"><Local text="Default"/></Badge>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.infoMuted}>No audio track details available.</p>
              )}
            </div>

            <div className={styles.infoCard}>
              <p className={styles.infoHeading}>
                <Captions aria-hidden />
                <Local text="Subtitles"/> {subtitles ? `(${textSubtitles.length})` : ""}
              </p>
              {textSubtitles.length > 0 ? (
                <ul className={styles.subChips}>
                  {textSubtitles.map((track) => (
                    <li key={track.track_id} className={styles.subChip}>
                      <span>{track.label}</span>
                      {track.offset_ms !== 0 && <Badge tone="glow">{formatOffsetShort(track.offset_ms)}</Badge>}
                      {track.is_default && <Badge tone="accent"><Local text="Default"/></Badge>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.infoMuted}>
                  {bitmapSubtitles.length > 0
                    ? "Only image-based subtitles are in this file; text subtitles are needed in the browser."
                    : "No subtitles found for this movie."}
                </p>
              )}
            </div>

            <div className={styles.infoCard}>
              <p className={styles.infoHeading}>
                <HardDrive aria-hidden />
                File
              </p>
              <dl className={styles.specs}>
                <div>
                  <dt><Local text="Filename"/></dt>
                  <dd className={styles.filename}>{item.source.filename}</dd>
                </div>
                <div>
                  <dt><Local text="Size"/></dt>
                  <dd>{formatBytes(item.sizeBytes)}</dd>
                </div>
                {probe && probe.total_bitrate_bps > 0 && (
                  <div>
                    <dt><Local text="Bitrate"/></dt>
                    <dd>{(probe.total_bitrate_bps / 1_000_000).toFixed(1)} Mbps</dd>
                  </div>
                )}
              </dl>
            </div>
          </div>
        )}
      </section>

      {title && title.cast.length > 0 && (
        <div className={cx("container", styles.castWrap)}>
          <CastRail people={title.cast} />
        </div>
      )}

      {others.length > 0 && (
        <div className={cx("container", styles.more)}>
          <MediaRail title="More movies" subtitle="Other films on your server." total={others.length}>
            {others.map((movie) => (
              <MediaCard key={movie.id} data={itemCard(movie, progressById.get(movie.id))} size="lg" />
            ))}
          </MediaRail>
        </div>
      )}

      {watchTogetherOpen && (
        <CreateRoomModal
          items={items}
          progressById={progressById}
          initialMediaId={item.id}
          onClose={() => setWatchTogetherOpen(false)}
        />
      )}
    </article>
  );
}

function formatCodec(codec: unknown): string {
  if (typeof codec === "string") {
    const map: Record<string, string> = {
      H264: "H.264",
      Hevc: "HEVC",
      Vp9: "VP9",
      Av1: "AV1",
      Aac: "AAC",
      Opus: "Opus",
      Ac3: "AC-3",
      Eac3: "E-AC-3",
      Dts: "DTS",
      Mp3: "MP3",
    };
    return map[codec] ?? codec;
  }
  if (codec && typeof codec === "object" && "Other" in codec) {
    return String((codec as { Other: unknown }).Other).toUpperCase();
  }
  return "Unknown";
}

function formatAudioTrack(track: MediaProbe["audio_tracks"][number]): string {
  const parts: string[] = [];
  if (track.language) parts.push(track.language.toUpperCase());
  if (track.title && track.title.toLowerCase() !== track.language?.toLowerCase()) parts.push(track.title);
  if (parts.length === 0) parts.push(`Track ${track.track_id + 1}`);
  parts.push(formatCodec(track.codec));
  if (track.channels) {
    const ch = track.channels === 6 ? "5.1" : track.channels === 8 ? "7.1" : `${track.channels}.0`;
    if (!track.title?.includes(ch)) parts.push(ch);
  }
  return parts.join(" · ");
}

function formatOffsetShort(ms: number): string {
  return `${ms > 0 ? "+" : "−"}${(Math.abs(ms) / 1000).toFixed(1)}s`;
}

function InfoSkeleton() {
  return (
    <div className={styles.infoGrid} role="status">
      <span className="visually-hidden">Loading media details</span>
      <Skeleton className={styles.infoSkeleton} />
      <Skeleton className={styles.infoSkeleton} />
      <Skeleton className={styles.infoSkeleton} />
    </div>
  );
}
