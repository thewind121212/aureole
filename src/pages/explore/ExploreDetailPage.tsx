import { HeroDownload } from "@/components/media/HeroDownload";
import { Favorite } from "@/components/media/Favorite";
import { ChoiceGroup } from "@/components/ui/ChoiceGroup";
import seriesStyles from "../show/ShowPage.module.scss";
import { EpisodeDownload, SeasonDownload, TransferLink } from "@/components/media/SeasonDownload";
import { useCurrentUser } from "@/app/CurrentUser";
import { preferredSeason, rememberSeason, streamHistory } from "@/lib/series";
import { ImdbLink, Rating } from "@/components/media/TitleMetadata";
import { Metadata } from "@/app/Metadata";
import { displayTitle, label, useLanguage, Local, type Language } from "@/app/Language";
import { HeroSummary } from "@/components/media/HeroSummary";
import { CastRail } from "@/components/media/CastRail";
import { downloadJob } from "@/components/media/DownloadButton";
import { HeroFrame } from "@/components/media/HeroFrame";
import { useHeroTrailer } from "@/components/media/useHeroTrailer";
import hero from "@/components/media/Hero.module.scss";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  Globe2,
  ListVideo,
  Play,
  Radio,
  RotateCw,
} from "lucide-react";
import { Link, Navigate, useParams } from "react-router";
import {
  api,
  type DownloadSummary,
  type ExploreEpisodeItem,
  type ExploreRadioResponse,
  type ExploreSeasonEpisodesResponse,
  type ExploreSeasonSummary,
  type ExploreTag,
} from "@/api";
import { useActivity } from "@/app/Activity";
import { paths } from "@/app/paths";
import { Notice } from "@/components/feedback/Notice";
import { ExploreCard as MediaCard } from "./AvailableCard";
import { useSearchLibrary } from "@/pages/search/SearchLibrary";
import { PosterArt } from "@/components/media/PosterArt";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonAnchor, ButtonLink } from "@/components/ui/Button";
import { cx } from "@/lib/cx";
import { formatDuration } from "@/lib/format";
import { downloadLabel, episodeCode, seasonTransfer } from "@/lib/library";
import { getCachedRadio, getCachedSeasonEpisodes, setCachedRadio, setCachedSeasonEpisodes } from "./exploreCache";
import { exploreToMediaCard, radioToMediaCard } from "./exploreCard";
import { ExploreDetailSkeleton, ExploreEpisodesSkeleton } from "./ExploreSkeletons";
import styles from "./ExploreDetailPage.module.scss";

const airDateFormat = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" });

