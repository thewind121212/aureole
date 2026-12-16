import { knownSeasons } from "@/lib/series";
import { Rating } from "@/components/media/TitleMetadata";
import { Local, useLanguage } from "@/app/Language";
import { Metadata } from "@/app/Metadata";
import { PosterPlaceholders } from "@/components/media/PosterSkeleton";
import { HeroPlaceholder } from "@/components/media/HeroSkeleton";
import { HeroFrame } from "@/components/media/HeroFrame";
import { MobileSpotlight } from "@/components/media/MobileSpotlight";
import { useHeroTrailer } from "@/components/media/useHeroTrailer";
import hero from "@/components/media/Hero.module.scss";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ArrowUpDown, Check, Dices, Info, Play, RotateCw, Shuffle } from "lucide-react";
import { useNavigate } from "react-router";
import { itemCard, showCard, showProgressStats, type MediaCardData } from "@/components/media/cardModels";
import { ExploreCard as MediaCard } from "../explore/AvailableCard";
import { GlobalSearch } from "@/pages/search/GlobalSearch";
import { Notice } from "@/components/feedback/Notice";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { ChoiceGroup, type Choice } from "@/components/ui/ChoiceGroup";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { SelectMenu, type SelectOption } from "@/components/ui/SelectMenu";
import { Skeleton } from "@/components/ui/Skeleton";
import { useSearchLibrary } from "@/pages/search/SearchLibrary";
import { cx } from "@/lib/cx";
import { formatDuration, plural } from "@/lib/format";
import {
  CONTINUE_MIN_SECS,
  isVietnameseMovie,
  type Quality,
} from "@/lib/library";
import styles from "./BrowsePage.module.scss";

const phone = window.matchMedia("(max-width: 767.98px)");
function subscribePhone(update: () => void) {
  phone.addEventListener("change", update);
  return () => phone.removeEventListener("change", update);
}

type Kind = "movies" | "vietnam" | "shows";
/** On phones, Movies and TV Shows share one Library list filtered by section. */
type LibrarySection = "all" | "movies" | "shows";
type StatusFilter = "all" | "in-progress" | "unwatched" | "watched";
type SortMode = "progress" | "newest" | "rating" | "az";

