import { ImdbLink, Rating } from "@/components/media/TitleMetadata";
import { Metadata } from "@/app/Metadata";
import { displayTitle, useLanguage, Local } from "@/app/Language";
import { HeroSummary } from "@/components/media/HeroSummary";
import { CastRail } from "@/components/media/CastRail";
import { useSessionCache } from "@/app/SessionCache";
import { HeroFrame } from "@/components/media/HeroFrame";
import { useHeroTrailer } from "@/components/media/useHeroTrailer";
import hero from "@/components/media/Hero.module.scss";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Layers,
  Download,
  ExternalLink,
  HardDrive,
  ListVideo,
  Play,
  Radio,
  RotateCw,
  X,
  Zap,
} from "lucide-react";
import { Link, Navigate, useParams } from "react-router";
import {
  api,
  type ExploreDownloadJob,
  type ExploreEpisodeItem,
  type ExploreRadioResponse,
  type ExploreSeasonEpisodesResponse,
  type ExploreSeasonSummary,
} from "@/api";
import { useActivity, useRefreshActivity } from "@/app/Activity";
import { paths } from "@/app/paths";
import { Notice } from "@/components/feedback/Notice";
import { ExploreCard as MediaCard } from "./AvailableCard";
import { useSearchLibrary } from "@/pages/search/SearchLibrary";
import { PosterArt } from "@/components/media/PosterArt";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonAnchor, ButtonLink } from "@/components/ui/Button";
import { cx } from "@/lib/cx";
import { formatDuration } from "@/lib/format";
import { episodeCode } from "@/lib/library";
import { getCachedRadio, getCachedSeasonEpisodes, setCachedRadio, setCachedSeasonEpisodes } from "./exploreCache";
import { exploreKindLabel, radioToMediaCard } from "./exploreCard";
import { ExploreDetailSkeleton, ExploreEpisodesSkeleton } from "./ExploreSkeletons";
import styles from "./ExploreDetailPage.module.scss";

const airDateFormat = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" });