function formatEpisodeAirDate(raw?: string): string | null {
  if (!raw) return null;
  const parsed = new Date(`${raw}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  return airDateFormat.format(parsed);
}

// Different catalog sources can supply both the translated and original genre.
function localizedTags(tags: ExploreTag[], language: Language) {
  const unique = new Map<string, ExploreTag>();
  for (const tag of tags) {
    const name = label(tag.name.trim(), language);
    const key = name.normalize("NFC").toLowerCase();
    if (name && !unique.has(key)) unique.set(key, { ...tag, name });
  }
  return [...unique.values()];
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

  const [episodesCache, setEpisodesCache] = useState<Record<string, ExploreSeasonEpisodesResponse>>({});
  const [episodesLoading, setEpisodesLoading] = useState(false);
  const [episodesError, setEpisodesError] = useState<string | null>(null);
  const [episodesRetryTick, setEpisodesRetryTick] = useState(0);

  const activity = useActivity();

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

  const { user } = useCurrentUser();
  const history = useMemo(() => streamHistory(user?.id), [user?.id, slug]);
  const seriesId = data?.seed.tmdb_id && data.seed.tmdb_id !== "0" ? data.seed.tmdb_id : "explore:" + slug;
  const sources = Object.fromEntries(seasonList.map(s => [s.season_num || 1, s.slug]));
  const preferred = useMemo(() => preferredSeason(user?.id, seriesId, sources, history), [user?.id, seriesId, data, history]);
  const [selected, setSelected] = useState<string>();
  const initial = seasonList.find(s => (s.season_num || 1) === preferred) ?? seasonList[0];
  const chosen = seasonList.find(s => s.slug === selected) ?? initial;
  const { lookup } = useSearchLibrary();
  useEffect(() => {
    setSelected(undefined);
    setEpisodesError(null);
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

  const expandedSeason = chosen;
  const expandedSeasonSlug = chosen?.slug;
  const activePanelSlug = expandedSeasonSlug;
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
            <Button variant="secondary" icon={RotateCw} onClick={() => setRetryTick((n) => n + 1)}>
              Try again
            </Button>
          }
        >
          {error ?? "Title not found."}
        </Notice>
      </div>
    );
  }

  const { seed, local_path, holyarrs_url, radio } = data;
  const match = lookup(seed)?.card;
  if (match && !match.downloading) return <Navigate replace to={match.to} />;
  if (local_path && /^\/(movies|shows)\//.test(local_path)) return <Navigate replace to={local_path} />;
  const vi = language === "vi";
  const name = displayTitle(seed, language);
  const original = seed.origin_name?.trim();
  const showOriginal = vi && original && original.localeCompare(name.trim(), language, { sensitivity: "accent" }) !== 0;
  const genres = localizedTags(seed.genres, language);
  const countries = localizedTags(seed.countries, language);
  const duration = seed.duration.trim();
  const audio = seed.lang.trim();
  const facts = [
    seed.year > 0 && seed.year,
    vi ? duration.replace(/\bmins?\.?$/i, "phút") : duration.replace(/phút/gi, "min").replace(/tập/gi, "episode"),
    !vi && /^vietsub$/i.test(audio) ? "Vietnamese subtitles" : label(audio, language),
  ].filter(Boolean).join(" · ");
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
  const downloads = activity?.downloads ?? [];
  const titleId = data.holyarrs_status?.holyarrs_id ?? downloads.find(d =>
    Number(seed.tmdb_id) > 0 && d.kind === seed.kind && d.tmdb_id === seed.tmdb_id
  )?.title_id;
  const transfer = downloads.find(d => d.title_id === titleId);
  const queue = activity?.explore_downloads;
  const slugs = new Set([seed.slug, ...seasonList.map(s => s.slug)]);
  const job = [queue?.active, ...(queue?.queued ?? [])].find(j => j && slugs.has(j.slug)) ?? undefined;
  const firstSeason = initial && (episodesCache[initial.slug] ?? getCachedSeasonEpisodes(initial.slug));
  const first = firstSeason?.episodes.find(ep => ep.downloadable && !ep.local_movie_id);
  const expandedEpisodes = cachedEpisodes?.episodes ?? [];
  const allExpandedOnServer = expandedEpisodes.length > 0 && expandedEpisodes.every((ep) => Boolean(ep.local_movie_id));

  return (
    <>
      <HeroFrame
        seed={seed.name}
        poster={seed.poster ?? null}
        backdrop={seed.backdrop}
        trailer={trailer}
        aria-label={name}
      >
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
        <div className={styles.heading}>
          <h1 className={hero.title}>{name}</h1>
          {showOriginal && <p className={styles.seedOrigin}>{original}</p>}
        </div>
        <span className={hero.underline} aria-hidden />
        <div className={styles.badges}>
          <Rating score={seed.rating} votes={seed.vote_count} />
          <ImdbLink id={seed.imdb_id} name={original || seed.name} />
          {facts && <span className={styles.facts}>{facts}</span>}
        </div>

        {(genres.length > 0 || countries.length > 0) && (
          <div className={styles.clickableTags}>
            {genres.map((g) => (
              <Link key={g.slug} to={`${paths.allMovie}?genres=${encodeURIComponent(g.slug)}`}>
                <Badge className={styles.filterBadge} tone="accent">{g.name}</Badge>
              </Link>
            ))}
            {countries.map((c) => (
              <Link key={c.slug} to={`${paths.allMovie}?countries=${encodeURIComponent(c.slug)}`}>
                <Badge className={styles.filterBadge} tone="country" icon={Globe2}>{c.name}</Badge>
              </Link>
            ))}
          </div>
        )}

        {seed.overview && <HeroSummary key={seed.overview} text={seed.overview} />}

        <div className={hero.actions}>
          <HeroDownload title={seed} holyUrl={holyarrs_url} slug={initial?.slug ?? seed.slug}
            season={initial ? initial.season_num || 1 : undefined} first={first}
            transfer={transfer} job={job}
            progress={data.holyarrs_status?.downloading && !activity ? data.holyarrs_status.download_progress : undefined}
            loading={!!initial && !firstSeason && !episodesError && initial.slug === chosen?.slug} />
          {initial && <ButtonAnchor href="#episodes" variant="secondary" size="lg" icon={ListVideo}>
            <Local text="Episodes" />
          </ButtonAnchor>}
          {trailer.button}
          <Favorite key={seed.slug} card={exploreToMediaCard(seed)} kind={seed.kind} tmdb={seed.tmdb_id} />
        </div>
      </HeroFrame>
      <div className={cx("container", styles.page)}>
        {expandedSeason && (
          <section id="episodes" className={styles.seasonsSection} aria-label="Seasons">
            <div className={seriesStyles.episodesHeader}>
              <h2 className={seriesStyles.episodesTitle}><Local text="Episodes" /></h2>
              {seasonList.length > 1 && <ChoiceGroup label="Season" value={expandedSeason.slug}
                choices={seasonList.map(s => {
                  const number = s.season_num || 1;
                  const ha = seasonTransfer(downloads, titleId, number);
                  const direct = downloadJob(queue, s.slug);
                  const status = ha ? downloadLabel(ha, vi) : direct?.status === "downloading"
                    ? Math.floor(direct.progress * 100) + "%" : "";
                  return { value: s.slug, label: (vi ? "Mùa " : "Season ") + number + (status ? " · " + status : "") };
                })}
                onChange={value => {
                  const current = seasonList.find(s => s.slug === value);
                  if (current) rememberSeason(user?.id, seriesId, current.season_num || 1);
                  setSelected(value);
                }} />}
              <div className={seriesStyles.episodeActions}>
                <SeasonDownload key={expandedSeason.slug} season={expandedSeason.season_num || 1}
                  holyUrl={holyarrs_url} titleId={titleId} complete={allExpandedOnServer}
                  slug={expandedEpisodes.some(ep => ep.downloadable && !ep.local_movie_id) ? expandedSeason.slug : undefined} />
              </div>
            </div>
            {episodesLoading || (!cachedEpisodes && !episodesError) ? (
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
                  return (
                    <li
                      key={`${ep.index}:${ep.slug}`}
                      className={styles.episodeItem}
                      style={{ "--ep-i": Math.min(idx, 12) } as CSSProperties}
                    >
                      <ExploreDownloadEpisodeRow
                        episode={ep} holyUrl={holyarrs_url} titleId={titleId}
                        transfer={downloads.find(d => d.title_id === titleId && d.episodes.some(item =>
                          item.season === (expandedSeason.season_num || 1) && item.episode === ep.number))}
                        seasonSlug={expandedSeason.slug}
                        seasonNum={cachedEpisodes?.season_num ?? expandedSeason.season_num ?? 1}
                        showName={displayTitle(seed,language)}
                        fallbackArt={seed.backdrop || seed.poster}
                      />
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        )}
        <CastRail people={people} from={seed.slug} />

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

interface ExploreDownloadEpisodeRowProps {
  episode: ExploreEpisodeItem;
  holyUrl?: string;
  titleId?: number;
  transfer?: DownloadSummary;
  seasonSlug: string;
  seasonNum: number;
  showName: string;
  fallbackArt: string;
}

function ExploreDownloadEpisodeRow({
  episode, holyUrl, titleId,
  transfer,
  seasonSlug,
  seasonNum,
  showName,
  fallbackArt,
}: ExploreDownloadEpisodeRowProps) {
  const code = episodeCode(seasonNum, episode.number);
  const displayName = episode.name || episode.label;
  const meta = [
    formatEpisodeAirDate(episode.air_date),
    episode.runtime_mins ? formatDuration(episode.runtime_mins * 60) : null,
    episode.name && episode.label && episode.label !== episode.name ? episode.label : null,
  ].filter((part): part is string => Boolean(part));

  return (
    <div className={styles.episodeRow}>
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
        {!episode.local_movie_id && transfer && <TransferLink transfer={transfer} />}
        {!episode.local_movie_id && !transfer && episode.downloadable && (
          <EpisodeDownload slug={seasonSlug} index={episode.index} season={seasonNum}
            episode={episode.number} holyUrl={holyUrl} titleId={titleId} />
        )}
        {!episode.local_movie_id && !transfer && !episode.downloadable && <Local text="Unavailable" />}
      </div>
    </div>
  );
}
