import { Local, label, useLanguage } from "@/app/Language";
import { RailSkeleton } from "@/components/media/RailSkeleton";
import { useEffect, useState } from "react";
import { ArrowLeft, Calendar, ExternalLink, Film, MapPin, RotateCw } from "lucide-react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { api, type ExploreKind, type ExploreSort, type ExploreTitle, type PersonSummary } from "@/api";
import { paths } from "@/app/paths";
import { Notice } from "@/components/feedback/Notice";
import { itemCard, showCard, type MediaCardData } from "@/components/media/cardModels";
import { MediaCard } from "@/components/media/MediaCard";
import { MediaRail } from "@/components/media/MediaRail";
import { normalizeSearch } from "@/lib/search";
import { Button, ButtonAnchor, ButtonLink } from "@/components/ui/Button";
import { ChoiceGroup } from "@/components/ui/ChoiceGroup";
import { SelectMenu } from "@/components/ui/SelectMenu";
import { KIND_CHOICES } from "../search/SearchLibrary";
import { HeroFrame } from "@/components/media/HeroFrame";
import { HeroSkeleton } from "@/components/media/HeroSkeleton";
import hero from "@/components/media/Hero.module.scss";
import { useAsync } from "@/hooks/useAsync";
import { getCachedRadio } from "../explore/exploreCache";
import { exploreToMediaCard } from "../explore/exploreCard";
import { ExploreGridSkeleton } from "../explore/ExploreSkeletons";
import catalog from "../explore/ExplorePage.module.scss";
import { useLibrary } from "@/hooks/useLibrary";
import { cx } from "@/lib/cx";
import styles from "./PersonPage.module.scss";

import { useMetadata } from "@/app/Metadata";

function formatBirthday(iso: string, language: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso;
  const date = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(language, { dateStyle: "long" });
}

export function PersonPage() {
  const { personId } = useParams();
  const [params] = useSearchParams();
  const name = params.get("name")?.trim() ?? "";
  const from = params.get("from") ?? "";
  return <Profile key={JSON.stringify([personId, name, from])} id={personId} credit={name} from={from} />;
}