function formatEpisodeAirDate(raw?: string): string | null {
  if (!raw) return null;
  const parsed = new Date(`${raw}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  return airDateFormat.format(parsed);
}

interface TrailEntry {
  slug: string;
  name: string;
}

/** Movie/show discovery detail + on-demand season episode downloads (Vietsub) + Movie Radio. */
export function ExploreDetailPage() {
  const {language} = useLanguage();
  const { slug = "" } = useParams();

  const [data, setData] = useState<ExploreRadioResponse | null>(() => (slug ? getCachedRadio(slug) : null));
  const [loading, setLoading] = useState(() => !(slug && getCachedRadio(slug)));
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [trail, setTrail] = useState<TrailEntry[]>([]);

  // Expanded season panel (collapsed by default; click a season to fetch episodes on demand).
  const [expandedSeasonSlug, setExpandedSeasonSlug] = useState<string | null>(null);
  const [renderedSeasonSlug, setRenderedSeasonSlug] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelSettled, setPanelSettled] = useState(false);
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);
  const [episodesCache, setEpisodesCache] = useState<Record<string, ExploreSeasonEpisodesResponse>>({});
  const [episodesLoading, setEpisodesLoading] = useState(false);
  const [episodesError, setEpisodesError] = useState<string | null>(null);
  const [episodesRetryTick, setEpisodesRetryTick] = useState(0);

  // Smooth open/close animation for the season episode drawer (allows overflow:visible once settled).
  useEffect(() => {
    setOpenMenuKey(null);
    if (expandedSeasonSlug) {
      setRenderedSeasonSlug(expandedSeasonSlug);
      setPanelSettled(false);
      const raf = requestAnimationFrame(() => setPanelOpen(true));
      const settle = window.setTimeout(() => setPanelSettled(true), 360);
      return () => {
        cancelAnimationFrame(raf);
        window.clearTimeout(settle);
      };
    }
    setPanelSettled(false);
    setPanelOpen(false);
    const timer = window.setTimeout(() => setRenderedSeasonSlug(null), 320);
    return () => window.clearTimeout(timer);
  }, [expandedSeasonSlug]);

  // Close any open Download source popover on Escape.
  useEffect(() => {
    if (!openMenuKey) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenuKey(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openMenuKey]);

  // Per-target RoPhim download state (keyed by `${slug}` for full season/movie or `${slug}:${epIdx}`).
  const [startingKey, setStartingKey] = useState<string | null>(null);
  const [localJobs, setLocalJobs] = useState<Record<string, ExploreDownloadJob>>({});
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const activity = useActivity();
  const refreshActivity = useRefreshActivity();

  // Whether the opened movie (or the opened season's first episode) streams in the browser.
  const [streamable, setStreamable] = useState<{ slug: string; ok: boolean } | null>(null);
  const cache = useSessionCache();
  const { lookup } = useSearchLibrary();
  const seedSlug = data?.seed.source === "holyarrs" ? undefined : data?.seed.slug;
  const [request, setRequest] = useState<{ slug: string; state: "pending" | "sent" | "failed" } | null>(null);
  async function requestTitle(target: string) {
    setRequest({ slug: target, state: "pending" });
    try {
      await api.exploreRequestHolyArrs({ slug: target });
      setRequest({ slug: target, state: "sent" });
      refreshActivity();
    } catch {
      setRequest({ slug: target, state: "failed" });
    }
  }
  useEffect(() => {
    if (!seedSlug) return;
    const controller = new AbortController();
    api
      .exploreStream(seedSlug, 0, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        cache.stream = { result, until: Date.now() + 30_000 };
        setStreamable({ slug: seedSlug, ok: true });
      })
      .catch(() => {
        if (!controller.signal.aborted) setStreamable({ slug: seedSlug, ok: false });
      });
    return () => controller.abort();
  }, [seedSlug, cache]);

  useEffect(() => {
    setExpandedSeasonSlug(null);
    setRenderedSeasonSlug(null);
    setPanelOpen(false);
    setEpisodesError(null);
    setDownloadError(null);
    setLocalJobs({});
    window.scrollTo({ top: 0, behavior: "instant" });

    const cached = retryTick === 0 && slug ? getCachedRadio(slug) : null;
    if (cached) {
      setData(cached);
      setLoading(false);
      setError(null);
      setTrail((prev) => {
        const existingIdx = prev.findIndex((item) => item.slug === cached.seed.slug);
        if (existingIdx !== -1) return prev.slice(0, existingIdx + 1);
        return [...prev.slice(-5), { slug: cached.seed.slug, name: cached.seed.name }];
      });
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    api
      .exploreRadio(slug, 24, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setCachedRadio(slug, res);
        setData(res);
        setLoading(false);
        setTrail((prev) => {
          const existingIdx = prev.findIndex((item) => item.slug === res.seed.slug);
          if (existingIdx !== -1) {
            return prev.slice(0, existingIdx + 1);
          }
          return [...prev.slice(-5), { slug: res.seed.slug, name: res.seed.name }];
        });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Could not load movie radio.");
        setLoading(false);
      });

    return () => controller.abort();
  }, [slug, retryTick]);

  const seasonList: ExploreSeasonSummary[] = data && data.seed.source !== "holyarrs" && data.seed.kind !== "movie"
    ? data.seasons.length > 0
      ? data.seasons
      : [
          {
            slug: data.seed.slug,
            source: data.seed.source,
            season_num: 1,
            label: "Season 1",
            year: data.seed.year,
            episode_current: data.seed.episode_current,
            quality: data.seed.quality,
          },
        ]
    : [];

  const activePanelSlug = expandedSeasonSlug ?? renderedSeasonSlug;
  const expandedSeason = activePanelSlug ? (seasonList.find((s) => s.slug === activePanelSlug) ?? null) : null;
  const cachedEpisodes = activePanelSlug
    ? (episodesCache[activePanelSlug] ?? getCachedSeasonEpisodes(activePanelSlug) ?? undefined)
    : undefined;

  // Fetch season episodes on demand when the user clicks a season (never reloads Hero or Radio).
  useEffect(() => {
    if (!expandedSeasonSlug) {
      setEpisodesLoading(false);
      setEpisodesError(null);
      return;
    }
    if (cachedEpisodes) {
      setEpisodesLoading(false);
      setEpisodesError(null);
      return;
    }

    const controller = new AbortController();
    setEpisodesLoading(true);
    setEpisodesError(null);

    api
      .exploreEpisodes(expandedSeasonSlug, expandedSeason?.season_num, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setCachedSeasonEpisodes(expandedSeasonSlug, res);
        setEpisodesCache((prev) => ({ ...prev, [expandedSeasonSlug]: res }));
        setEpisodesLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setEpisodesError(err instanceof Error ? err.message : "Could not load episodes for this season.");
        setEpisodesLoading(false);
      });

    return () => controller.abort();
  }, [expandedSeasonSlug, expandedSeason?.season_num, cachedEpisodes, episodesRetryTick]);

  const handleDownload = async (targetSlug: string, episodeIdx?: number) => {
    const key = episodeIdx !== undefined ? `${targetSlug}:${episodeIdx}` : targetSlug;
    if (startingKey === key) return;
    setStartingKey(key);
    setDownloadError(null);
    try {
      const job = await api.exploreDownload({
        slug: targetSlug,
        ...(episodeIdx !== undefined ? { episode_idx: episodeIdx } : {}),
      });
      setLocalJobs((prev) => ({ ...prev, [key]: job }));
      refreshActivity();
    } catch (err: unknown) {
      setDownloadError(err instanceof Error ? err.message : "Could not start Fast Download.");
    } finally {
      setStartingKey(null);
    }
  };

  const findLiveJob = (targetSlug: string, episodeIdx?: number): ExploreDownloadJob | null => {
    const dlSnap = activity?.explore_downloads;
    const key = episodeIdx !== undefined ? `${targetSlug}:${episodeIdx}` : targetSlug;
    const matches = (j: ExploreDownloadJob | null | undefined): boolean => {
      if (!j || j.slug !== targetSlug) return false;
      if (episodeIdx === undefined) {
        return j.episode_idx === undefined;
      }
      // A full-season job (episode_idx === undefined) covers every episode in that season.
      return j.episode_idx === undefined || j.episode_idx === episodeIdx;
    };

    if (matches(dlSnap?.active)) return dlSnap!.active!;
    const queued = dlSnap?.queued.find((j) => matches(j));
    if (queued) return queued;
    const done = dlSnap?.recent.find((j) => matches(j) && j.status === "done");
    if (done) return done;
    return localJobs[key] ?? (episodeIdx !== undefined ? (localJobs[targetSlug] ?? null) : null);
  };

  const trailer = useHeroTrailer(
    !loading && !error && data && Number(data.seed.tmdb_id) > 0 ? data.seed.slug : undefined,
  );
  if (loading) {
    return <ExploreDetailSkeleton />;
  }

  if (error || !data) {
    return (
      <div className={cx("container", styles.page)}>
        <Notice
          kind="error"
          title="Could not open this Movie Radio."
          action={
            <div className={styles.errorActions}>
              <Button variant="secondary" icon={RotateCw} onClick={() => setRetryTick((n) => n + 1)}>
                Try again
              </Button>
              <ButtonLink to={paths.home} variant="ghost" icon={ArrowLeft}>
                Back to Home
              </ButtonLink>
            </div>
          }
        >
          {error ?? "Title not found."}
        </Notice>
      </div>
    );
  }

  const { seed, moods, local_path, holyarrs_url, radio } = data;
  const match = lookup(seed)?.card;
  if (match && !match.downloading) return <Navigate replace to={match.to} />;
  const isShow = seed.kind === "show";
  const metadataOnly = seed.source === "holyarrs";
  const requestState = request?.slug === seed.slug ? request.state : null;
  const downloading = data.holyarrs_status?.downloading || match?.downloading;
  const vi = language === "vi";
  const people = [...(data.cast ?? [])];
  const names = new Set(people.map(person => person.name.trim().toLowerCase()));
  for (const [credits, role] of [[seed.actors, "actor"], [seed.directors, "Director"]] as const) {
    for (const name of credits) {
      const key = name.trim().toLowerCase();
      if (!key || names.has(key)) continue;
      names.add(key);
      people.push({ name, role, id: data.person_ids?.[name] ?? null, character: null, profile_url: null });
    }
  }
  const movieJob = !isShow ? findLiveJob(seed.slug) : null;
  const expandedSeasonJob = activePanelSlug ? findLiveJob(activePanelSlug) : null;
  const expandedEpisodes = cachedEpisodes?.episodes ?? [];
  const allExpandedOnServer = expandedEpisodes.length > 0 && expandedEpisodes.every((ep) => Boolean(ep.local_movie_id));

  return (
    <>
      <HeroFrame
        seed={seed.name}
        poster={seed.poster ?? null}
        backdrop={seed.backdrop}
        trailer={trailer}
        aria-label={displayTitle(seed,language)}
      >
        <div className={styles.navBar}>
          <Link to={paths.home} className={styles.backLink}>
            <ArrowLeft aria-hidden /> Back to Home
          </Link>

          {trail.length > 1 && (
            <nav className={styles.trail} aria-label="Radio trail">
              <Radio className={styles.trailIcon} aria-hidden />
              {trail.map((step, idx) => (
                <span key={step.slug} className={styles.trailItem}>
                  {idx > 0 && <span className={styles.trailSep}>→</span>}
                  {idx === trail.length - 1 ? (
                    <strong className={styles.trailCurrent}>{step.name}</strong>
                  ) : (
                    <Link to={paths.exploreRadio(step.slug)} className={styles.trailLink}>
                      {step.name}
                    </Link>
                  )}
                </span>
              ))}
            </nav>
          )}
        </div>

        <p className={hero.eyebrow}>
          <Local text="Explore"/> · <Local text={exploreKindLabel(seed)}/>
        </p>
        <h1 className={hero.title}>{displayTitle(seed,language)}</h1>
        <span className={hero.underline} aria-hidden />
        <div className={styles.badges}>
          <Rating score={seed.rating} votes={seed.vote_count} />
          <ImdbLink id={seed.imdb_id} name={seed.origin_name || seed.name} />
          {seed.lang && <Badge tone="neutral"><Local text={seed.lang}/></Badge>}
          {seed.year > 0 && <Badge tone="neutral">{seed.year}</Badge>}
          {seed.duration && <Badge tone="neutral">{seed.duration}</Badge>}
          {moods.map((m) => (
            <Badge key={m} tone="accent">
              {m}
            </Badge>
          ))}
        </div>

        {language === "vi" && seed.origin_name && seed.origin_name !== seed.name && <p className={styles.seedOrigin}>{seed.origin_name}</p>}

        <div className={styles.clickableTags}>
          {seed.genres.map((g) => (
            <Link
              key={g.slug}
              to={`${paths.allMovie}?genres=${encodeURIComponent(g.slug)}`}
              className={styles.tagPill}
            >
              <Local text={g.name}/>
            </Link>
          ))}
          {seed.countries.map((c) => (
            <Link
              key={c.slug}
              to={`${paths.allMovie}?countries=${encodeURIComponent(c.slug)}`}
              className={cx(styles.tagPill, styles.countryPill)}
            >
              <Local text={c.name}/>
            </Link>
          ))}
        </div>

        {seed.overview && <HeroSummary key={seed.overview} text={seed.overview} />}

        <div className={hero.actions}>
          {local_path && (
            <ButtonLink to={local_path} size="lg" variant="secondary" icon={Play}>
              Play from library
            </ButtonLink>
          )}
          {streamable?.slug === seed.slug && streamable.ok && (
            <ButtonLink to={paths.explorePlay(seed.slug)} size="lg" variant="rose" icon={Play}>
              {isShow ? "Play episode 1" : "Play now"}
            </ButtonLink>
          )}

          {trailer.button}
          {metadataOnly && !local_path && (downloading ? (
            <ButtonLink to={paths.status} size="lg" icon={Download}>{vi ? "Đang tải" : "Downloading"}</ButtonLink>
          ) : (
            <Button icon={Download} size="lg" disabled={requestState === "pending" || requestState === "sent"}
              onClick={() => void requestTitle(seed.slug)}>
              {requestState === "sent" ? (vi ? "Đã gửi yêu cầu" : "Requested")
                : requestState === "pending" ? (vi ? "Đang gửi…" : "Requesting…")
                : data.holyarrs_status?.tracked ? (vi ? "Tìm bản tải" : "Search for download")
                : vi ? "Yêu cầu tải về" : "Request download"}
            </Button>
          ))}
          {!metadataOnly && !isShow &&
            !local_path &&
            (movieJob?.status === "downloading" ? (
              <ButtonLink to={paths.status} size="lg" icon={Download}>
                Downloading ({Math.round(movieJob.progress * 100)}%)
              </ButtonLink>
            ) : movieJob?.status === "queued" ? (
              <ButtonLink to={paths.status} variant="secondary" size="lg" icon={Download}>
                Download queued
              </ButtonLink>
            ) : movieJob?.status === "done" ? (
              <Button variant="secondary" size="lg" icon={Check} disabled>
                Saved to server
              </Button>
            ) : (
              <DownloadChoiceMenu
                label="Download"
                size="lg"
                variant={streamable?.slug === seed.slug && streamable.ok ? "secondary" : "primary"}
                align="left"
                open={openMenuKey === `movie:${seed.slug}`}
                onToggle={() => setOpenMenuKey((k) => (k === `movie:${seed.slug}` ? null : `movie:${seed.slug}`))}
                onClose={() => setOpenMenuKey(null)}
                canFastDownload
                starting={startingKey === seed.slug}
                onFastDownload={() => void handleDownload(seed.slug)}
                holyarrsUrl={holyarrs_url}
              />
            ))}

          {(isShow || local_path || metadataOnly) && holyarrs_url && (
            <ButtonAnchor
              href={holyarrs_url}
              target="_blank"
              rel="noopener noreferrer"
              variant={local_path || metadataOnly ? "secondary" : "primary"}
              size="lg"
              trailingIcon={ExternalLink}
            >
              Find in HolyArrs
            </ButtonAnchor>
          )}

          <ButtonAnchor variant="ghost" size="lg" icon={Layers} href="#similar-titles">
            More like that
          </ButtonAnchor>
        </div>

        {!isShow &&
          movieJob &&
          (movieJob.status === "downloading" || movieJob.status === "queued" || movieJob.status === "done") && (
            <p className={styles.holyarrsFeedback}>
              <Check aria-hidden />{" "}
              {movieJob.status === "done"
                ? "Saved directly to your server library (Vietsub)!"
                : movieJob.status === "downloading"
                  ? `Downloading (${Math.round(movieJob.progress * 100)}%) to your server library.`
                  : "Queued for direct download to your server library."}{" "}
              <Link to={paths.status} className={styles.activityLink}>
                View status →
              </Link>
            </p>
          )}

        {requestState === "failed" && <p role="alert" className={styles.holyarrsError}>
          {vi ? "Không gửi được yêu cầu. Hãy thử lại hoặc mở HolyArrs." : "Request failed. Try again or open HolyArrs."}
        </p>}
        {downloadError && <p className={styles.holyarrsError}>{downloadError}</p>}
      </HeroFrame>
      <div className={cx("container", styles.page)}>
        <CastRail people={people} from={seed.slug} />
        {seasonList.length > 0 && (
          <section className={styles.seasonsSection} aria-label="Seasons">
            <div className={styles.seasonsHeader}>
              <h2 className={styles.seasonsTitle}>
                {seasonList.length > 1 ? `Seasons (${seasonList.length})` : "Episodes & Download"}
              </h2>
              <span className={styles.seasonsHint}>Select any season to view all episodes and download in Vietsub</span>
            </div>

            <div className={styles.seasonsList}>
              {seasonList.map((s) => {
                const active = s.slug === expandedSeasonSlug;
                const sJob = findLiveJob(s.slug);
                return (
                  <button
                    key={s.slug}
                    type="button"
                    aria-expanded={active}
                    className={cx(styles.seasonCard, active && styles.seasonCardActive)}
                    onClick={() => {
                      setExpandedSeasonSlug((prev) => (prev === s.slug ? null : s.slug));
                      setDownloadError(null);
                    }}
                  >
                    <div className={styles.seasonThumb} aria-hidden>
                      <PosterArt
                        seed={`${seed.name}-${s.label}`}
                        src={`/api/explore/image/${encodeURIComponent(s.slug)}?kind=poster`}
                        eager
                      />
                    </div>

                    <div className={styles.seasonBody}>
                      <div className={styles.seasonMetaRow}>
                        {s.year > 0 && <span className={styles.seasonPill}>{s.year}</span>}
                        <span className={styles.seasonPill}>Vietsub</span>
                      </div>

                      <div className={styles.seasonTitleBlock}>
                        <span className={styles.seasonLabel}>{s.label}</span>
                        {s.episode_current && (
                          <span className={styles.seasonStatus}>
                            <span className={styles.seasonStatusDot} aria-hidden />
                            {s.episode_current}
                          </span>
                        )}
                      </div>

                      <div className={styles.seasonFooter}>
                        {sJob?.status === "downloading" ? (
                          <Badge tone="glow">Downloading {Math.round(sJob.progress * 100)}%</Badge>
                        ) : sJob?.status === "queued" ? (
                          <Badge tone="accent"><Local text="Queued"/></Badge>
                        ) : active ? (
                          <span className={cx(styles.seasonAction, styles.seasonActionActive)}>
                            <span><Local text="Hide episodes"/></span>
                            <ChevronUp aria-hidden />
                          </span>
                        ) : (
                          <span className={styles.seasonAction}>
                            <ListVideo aria-hidden />
                            <span><Local text="Open episodes"/></span>
                            <ArrowRight className={styles.seasonActionArrow} aria-hidden />
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {expandedSeason && (
              <div className={cx(styles.seasonPanelOuter, panelOpen && styles.seasonPanelOpen)}>
                <div className={cx(styles.seasonPanelInner, panelSettled && styles.seasonPanelSettled)}>
                  <div className={styles.seasonPanel}>
                    <div className={styles.seasonPanelHeader}>
                      <div className={styles.seasonPanelTitleWrap}>
                        <h3 className={styles.seasonPanelTitle}>{expandedSeason.label}</h3>
                        <span className={styles.seasonPanelMeta}>
                          {[
                            cachedEpisodes?.server_name || "Vietsub",
                            expandedEpisodes.length > 0
                              ? `${expandedEpisodes.length} episodes`
                              : expandedSeason.episode_current,
                            expandedSeason.year > 0 ? String(expandedSeason.year) : "",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </div>

                      <div className={styles.seasonPanelActions}>
                        {allExpandedOnServer ? (
                          <Badge tone="success" icon={Check}>
                            All on server
                          </Badge>
                        ) : expandedSeasonJob?.status === "downloading" ? (
                          <ButtonLink to={paths.status} size="sm" icon={Download}>
                            Downloading ({Math.round(expandedSeasonJob.progress * 100)}%)
                          </ButtonLink>
                        ) : expandedSeasonJob?.status === "queued" ? (
                          <ButtonLink to={paths.status} variant="secondary" size="sm" icon={Download}>
                            Queued
                          </ButtonLink>
                        ) : expandedSeasonJob?.status === "done" ? (
                          <Badge tone="success" icon={Check}>
                            Saved to server
                          </Badge>
                        ) : (
                          <DownloadChoiceMenu
                            label="Download Season"
                            size="sm"
                            variant="primary"
                            align="right"
                            open={openMenuKey === `season:${expandedSeason.slug}`}
                            onToggle={() =>
                              setOpenMenuKey((k) =>
                                k === `season:${expandedSeason.slug}` ? null : `season:${expandedSeason.slug}`,
                              )
                            }
                            onClose={() => setOpenMenuKey(null)}
                            canFastDownload={!episodesLoading && expandedEpisodes.length > 0}
                            starting={startingKey === expandedSeason.slug}
                            onFastDownload={() => void handleDownload(expandedSeason.slug)}
                            holyarrsUrl={holyarrs_url}
                          />
                        )}

                        <button
                          type="button"
                          className={styles.closePanelBtn}
                          aria-label="Collapse season episodes"
                          onClick={() => setExpandedSeasonSlug(null)}
                        >
                          <X aria-hidden />
                        </button>
                      </div>
                    </div>

                    {episodesLoading ? (
                      <ExploreEpisodesSkeleton count={4} />
                    ) : episodesError ? (
                      <Notice
                        kind="error"
                        title="Could not load episodes for this season."
                        action={
                          <Button
                            variant="secondary"
                            icon={RotateCw}
                            onClick={() => setEpisodesRetryTick((n) => n + 1)}
                          >
                            Try again
                          </Button>
                        }
                      >
                        {episodesError}
                      </Notice>
                    ) : expandedEpisodes.length === 0 ? (
                      <Notice title="No downloadable Vietsub episodes found for this season." />
                    ) : (
                      <ol key={expandedSeason.slug} className={styles.episodesList}>
                        {expandedEpisodes.map((ep, idx) => {
                          const epMenuKey = `ep:${expandedSeason.slug}:${ep.index}`;
                          const epMenuOpen = openMenuKey === epMenuKey;
                          return (
                            <li
                              key={`${ep.index}:${ep.slug}`}
                              className={cx(styles.episodeItem, epMenuOpen && styles.episodeItemMenuOpen)}
                              style={{ "--ep-i": Math.min(idx, 12) } as CSSProperties}
                            >
                              <ExploreDownloadEpisodeRow
                                episode={ep}
                                seasonSlug={expandedSeason.slug}
                                seasonNum={cachedEpisodes?.season_num ?? expandedSeason.season_num ?? 1}
                                showName={displayTitle(seed,language)}
                                fallbackArt={seed.backdrop || seed.poster}
                                job={findLiveJob(expandedSeason.slug, ep.index)}
                                starting={startingKey === `${expandedSeason.slug}:${ep.index}`}
                                menuOpen={epMenuOpen}
                                onToggleMenu={() => setOpenMenuKey((k) => (k === epMenuKey ? null : epMenuKey))}
                                onCloseMenu={() => setOpenMenuKey(null)}
                                onFastDownload={() => void handleDownload(expandedSeason.slug, ep.index)}
                                holyarrsUrl={holyarrs_url}
                              />
                            </li>
                          );
                        })}
                      </ol>
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        <section id="similar-titles" className={styles.radioSection} aria-label="Similar titles">
          <div className={styles.radioHeader}>
            <div>
              <h2 className={styles.radioTitle}>
                <Radio className={styles.radioTitleIcon} aria-hidden />
                <Local text="More like this"/>
              </h2>
              <p className={styles.radioSubtitle}>
                {language === "vi" ? "Gợi ý dựa trên thể loại, diễn viên và nội dung phim." : "Suggestions based on genre, cast and story."}
              </p>
            </div>
          </div>

          {radio.length === 0 ? (
            <Notice title="No similar movies indexed yet — check back in a moment while the catalog finishes syncing." />
          ) : (
            <ul className={styles.radioGrid}>
              {radio.map((item) => (
                <li key={item.slug}>
                  <MediaCard data={radioToMediaCard(item)} size="lg" />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

interface DownloadChoiceMenuProps {
  label: string;
  size: "sm" | "lg";
  variant: "primary" | "secondary";
  align: "left" | "right";
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  canFastDownload: boolean;
  starting: boolean;
  onFastDownload: () => void;
  holyarrsUrl?: string;
}

/** Single Download button that opens the two download paths: Fast Download (Vietsub) & Get via HolyArrs. */
function DownloadChoiceMenu({
  label,
  size,
  variant,
  align,
  open,
  onToggle,
  onClose,
  canFastDownload,
  starting,
  onFastDownload,
  holyarrsUrl,
}: DownloadChoiceMenuProps) {
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open, onClose]);

  const hasBoth = canFastDownload && Boolean(holyarrsUrl);

  if (!hasBoth) {
    if (canFastDownload) {
      return (
        <Button size={size} variant={variant} icon={Download} disabled={starting} onClick={onFastDownload}>
          {starting ? "Starting..." : label}
        </Button>
      );
    }
    if (holyarrsUrl) {
      return (
        <ButtonAnchor
          href={holyarrsUrl}
          target="_blank"
          rel="noopener noreferrer"
          size={size}
          variant={variant}
          trailingIcon={ExternalLink}
        >
          Find in HolyArrs
        </ButtonAnchor>
      );
    }
    return <Badge tone="neutral">Unavailable</Badge>;
  }

  return (
    <div ref={wrapRef} className={styles.dlMenuWrap}>
      <Button
        size={size}
        variant={variant}
        icon={Download}
        trailingIcon={ChevronDown}
        disabled={starting}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={onToggle}
      >
        {starting ? "Starting..." : label}
      </Button>

      {open && (
        <div
          role="menu"
          className={cx(styles.dlMenuPopover, align === "right" ? styles.dlMenuRight : styles.dlMenuLeft)}
        >
          <button
            type="button"
            role="menuitem"
            className={styles.dlMenuOption}
            onClick={() => {
              onClose();
              onFastDownload();
            }}
          >
            <span className={cx(styles.dlMenuIcon, styles.dlMenuIconFast)} aria-hidden>
              <Zap />
            </span>
            <span className={styles.dlMenuCopy}>
              <span className={styles.dlMenuTitle}>Fast Download</span>
              <span className={styles.dlMenuSub}>Quick Vietsub saved direct to server</span>
            </span>
          </button>

          <a
            href={holyarrsUrl}
            target="_blank"
            rel="noopener noreferrer"
            role="menuitem"
            className={styles.dlMenuOption}
            onClick={onClose}
          >
            <span className={styles.dlMenuIcon} aria-hidden>
              <ExternalLink />
            </span>
            <span className={styles.dlMenuCopy}>
              <span className={styles.dlMenuTitle}>Get from HolyArrs</span>
              <span className={styles.dlMenuSub}>Pick release, quality &amp; audio tracks</span>
            </span>
          </a>
        </div>
      )}
    </div>
  );
}

interface ExploreDownloadEpisodeRowProps {
  episode: ExploreEpisodeItem;
  /** The season's Explore slug, for playing its episodes in the browser. */
  seasonSlug: string;
  seasonNum: number;
  showName: string;
  fallbackArt: string;
  job: ExploreDownloadJob | null;
  starting: boolean;
  menuOpen: boolean;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onFastDownload: () => void;
  holyarrsUrl?: string;
}

function ExploreDownloadEpisodeRow({
  episode,
  seasonSlug,
  seasonNum,
  showName,
  fallbackArt,
  job,
  starting,
  menuOpen,
  onToggleMenu,
  onCloseMenu,
  onFastDownload,
  holyarrsUrl,
}: ExploreDownloadEpisodeRowProps) {
  const code = episodeCode(seasonNum, episode.number);
  const displayName = episode.name || episode.label;
  const meta = [
    formatEpisodeAirDate(episode.air_date),
    episode.runtime_mins ? formatDuration(episode.runtime_mins * 60) : null,
    episode.name && episode.label && episode.label !== episode.name ? episode.label : null,
  ].filter((part): part is string => Boolean(part));

  return (
    <div className={cx(styles.episodeRow, menuOpen && styles.episodeRowMenuOpen)}>
      <div className={styles.episodeStill}>
        <PosterArt ratio="wide" seed={`${showName}-${code}`} caption={code} src={episode.still_url || fallbackArt} />
      </div>

      <div className={styles.episodeText}>
        <p className={styles.episodeHeading}>
          <span className={styles.episodeNumber}>{episode.number}.</span>
          <span className={styles.episodeName}><Metadata text={displayName}/></span>
        </p>
        {meta.length > 0 && (
          <p className={styles.episodeMeta}>
            {meta.map((part) => (
              <span key={part}>{part}</span>
            ))}
          </p>
        )}
        {episode.overview && <p className={styles.episodeOverview}><Metadata text={episode.overview}/></p>}
      </div>

      <div className={styles.episodeAction}>
        {episode.local_movie_id && (
          <ButtonLink to={paths.watch(episode.local_movie_id)} size="sm" variant="secondary" icon={Play}>
            Play from library
          </ButtonLink>
        )}
        {episode.downloadable && (
          <ButtonLink to={paths.explorePlay(seasonSlug, episode.index)} size="sm" variant="rose" icon={Play}>
            Play now
          </ButtonLink>
        )}
        {episode.local_movie_id ? (
          <Badge tone="success" icon={HardDrive}>
            On server
          </Badge>
        ) : job?.status === "downloading" ? (
          <ButtonLink to={paths.status} size="sm" variant="secondary" icon={Download}>
            {Math.round(job.progress * 100)}%
          </ButtonLink>
        ) : job?.status === "queued" ? (
          <Badge tone="accent"><Local text="Queued"/></Badge>
        ) : job?.status === "done" ? (
          <Badge tone="success" icon={Check}>
            Saved
          </Badge>
        ) : (
          <DownloadChoiceMenu
            label="Download"
            size="sm"
            variant="secondary"
            align="right"
            open={menuOpen}
            onToggle={onToggleMenu}
            onClose={onCloseMenu}
            canFastDownload={episode.downloadable}
            starting={starting}
            onFastDownload={onFastDownload}
            holyarrsUrl={holyarrsUrl}
          />
        )}
      </div>
    </div>
  );
}