interface BrowseEntry {
  id: string;
  section: "movies" | "shows";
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
  episode?: string | null;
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

const SECTION_KEY = "aureole.library.section";

function readSection(): LibrarySection {
  try {
    const saved = sessionStorage.getItem(SECTION_KEY);
    if (saved === "movies" || saved === "shows") return saved;
  } catch {
    // Ignore private-mode storage failures.
  }
  return "all";
}

function saveSection(section: LibrarySection) {
  try {
    sessionStorage.setItem(SECTION_KEY, section);
  } catch {
    // Ignore private-mode storage failures.
  }
}

const SECTION_CHOICES: readonly Choice<LibrarySection>[] = [
  { value: "all", label: "All" },
  { value: "movies", label: "Movies" },
  { value: "shows", label: "TV Shows" },
];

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
  const {language} = useLanguage();
  const text = copy[kind];
  const mobile = useSyncExternalStore(subscribePhone, () => phone.matches);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sort, setSort] = useState<SortMode>("progress");
  const [spotlightSeed, setSpotlightSeed] = useState(() => Math.random());
  const [spotlightId, setSpotlightId] = useState<string | null>(null);

  useEffect(() => {
    setSpotlightId(null);
    setSpotlightSeed(Math.random());
  }, [kind]);

  const merged = mobile && (kind === "movies" || kind === "shows");
  const [section, setSection] = useState<LibrarySection>(readSection);
  const activeSection: LibrarySection = merged ? section : "all";
  const changeSection = (next: LibrarySection) => {
    setSection(next);
    saveSection(next);
    setSpotlightId(null);
    setSpotlightSeed(Math.random());
  };

  const allEntries = useMemo<BrowseEntry[]>(() => {
    if (!library) return [];
    const movieEntries = (pool: typeof library.movies): BrowseEntry[] =>
      pool.map((item) => {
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
          section: "movies",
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

    const showEntries = (): BrowseEntry[] =>
      library.shows.map((show) => {
        const stats = showProgressStats(show, library.progressById);
        const card = showCard(show, library.progressById);
        const entryStatus: BrowseEntry["status"] = stats.completed
          ? "watched"
          : stats.inProgress
            ? "in-progress"
            : "unwatched";
        const meta = [
          show.title?.year ? String(show.title.year) : "",
          plural(knownSeasons(show).length, "season"),
          show.episodes.length + " downloaded",
        ].filter(Boolean);

        return {
          id: card.id,
          section: "shows",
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
          episode: stats.upNext?.item.episodeCode,
          playLabel: stats.upNext?.resume
            ? `Resume ${stats.upNext.item.episodeCode}`
            : stats.inProgress && stats.upNext
              ? `Next: ${stats.upNext.item.episodeCode}`
              : stats.completed
                ? "Watch again"
                : "Start watching",
        };
      });

    if (merged) return [...movieEntries(library.movies), ...showEntries()];
    if (kind === "shows") return showEntries();
    return movieEntries(kind === "vietnam" ? library.movies.filter(isVietnameseMovie) : library.movies);
  }, [kind, library, merged]);

  const entries = useMemo(
    () => (activeSection === "all" ? allEntries : allEntries.filter((entry) => entry.section === activeSection)),
    [allEntries, activeSection],
  );

  const counts = useMemo(() => {
    let inProgress = 0;
    let watched = 0;
    let unwatched = 0;
    for (const entry of entries) {
      if (entry.status === "in-progress") inProgress += 1;
      else if (entry.status === "watched") watched += 1;
      else unwatched += 1;
    }
    return { total: entries.length, inProgress, watched, unwatched };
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

  const activeStatus: StatusFilter = !mobile && statusChoices.some((c) => c.value === statusFilter) ? statusFilter : "all";

  const visibleEntries = useMemo(() => {
    const filtered = entries.filter((entry) => activeStatus === "all" || entry.status === activeStatus);
    return sortEntries(filtered, sort);
  }, [entries, activeStatus, sort]);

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
    if(language==="vi") {
      const parts = [counts.total + (kind==="shows" ? " phim bộ" : " phim")];
      if(kind==="shows") parts.push(library.shows.reduce((n,s)=>n+s.episodes.length,0)+" tập");
      if(counts.inProgress) parts.push(counts.inProgress+" đang xem");
      if(counts.watched) parts.push(counts.watched+" đã xem");
      return parts;
    }
    const parts = [plural(counts.total, text.noun)];
    if (kind === "shows") {
      const totalEps = library.shows.reduce((sum, s) => sum + s.episodes.length, 0);
      parts.push(plural(totalEps, "episode"));
    }
    if (counts.inProgress > 0) parts.push(`${counts.inProgress} in progress`);
    if (counts.watched > 0) parts.push(`${counts.watched} watched`);
    return parts;
  }, [language, library, counts, kind, text.noun]);

  const spotlightKind = merged && spotlight ? copy[spotlight.section].title : text.title;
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
          mobile={spotlight ? (
            <MobileSpotlight
              heading="h2"
              title={spotlight.title}
              kind={spotlightKind}
              year={spotlight.year}
              score={spotlight.score}
              episode={spotlight.episode}
              playTo={spotlight.playTo}
              resume={spotlight.status === "in-progress"}
              detailsTo={spotlight.to}
              controls={spotlightPool.length > 1 && (
                <IconButton icon={Shuffle} label={language === "vi" ? "Chọn ngẫu nhiên" : "Surprise me"} onClick={shuffleSpotlight} />
              )}
            />
          ) : (
            <HeroPlaceholder compact label={language === "vi" ? "Đang tải phim" : "Loading titles"} />
          )}
          aria-label="Featured pick"
        >
          {spotlight ? (
            <>
              <p className={hero.eyebrow}>
                <Local text={spotlight.status === "in-progress" ? "Continue watching" : "Featured"}/> · <Local text={spotlightKind}/>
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
                <li><Rating score={spotlight.score} /></li>
                {spotlight.genres.length > 0 && <li>{spotlight.genres.join(" · ")}</li>}
                {spotlight.quality && (
                  <li>
                    <Badge tone="glow">{spotlight.quality}</Badge>
                  </li>
                )}
              </ul>
              {spotlight.overview && <p className={cx(hero.summary, hero.overview)}><Metadata text={spotlight.overview}/></p>}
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
            <HeroPlaceholder label={language === "vi" ? "Đang tải phim" : `Loading ${text.title.toLowerCase()}`} />
          )}
          <GlobalSearch />
        </HeroFrame>
      )}
      <div className={cx("container", styles.page)}>
        {status === "loading" && (
          <>
            <Skeleton className={styles.headingSkeleton} />
            <Skeleton className={styles.toolbarSkeleton} />
            <ul className={styles.grid} aria-label={language === "vi" ? "Đang tải phim" : `Loading ${text.title.toLowerCase()}`}>
              <PosterPlaceholders />
            </ul>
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

        {library && allEntries.length === 0 && (
          <Notice
            title={
              merged
                ? language === "vi" ? "Thư viện chưa có phim nào." : "There is nothing in your library yet."
                : text.empty
            }
          />
        )}

        {allEntries.length > 0 && (
          <>
            <header className={styles.header}>
              <div className={styles.headingGroup}>
                <h1 className={styles.title}><Local text={merged ? "Library" : text.title}/></h1>
                {!mobile && summaryParts.length > 0 && (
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

            {allEntries.length > 0 && (
              <div className={styles.toolbar}>
                {merged ? (
                  <ChoiceGroup
                    label="Library section"
                    variant="segmented"
                    choices={SECTION_CHOICES}
                    value={section}
                    onChange={changeSection}
                  />
                ) : (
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
                  </div>
                )}

                <SelectMenu
                  label="Sort order"
                  icon={mobile ? undefined : ArrowUpDown}
                  options={SORT_OPTIONS}
                  value={sort}
                  onChange={setSort}
                  align="right"
                />
              </div>
            )}

            {merged && activeSection !== "all" && entries.length === 0 ? (
              <Notice
                title={
                  language === "vi"
                    ? activeSection === "shows" ? "Chưa có phim bộ nào." : "Chưa có phim lẻ nào."
                    : copy[activeSection].empty
                }
              />
            ) : visibleEntries.length === 0 ? (
              <Notice
                title="Nothing matches those filters."
                action={
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setStatusFilter("all");
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <ul key={`${kind}:${activeSection}:${activeStatus}:${sort}`} className={styles.grid}>
                {visibleEntries.map((entry) => (
                  <li key={entry.id}>
                    <MediaCard data={entry.card} size="lg" showKind={merged && activeSection === "all"} />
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