function Profile({ id, credit, from }: { id?: string; credit: string; from: string }) {
  const navigate = useNavigate();
  const { library, status } = useLibrary();
  const [bioExpanded, setBioExpanded] = useState(false);
  const seed = from ? getCachedRadio(from)?.seed : undefined;
  const matches = (cast: readonly PersonSummary[], name: string) =>
    cast.filter((p) => (id && p.id ? p.id === id : p.name.toLowerCase() === name.toLowerCase()));
  const local = library
    ? [...library.movies, ...library.shows].flatMap((item) => matches(item.title?.cast ?? [], credit))
    : [];
  const possibleIds = new Set(local.flatMap((p) => (p.id ? [p.id] : [])));
  const resolved = id ?? (possibleIds.size === 1 ? [...possibleIds][0] : undefined);
  const profile = useAsync(async (signal) => (resolved ? api.getPerson(resolved, signal) : null), [resolved]);
  const { language } = useLanguage();
  const bio = useMetadata(profile.data?.biography?.trim());
  const filmography = useFilmography(credit || profile.data?.name || local[0]?.name || "");
  if ((!id && status === "loading") || profile.status === "loading")
    return (
      <>
        <HeroSkeleton label="Loading profile" withBackLink />
        <div className={cx("container", styles.body)}>
          <RailSkeleton />
        </div>
      </>
    );
  const person = profile.data;
  const name = person?.name || credit || local[0]?.name;
  if (!name)
    return (
      <div className={cx("container", styles.message)}>
        <Notice
          kind="error"
          title="This person could not be loaded."
          action={
            <Button variant="secondary" icon={RotateCw} onClick={profile.reload}>
              Try again
            </Button>
          }
        />
      </div>
    );

  const onServerCards: (MediaCardData & { year?: number | null; original?: string })[] = [];
  if (library) {
    for (const movie of library.movies) {
      if (movie.title && matches(movie.title.cast, name).length) {
        onServerCards.push({
          ...itemCard(movie, library.progressById.get(movie.id)),
          year: movie.year,
          original: movie.title.source_name,
        });
      }
    }
    for (const show of library.shows) {
      if (show.title && matches(show.title.cast, name).length) {
        onServerCards.push({
          ...showCard(show, library.progressById),
          year: show.title.year,
          original: show.title.source_name,
        });
      }
    }
  }
  const known = person?.known_for ?? [];
  const knownCards = known.map((credit, index): MediaCardData => {
    const title = normalizeSearch(credit.name);
    const matchesTitle = (name: string, year?: number | null) =>
      !!title && normalizeSearch(name) === title && (!credit.year || year === credit.year);
    const owned = onServerCards.filter((card) => matchesTitle(card.original ?? card.title, card.year));
    const remote = filmography.featured.filter(
      (item) => matchesTitle(item.name, item.year) || matchesTitle(item.origin_name ?? "", item.year),
    );
    const match = owned.length === 1 ? owned[0] : remote.length === 1 ? exploreToMediaCard(remote[0]!) : undefined;
    const role = (
      credit.characters.length ? credit.characters : credit.roles.map((role) => label(role, language))
    ).join(", ");
    return {
      ...match,
      id: `credit-${index}`,
      title: match?.title ?? credit.name,
      to: match?.to ?? paths.search(credit.name),
      actionLabel: match ? "Details" : "Search",
      kindLabel: match?.kindLabel ?? "Credit",
      quality: match?.quality ?? null,
      meta: [credit.year ? String(credit.year) : "", role].filter(Boolean),
      art: {
        seed: credit.name,
        title: match?.title ?? credit.name,
        src: credit.poster_url || match?.art.src || credit.backdrop_url,
      },
    };
  });
  const backdrop =
    seed?.backdrop || known.find((c) => c.backdrop_url)?.backdrop_url || filmography.featured[0]?.backdrop;
  const portrait =
    person?.profile_url || (possibleIds.size <= 1 ? local.find((p) => p.profile_url)?.profile_url : null);

  const longBio = bio && bio.length > 360;
  const shownBio = bio && longBio && !bioExpanded ? bio.slice(0, 360).replace(/\s+\S*$/, "") + "…" : bio;
  const credits = [
    ...new Set(
      [
        seed?.name,
        ...known.map((c) => c.name),
        ...onServerCards.map((c) => c.title),
        ...filmography.featured.map((item) => item.name),
      ].filter(Boolean),
    ),
  ].slice(0, 3);
  const imdbUrl = `https://www.imdb.com/find/?q=${encodeURIComponent(name)}&s=nm`;
  return (
    <article>
      <HeroFrame seed={name} poster={portrait ?? null} backdrop={backdrop} aria-label={name}>
        <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={() => navigate(-1)}>
          Back
        </Button>
        <p className={hero.eyebrow}>{label(person?.department || "Cast & Crew", language)}</p>
        <h1 className={hero.title}>{name}</h1>
        <span className={hero.underline} aria-hidden />
        {(person?.birthday || person?.birthplace) && (
          <ul className={hero.meta}>
            {person.birthday && (
              <li>
                <Calendar aria-hidden />
                {formatBirthday(person.birthday, language)}
              </li>
            )}
            {person.birthplace && (
              <li>
                <MapPin aria-hidden />
                {person.birthplace}
              </li>
            )}
          </ul>
        )}
        {bio ? (
          <section className={styles.bioSection}>
            <h2 className={styles.bioHeading}>
              <Local text="Biography" />
            </h2>
            <p id="biography" className={hero.summary}>
              {shownBio}
            </p>
            {longBio && (
              <Button
                variant="ghost"
                size="sm"
                aria-expanded={bioExpanded}
                aria-controls="biography"
                onClick={() => setBioExpanded((open) => !open)}
              >
                {bioExpanded ? "Show less" : "Read full biography"}
              </Button>
            )}
          </section>
        ) : (
          credits.length > 0 && (
            <p className={hero.summary}>
              <Local text="Known for" /> {credits.join(" · ")}
            </p>
          )
        )}
        <div className={hero.actions}>
          <ButtonAnchor href="#filmography" icon={Film}>
            <Local text="Filmography" />
          </ButtonAnchor>
          <ButtonAnchor
            href={imdbUrl}
            target="_blank"
            rel="noopener noreferrer"
            variant="secondary"
            trailingIcon={ExternalLink}
          >
            IMDb
          </ButtonAnchor>
          {resolved && (
            <ButtonAnchor
              href={`https://www.themoviedb.org/person/${encodeURIComponent(resolved)}`}
              target="_blank"
              rel="noopener noreferrer"
              variant="ghost"
              trailingIcon={ExternalLink}
            >
              TMDB
            </ButtonAnchor>
          )}
          {profile.error && (
            <Button variant="ghost" icon={RotateCw} onClick={profile.reload}>
              Retry profile
            </Button>
          )}
        </div>
      </HeroFrame>
      <div className={cx("container", styles.body)}>
        {onServerCards.length > 0 && (
          <MediaRail
            title="On your server"
            subtitle={
              language === "vi"
                ? `Phim trong thư viện có sự tham gia của ${name}`
                : `Movies and shows in your library with ${name}`
            }
            total={onServerCards.length}
          >
            {onServerCards.map((card) => (
              <MediaCard key={card.id} data={card} />
            ))}
          </MediaRail>
        )}

        {knownCards.length > 0 && (
          <MediaRail title="Known for" total={knownCards.length} shape="poster-lg">
            {knownCards.map((card) => (
              <MediaCard key={card.id} data={card} size="lg" />
            ))}
          </MediaRail>
        )}
        <Filmography {...filmography} />
      </div>
    </article>
  );
}

