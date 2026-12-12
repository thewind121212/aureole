import { HeroPlaceholder } from "@/components/media/HeroSkeleton";
import { HeroFrame } from "@/components/media/HeroFrame";
import { useHeroTrailer } from "@/components/media/useHeroTrailer";
import hero from "@/components/media/Hero.module.scss";
import { useEffect, useMemo, useState } from "react";
import { ArrowUpDown, Check, Dices, Info, Play, RotateCw, Shuffle, Star } from "lucide-react";
import { useNavigate } from "react-router";
import { useActivity } from "@/app/Activity";
import { itemCard, showCard, showProgressStats, type MediaCardData } from "@/components/media/cardModels";
import { DownloadingPosterCard } from "@/components/media/DownloadingPosterCard";
import { MediaCard } from "@/components/media/MediaCard";
import { GlobalSearch } from "@/pages/search/GlobalSearch";
import { Notice } from "@/components/feedback/Notice";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ChoiceGroup, type Choice } from "@/components/ui/ChoiceGroup";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { SelectMenu, type SelectOption } from "@/components/ui/SelectMenu";
import { Skeleton } from "@/components/ui/Skeleton";
import { useSearchLibrary } from "@/pages/search/SearchLibrary";
import { cx } from "@/lib/cx";
import { formatDuration, plural } from "@/lib/format";
import {
  CONTINUE_MIN_SECS,
  QUALITIES,
  downloadBadgeLabel,
  downloadGroupStatus,
  groupDownloads,
  isVietnameseMovie,
  type Quality,
} from "@/lib/library";
import styles from "./BrowsePage.module.scss";

type Kind = "movies" | "vietnam" | "shows";
type StatusFilter = "all" | "in-progress" | "unwatched" | "watched";
type QualityFilter = "all" | Quality;
type SortMode = "progress" | "newest" | "rating" | "az";

interface BrowseEntry {
  id: string;
  /** The HolyArrs title id, to match a download to this card. */
  titleId: number | null;
  card: MediaCardData;
  title: string;
  year: number | null;
  score: number | null;
  quality: Quality | null;
  backdrop: string | null;
  poster: string | null;
  logo: string | null;
  genres: string[];
  overview: string | null;
  meta: string[];
  status: Exclude<StatusFilter, "all">;
  progressPercent?: number;
  progressLabel?: string;
  updatedAt: number;
  to: string;
  playTo?: string;
  playLabel: string;
}

const copy: Record<Kind, { title: string; empty: string; noun: string; downloading: string }> = {
  movies: {
    title: "Movies",
    empty: "There are no movies on this server yet.",
    noun: "movie",
    downloading: "On their way from HolyArrs. Each one is ready to watch the moment it lands.",
  },
  vietnam: {
    title: "Vietnam Movies",
    empty: "There are no Vietnamese movies on this server yet.",
    noun: "movie",
    downloading: "Vietnamese movies on their way from HolyArrs. Ready to watch the moment they land.",
  },
  shows: {
    title: "TV Shows",
    empty: "There are no shows on this server yet.",
    noun: "show",
    downloading: "On their way from HolyArrs. Episodes are ready to watch the moment they land.",
  },
};

const SORT_OPTIONS: readonly SelectOption<SortMode>[] = [
  { value: "progress", label: "In progress first" },
  { value: "newest", label: "Newest" },
  { value: "rating", label: "Top rated" },
  { value: "az", label: "A–Z" },
];

/** Pick a random entry from those that have a banner backdrop (falling back to any entry only if none do). */
function pickRandomSpotlight(entries: readonly BrowseEntry[], seed: number): BrowseEntry | null {
  if (entries.length === 0) return null;
  const withBanner = entries.filter((e) => Boolean(e.backdrop));
  const pool = withBanner.length > 0 ? withBanner : entries;
  return pool[Math.floor(seed * pool.length) % pool.length] ?? null;
}