const sorts = [
  { value: "newest", label: "Newest first" },
  { value: "rating", label: "Top rated" },
  { value: "popular", label: "Most popular" },
] as const;

function useFilmography(actor: string) {
  const [kind, setKind] = useState<ExploreKind>("all");
  const [sort, setSort] = useState<ExploreSort>("newest");
  // Filtering the grid must not change the hero or Known for links above it.
  const [featured, setFeatured] = useState<ExploreTitle[]>([]);
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<ExploreTitle[]>([]);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!actor) return;
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    api
      .exploreCatalog({ actor, kind, sort, limit: 24, page }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setItems((previous) => (page === 1 ? result.items : [...previous, ...result.items]));
        if (page === 1 && kind === "all" && sort === "newest") setFeatured(result.items);
        setPages(result.total_pages);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [actor, kind, sort, page, attempt]);

  return {
    actor,
    featured,
    kind,
    sort,
    filter: (nextKind: ExploreKind, nextSort: ExploreSort) => {
      if (kind === nextKind && sort === nextSort) return;
      setKind(nextKind);
      setSort(nextSort);
      setPage(1);
      setPages(1);
      setItems([]);
      setLoading(true);
      setFailed(false);
    },
    items,
    loading,
    failed,
    hasMore: page < pages,
    retry: () => setAttempt((n) => n + 1),
    loadMore: () => setPage((n) => n + 1),
  };
}

function Filmography({
  actor,
  kind,
  sort,
  filter,
  items,
  loading,
  failed,
  hasMore,
  retry,
  loadMore,
}: ReturnType<typeof useFilmography>) {
  return (
    <section id="filmography" className={styles.filmography} aria-labelledby="filmography-title">
      <h2 id="filmography-title" className={styles.sectionTitle}>
        <Film aria-hidden />
        <Local text="Filmography" />
      </h2>
      <div className={styles.filters}>
        <ChoiceGroup
          label="Format"
          variant="segmented"
          choices={KIND_CHOICES}
          value={kind}
          onChange={(next) => filter(next, sort)}
        />
        <SelectMenu label="Sort filmography" options={sorts} value={sort} onChange={(next) => filter(kind, next)} />
      </div>
      {items.length > 0 && (
        <ul className={catalog.grid}>
          {items.map((item) => (
            <li key={item.slug}>
              <MediaCard data={exploreToMediaCard(item)} size="lg" />
            </li>
          ))}
        </ul>
      )}
      {loading && !items.length && <ExploreGridSkeleton label="Loading filmography" />}
      {failed ? (
        <Notice kind="error" title="Couldn’t load filmography" action={<Button onClick={retry}>Retry</Button>} />
      ) : !loading && !items.length ? (
        <Notice
          title="No matching credits"
          action={
            kind === "all" ? (
              <ButtonLink to={paths.search(actor)}>Search for {actor}</ButtonLink>
            ) : (
              <Button onClick={() => filter("all", sort)}>Show all formats</Button>
            )
          }
        />
      ) : (
        hasMore && (
          <Button variant="secondary" disabled={loading} onClick={loadMore}>
            {loading ? "Loading…" : "Show more"}
          </Button>
        )
      )}
    </section>
  );
}