function sortEntries(entries: readonly BrowseEntry[], mode: SortMode): BrowseEntry[] {
  const rank = (s: BrowseEntry["status"]) => (s === "in-progress" ? 0 : s === "unwatched" ? 1 : 2);
  return [...entries].sort((a, b) => {
    if (mode === "progress") {
      const r = rank(a.status) - rank(b.status);
      if (r !== 0) return r;
      if (a.status === "in-progress" && b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
      return a.title.localeCompare(b.title);
    }
    if (mode === "newest") {
      return (b.year ?? 0) - (a.year ?? 0) || a.title.localeCompare(b.title);
    }
    if (mode === "rating") {
      return (b.score ?? -1) - (a.score ?? -1) || a.title.localeCompare(b.title);
    }
    return a.title.localeCompare(b.title);
  });
}

/** Browse every movie or TV show with a Cinema Spotlight, watch progress, filters and surprise picker. */
export function BrowsePage({ kind }: { kind: Kind }) {
  const { status, error, reload, library, local } = useSearchLibrary();
  const navigate = useNavigate();
  const text = copy[kind];
  const downloads = useActivity()?.downloads;
  const downloadGroups = useMemo(() => {
    if (kind === "vietnam") {
      return groupDownloads(
        (downloads ?? []).filter(
          (download) => download.kind === "movie" && download.original_language?.trim().toLowerCase() === "vi",
        ),
      );
    }
    const wanted = kind === "movies" ? "movie" : "show";
    return groupDownloads((downloads ?? []).filter((download) => download.kind === wanted));
  }, [downloads, kind]);
  const pendingDownloads = useMemo(() => downloadGroups.filter((group) => !group.inLibrary), [downloadGroups]);
  // Titles that can already be played while more of them downloads, by HolyArrs id,
  // so their normal card gets a downloading badge.
  const libraryDownloads = useMemo(() => {
    const byTitle = new Map<number, NonNullable<MediaCardData["downloading"]>>();
    for (const group of downloadGroups) {
      if (group.inLibrary) {
        byTitle.set(group.titleId, { label: downloadBadgeLabel(group), detail: downloadGroupStatus(group) });
      }
    }
    return byTitle;
  }, [downloadGroups]);
  const withDownload = (entry: BrowseEntry): MediaCardData => {
    const downloading = entry.titleId === null ? undefined : libraryDownloads.get(entry.titleId);
    return downloading ? { ...entry.card, downloading } : entry.card;
  };

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [qualityFilter, setQualityFilter] = useState<QualityFilter>("all");
  const [sort, setSort] = useState<SortMode>("progress");
  const [spotlightSeed, setSpotlightSeed] = useState(() => Math.random());
  const [spotlightId, setSpotlightId] = useState<string | null>(null);

  useEffect(() => {
    setSpotlightId(null);
    setSpotlightSeed(Math.random());
  }, [kind]);

  const entries = useMemo<BrowseEntry[]>(() => {
    if (!library) return [];
    if (kind === "movies" || kind === "vietnam") {
      const pool = kind === "vietnam" ? library.movies.filter(isVietnameseMovie) : library.movies;
      return pool.map((item) => {
        const progress = library.progressById.get(item.id);
        const card = itemCard(item, progress);
        const watched = Boolean(progress?.finished);
        const inProgress = Boolean(progress && !watched && progress.position_secs >= CONTINUE_MIN_SECS);
        const entryStatus: BrowseEntry["status"] = watched ? "watched" : inProgress ? "in-progress" : "unwatched";
        const meta = [
          item.year ? String(item.year) : "",
          item.runtimeMins ? formatDuration(item.runtimeMins * 60) : "",
        ].filter(Boolean);

        return {
          id: card.id,
          titleId: item.title?.id ?? null,
          card,
          title: item.name,
          year: item.year,
          score: item.title?.score ?? null,
          quality: item.quality,
          backdrop: item.title?.backdrop_url ?? null,
          poster: item.title?.poster_url ?? null,
          logo: item.title?.logo_url ?? null,
          genres: item.title?.genres.slice(0, 3) ?? [],
          overview: item.overview ?? item.title?.overview ?? null,
          meta,
          status: entryStatus,
          progressPercent: card.progress,
          progressLabel: card.progressLabel,
          updatedAt: progress?.updated_at ?? 0,
          to: card.to,
          playTo: card.playTo,
          playLabel: inProgress ? "Resume" : watched ? "Watch again" : "Play now",
        };
      });
    }

    return library.shows.map((show) => {
      const stats = showProgressStats(show, library.progressById);
      const card = showCard(show, library.progressById);
      const entryStatus: BrowseEntry["status"] = stats.completed
        ? "watched"
        : stats.inProgress
          ? "in-progress"
          : "unwatched";
      const meta = [
        show.title?.year ? String(show.title.year) : "",
        plural(show.seasons.length, "season"),
        plural(show.episodes.length, "episode"),
      ].filter(Boolean);

      return {
        id: card.id,
        titleId: show.title?.id ?? null,
        card,
        title: show.name,
        year: show.title?.year ?? null,
        score: show.title?.score ?? null,
        quality: show.quality,
        backdrop: show.title?.backdrop_url ?? null,
        poster: show.title?.poster_url ?? null,
        logo: show.title?.logo_url ?? null,
        genres: show.title?.genres.slice(0, 3) ?? [],
        overview: show.title?.overview ?? null,
        meta,
        status: entryStatus,
        progressPercent: card.progress,
        progressLabel: card.progressLabel,
        updatedAt: stats.latestUpdatedAt,
        to: card.to,
        playTo: card.playTo,
        playLabel: stats.upNext?.resume
          ? `Resume ${stats.upNext.item.episodeCode}`
          : stats.inProgress && stats.upNext
            ? `Next: ${stats.upNext.item.episodeCode}`
            : stats.completed
              ? "Watch again"
              : "Start watching",
      };
    });
  }, [kind, library]);

  const counts = useMemo(() => {
    let inProgress = 0;
    let watched = 0;
    let unwatched = 0;
    const byQuality = new Map<Quality, number>();
    for (const entry of entries) {
      if (entry.status === "in-progress") inProgress += 1;
      else if (entry.status === "watched") watched += 1;
      else unwatched += 1;
      if (entry.quality) byQuality.set(entry.quality, (byQuality.get(entry.quality) ?? 0) + 1);
    }
    return { total: entries.length, inProgress, watched, unwatched, byQuality };
  }, [entries]);

  const statusChoices = useMemo<Choice<StatusFilter>[]>(() => {
    const list: Choice<StatusFilter>[] = [{ value: "all", label: "All", count: counts.total }];
    if (counts.inProgress > 0) list.push({ value: "in-progress", label: "In progress", count: counts.inProgress });
    if (counts.unwatched > 0 && counts.unwatched < counts.total) {
      list.push({ value: "unwatched", label: "Unwatched", count: counts.unwatched });
    }
    if (counts.watched > 0) list.push({ value: "watched", label: "Watched", count: counts.watched });
    return list;
  }, [counts]);

  const qualityChoices = useMemo<Choice<QualityFilter>[]>(() => {
    const present = QUALITIES.filter((q) => (counts.byQuality.get(q) ?? 0) > 0);
    if (present.length <= 1) return [];
    return [
      { value: "all", label: "Any quality" },
      ...present.map((q) => ({ value: q, label: q, count: counts.byQuality.get(q) ?? 0 })),
    ];
  }, [counts]);

  const activeStatus: StatusFilter = statusChoices.some((c) => c.value === statusFilter) ? statusFilter : "all";
  const activeQuality: QualityFilter =
    qualityFilter === "all" || (counts.byQuality.get(qualityFilter) ?? 0) > 0 ? qualityFilter : "all";

  const visibleEntries = useMemo(() => {
    const filtered = entries.filter((entry) => {
      if (activeStatus !== "all" && entry.status !== activeStatus) return false;
      if (activeQuality !== "all" && entry.quality !== activeQuality) return false;
      return true;
    });
    return sortEntries(filtered, sort);
  }, [entries, activeStatus, activeQuality, sort]);

  const spotlightPool = useMemo(() => {
    const withBanner = entries.filter((e) => Boolean(e.backdrop));
    return withBanner.length > 0 ? withBanner : entries;
  }, [entries]);

  const spotlight = useMemo(() => {
    if (spotlightId) {
      const picked = spotlightPool.find((e) => e.id === spotlightId);
      if (picked) return picked;
    }
    return pickRandomSpotlight(spotlightPool, spotlightSeed);
  }, [spotlightPool, spotlightId, spotlightSeed]);

  const shuffleSpotlight = () => {
    if (spotlightPool.length <= 1) return;
    const candidates = spotlightPool.filter((e) => e.id !== spotlight?.id);
    const next = candidates[Math.floor(Math.random() * candidates.length)];
    if (next) setSpotlightId(next.id);
  };

  const pickForMe = () => {
    if (entries.length === 0) return;
    const unwatchedPool = entries.filter((e) => e.status !== "watched");
    const pool = unwatchedPool.length > 0 ? unwatchedPool : entries;
    const choice = pool[Math.floor(Math.random() * pool.length)];
    if (choice) navigate(choice.to);
  };

  const summaryParts = useMemo(() => {
    if (!library) return [];
    const parts = [plural(counts.total, text.noun)];
    if (kind === "shows") {
      const totalEps = library.shows.reduce((sum, s) => sum + s.episodes.length, 0);
      parts.push(plural(totalEps, "episode"));
    }
    if (counts.inProgress > 0) parts.push(`${counts.inProgress} in progress`);
    if (counts.watched > 0) parts.push(`${counts.watched} watched`);
    return parts;
  }, [library, counts, kind, text.noun]);

  const title = spotlight?.titleId != null ? local.find((e) => e.title?.id === spotlight.titleId)?.title : null;
  const trailer = useHeroTrailer(title?.tmdb_id || title?.trailer_key ? title.id : undefined, title?.trailer_key);
  const [failedLogo, setFailedLogo] = useState<string | null>(null);
  return (
    <>
      {(spotlight || status === "loading") && (
        <HeroFrame
          seed={spotlight?.title ?? "Aureole"}
          poster={spotlight ? (spotlight.poster ?? null) : undefined}
          backdrop={spotlight?.backdrop}
          trailer={trailer}
          aria-label="Featured pick"
        >
          {spotlight ? (
            <>
              <p className={hero.eyebrow}>
                {spotlight.status === "in-progress" ? "Continue watching" : "Featured"} · {text.title}
              </p>
              <h2 className={hero.title}>
                {spotlight.logo && failedLogo !== spotlight.logo ? (
                  <img
                    src={spotlight.logo}
                    alt={spotlight.title}
                    className={hero.logo}
                    onError={() => setFailedLogo(spotlight.logo)}
                  />
                ) : (
                  spotlight.title
                )}
              </h2>
              <span className={hero.underline} aria-hidden />
              <ul className={hero.meta}>
                {spotlight.meta.map((part) => (
                  <li key={part}>{part}</li>
                ))}
                {spotlight.score !== null && (
                  <li>
                    <Star className={hero.star} aria-hidden />
                    {spotlight.score.toFixed(1)}
                  </li>
                )}
                {spotlight.genres.length > 0 && <li>{spotlight.genres.join(" · ")}</li>}
                {spotlight.quality && (
                  <li>
                    <Badge tone="glow">{spotlight.quality}</Badge>
                  </li>
                )}
              </ul>
              {spotlight.overview && <p className={cx(hero.summary, hero.overview)}>{spotlight.overview}</p>}
              {(spotlight.progressPercent !== undefined || spotlight.status === "watched") && (
                <div className={styles.spotlightProgress}>
                  <div className={styles.spotlightProgressRow}>
                    <span className={cx(styles.progressTag, spotlight.status === "watched" && styles.progressDone)}>
                      {spotlight.status === "watched" && <Check aria-hidden />}
                      {spotlight.progressLabel}
                    </span>
                    {spotlight.progressPercent !== undefined && !spotlight.progressLabel?.includes("%") && (
                      <span className={styles.progressPct}>{Math.round(spotlight.progressPercent)}%</span>
                    )}
                  </div>
                  <ProgressBar
                    value={spotlight.status === "watched" ? 100 : (spotlight.progressPercent ?? 0)}
                    label={spotlight.progressLabel ?? "Watch progress"}
                  />
                </div>
              )}

              <div className={hero.actions}>
                {spotlight.playTo && (
                  <ButtonLink to={spotlight.playTo} size="lg" icon={Play}>
                    {spotlight.playLabel}
                  </ButtonLink>
                )}
                <ButtonLink to={spotlight.to} variant="secondary" size="lg" icon={Info}>
                  Details
                </ButtonLink>
                {trailer.button}
                {spotlightPool.length > 1 && (
                  <Button variant="ghost" size="lg" icon={Shuffle} onClick={shuffleSpotlight}>
                    Surprise me
                  </Button>
                )}
              </div>
            </>
          ) : (
            <HeroPlaceholder label={`Loading ${text.title}`} />
          )}
          <GlobalSearch />
        </HeroFrame>
      )}
      <div className={cx("container", styles.page)}>
        {status === "loading" && (
          <>
            <Skeleton className={styles.headingSkeleton} />
            <Skeleton className={styles.toolbarSkeleton} />
            <div className={styles.grid} role="status">
              <span className="visually-hidden">Loading</span>
              {Array.from({ length: 10 }, (_, i) => (
                <Skeleton key={i} className={styles.skeleton} />
              ))}
            </div>
          </>
        )}

        {error && (
          <Notice
            kind="error"
            title="The library could not be loaded."
            action={
              <Button variant="secondary" icon={RotateCw} onClick={reload}>
                Try again
              </Button>
            }
          >
            {error.message}
          </Notice>
        )}

        {library && entries.length === 0 && pendingDownloads.length === 0 && <Notice title={text.empty} />}

        {(entries.length > 0 || pendingDownloads.length > 0) && (
          <>
            <header className={styles.header}>
              <div className={styles.headingGroup}>
                <h1 className={styles.title}>{text.title}</h1>
                {summaryParts.length > 0 && (
                  <p className={styles.summary}>
                    {summaryParts.map((part) => (
                      <span key={part}>{part}</span>
                    ))}
                  </p>
                )}
              </div>

              {entries.length > 1 && (
                <Button variant="secondary" icon={Dices} onClick={pickForMe}>
                  Pick for me
                </Button>
              )}
            </header>

            {entries.length > 0 && (
              <div className={styles.toolbar}>
                <div className={styles.filters}>
                  {statusChoices.length > 1 && (
                    <ChoiceGroup
                      label="Watch status"
                      variant="segmented"
                      choices={statusChoices}
                      value={activeStatus}
                      onChange={setStatusFilter}
                    />
                  )}
                  {qualityChoices.length > 0 && (
                    <ChoiceGroup
                      label="Quality"
                      variant="segmented"
                      choices={qualityChoices}
                      value={activeQuality}
                      onChange={setQualityFilter}
                    />
                  )}
                </div>

                <SelectMenu
                  label="Sort order"
                  icon={ArrowUpDown}
                  options={SORT_OPTIONS}
                  value={sort}
                  onChange={setSort}
                  align="right"
                />
              </div>
            )}

            {visibleEntries.length === 0 &&
            !(activeStatus === "all" && activeQuality === "all" && pendingDownloads.length > 0) ? (
              <Notice
                title="Nothing matches those filters."
                action={
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setStatusFilter("all");
                      setQualityFilter("all");
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <ul key={`${kind}:${activeStatus}:${activeQuality}:${sort}`} className={styles.grid}>
                {visibleEntries.map((entry) => (
                  <li key={entry.id}>
                    <MediaCard data={withDownload(entry)} size="lg" />
                  </li>
                ))}
                {activeStatus === "all" &&
                  activeQuality === "all" &&
                  pendingDownloads.map((group) => (
                    <li key={`dl-${group.titleId}`}>
                      <DownloadingPosterCard group={group} />
                    </li>
                  ))}
              </ul>
            )}
          </>
        )}
      </div>
    </>
  );
}
