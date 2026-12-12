import { useState } from "react";
import { Check, ChevronLeft, ChevronRight, ExternalLink, Info, Star } from "lucide-react";
import { Link } from "react-router";
import type { MediaId, ProgressResponse, TitleSummary } from "@/api";
import { useActivity } from "@/app/Activity";
import { paths, watchPath } from "@/app/paths";
import { CastRail } from "@/components/media/CastRail";
import { PosterArt } from "@/components/media/PosterArt";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { ChoiceGroup } from "@/components/ui/ChoiceGroup";
import { cx } from "@/lib/cx";
import { formatDuration, plural } from "@/lib/format";
import { pendingEpisodes, seasonsWithPending, type LibraryItem, type ShowGroup } from "@/lib/library";
import { EpisodeRow, PendingEpisodeRow } from "@/pages/show/EpisodeRow";
import styles from "./WatchDetails.module.scss";

const airDateFormat = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "long", day: "numeric" });

interface WatchDetailsProps {
  item: LibraryItem;
  show: ShowGroup | null;
  progressById: ReadonlyMap<MediaId, ProgressResponse>;
  prev: LibraryItem | null;
  next: LibraryItem | null;
}

/** What is playing, under the player: its story, the rest of the season and the cast. */
export function WatchDetails({ item, show, progressById, prev, next }: WatchDetailsProps) {
  if (item.kind === "episode" && show) {
    return <EpisodeDetails item={item} show={show} progressById={progressById} prev={prev} next={next} />;
  }
  return <MovieDetails item={item} progress={progressById.get(item.id)} />;
}

function EpisodeDetails({ item, show, progressById, prev, next }: WatchDetailsProps & { show: ShowGroup }) {
  const title = show.title;
  const progress = progressById.get(item.id);
  const airDate = item.airDate ? airDateFormat.format(new Date(`${item.airDate}T00:00:00`)) : null;
  const where = [
    item.season === 0 ? "Specials" : item.season !== null ? `Season ${item.season}` : null,
    item.episode !== null ? `Episode ${item.episode}` : null,
  ].filter(Boolean);

  return (
    <>
      <section className={cx("container", styles.intro)}>
        <div className={styles.copy}>
          <p className={styles.eyebrow}>
            <Link to={item.explore ? paths.exploreRadio(item.explore.slug) : paths.show(show.key)} className={styles.showLink}>
              {show.name}
            </Link>
            {where.length > 0 && <span>{where.join(" · ")}</span>}
          </p>
          <h1 className={styles.title}>{item.name}</h1>
          <ul className={styles.meta}>
            {airDate && <li>{airDate}</li>}
            {item.runtimeMins ? <li>{formatDuration(item.runtimeMins * 60)}</li> : null}
            {item.quality && <li className={styles.quality}>{item.quality}</li>}
            {progress?.finished && (
              <li>
                <Badge tone="success" icon={Check}>
                  Watched
                </Badge>
              </li>
            )}
          </ul>
          {item.overview && <p className={styles.overview}>{item.overview}</p>}
          {(prev || next) && (
            <div className={styles.actions}>
              {prev && (
                <ButtonLink
                  to={watchPath(prev)}
                  replace
                  variant="secondary"
                  icon={ChevronLeft}
                  title={`${prev.episodeCode}: ${prev.name}`}
                >
                  Previous episode
                </ButtonLink>
              )}
              {next && (
                <ButtonLink
                  to={watchPath(next)}
                  replace
                  variant="secondary"
                  trailingIcon={ChevronRight}
                  title={`${next.episodeCode}: ${next.name}`}
                >
                  Next episode
                </ButtonLink>
              )}
            </div>
          )}
        </div>

        <TitleCard
          kind="TV Show"
          name={show.name}
          title={title}
          to={item.explore ? paths.exploreRadio(item.explore.slug) : paths.show(show.key)}
          linkLabel="Show page"
          facts={[title?.year ? String(title.year) : null, plural(show.seasons.length, "season")]}
        />
      </section>

      {/* A new season is a new list, opened on the season of what is playing. */}
      <SeasonEpisodes key={String(item.season)} show={show} current={item} progressById={progressById} />

      {title && title.cast.length > 0 && (
        <div className={cx("container", styles.cast)}>
          <CastRail people={title.cast} />
        </div>
      )}
    </>
  );
}

function MovieDetails({ item, progress }: { item: LibraryItem; progress: ProgressResponse | undefined }) {
  const title = item.title;
  const runtimeMins = item.runtimeMins ?? title?.runtime_mins ?? null;

  return (
    <>
      <section className={cx("container", styles.intro)}>
        <div className={styles.copy}>
          <p className={styles.eyebrow}>{item.kind === "movie" ? "Movie" : (item.show ?? "Episode")}</p>
          <h1 className={styles.title}>{item.name}</h1>
          <ul className={styles.meta}>
            {item.year && <li>{item.year}</li>}
            {runtimeMins ? <li>{formatDuration(runtimeMins * 60)}</li> : null}
            {title?.score ? (
              <li>
                <Star aria-hidden className={styles.star} />
                {title.score.toFixed(1)}
              </li>
            ) : null}
            {item.quality && <li className={styles.quality}>{item.quality}</li>}
            {title?.imdb_id && (
              <li>
                <ImdbLink id={title.imdb_id} />
              </li>
            )}
            {progress?.finished && (
              <li>
                <Badge tone="success" icon={Check}>
                  Watched
                </Badge>
              </li>
            )}
          </ul>
          {title && title.genres.length > 0 && <Genres genres={title.genres} />}
          {(item.overview ?? title?.overview) && <p className={styles.overview}>{item.overview ?? title?.overview}</p>}
          {item.kind === "movie" && (
            <div className={styles.actions}>
              <ButtonLink to={item.explore ? paths.exploreRadio(item.explore.slug) : paths.movie(item.id)} variant="secondary" icon={Info}>
                More about this movie
              </ButtonLink>
            </div>
          )}
        </div>

        <PosterArt
          className={styles.moviePoster}
          seed={item.name}
          title={item.name}
          caption={item.year?.toString()}
          src={item.explore?.poster || title?.poster_url}
        />
      </section>

      {title && title.cast.length > 0 && (
        <div className={cx("container", styles.cast)}>
          <CastRail people={title.cast} />
        </div>
      )}
    </>
  );
}

/** A small card for the show an episode belongs to. */
function TitleCard({
  kind,
  name,
  title,
  to,
  linkLabel,
  facts,
}: {
  kind: string;
  name: string;
  title: TitleSummary | null;
  to: string;
  linkLabel: string;
  facts: (string | null)[];
}) {
  return (
    <aside className={styles.card} aria-label={`About ${name}`}>
      <Link to={to} className={styles.cardPoster} tabIndex={-1} aria-hidden>
        <PosterArt seed={name} title={name} src={title?.poster_url} />
      </Link>
      <div className={styles.cardCopy}>
        <p className={styles.cardEyebrow}>{kind}</p>
        <h2 className={styles.cardTitle}>
          <Link to={to}>{name}</Link>
        </h2>
        <ul className={cx(styles.meta, styles.cardMeta)}>
          {facts.filter(Boolean).map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
          {title?.score ? (
            <li>
              <Star aria-hidden className={styles.star} />
              {title.score.toFixed(1)}
            </li>
          ) : null}
        </ul>
        {title && title.genres.length > 0 && <Genres genres={title.genres} />}
        {title?.overview && <p className={styles.cardOverview}>{title.overview}</p>}
        <div className={styles.cardActions}>
          <ButtonLink to={to} variant="ghost" size="sm" icon={Info}>
            {linkLabel}
          </ButtonLink>
          {title?.imdb_id && <ImdbLink id={title.imdb_id} />}
        </div>
      </div>
    </aside>
  );
}

/** The season of what is playing, with it marked, and the episodes still on their way. */
function SeasonEpisodes({
  show,
  current,
  progressById,
}: {
  show: ShowGroup;
  current: LibraryItem;
  progressById: ReadonlyMap<MediaId, ProgressResponse>;
}) {
  const [season, setSeason] = useState(() => String(current.season ?? show.seasons[0] ?? 1));
  const downloads = useActivity()?.downloads ?? [];
  const pending = pendingEpisodes(show, downloads);
  const allSeasons = seasonsWithPending(show, pending);
  const backdrop = show.title?.backdrop_url ?? show.episodes.find((e) => e.still)?.still ?? null;
  const rows = [
    ...show.episodes
      .filter((episode) => String(episode.season) === season)
      .map((episode) => ({ kind: "available" as const, number: episode.episode ?? 0, episode })),
    ...pending
      .filter((ep) => String(ep.season) === season)
      .map((ep) => ({ kind: "pending" as const, number: ep.episode, episode: ep })),
  ].sort((a, b) => a.number - b.number);

  return (
    <section className={cx("container", styles.episodes)} aria-labelledby="watch-episodes-title">
      <div className={styles.episodesHeader}>
        <h2 id="watch-episodes-title" className={styles.episodesTitle}>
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
        {rows.map((row) =>
          row.kind === "available" ? (
            <li key={row.episode.id}>
              <EpisodeRow
                episode={row.episode}
                progress={progressById.get(row.episode.id)}
                current={row.episode.id === current.id}
                replace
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
  );
}

function Genres({ genres }: { genres: string[] }) {
  return (
    <ul className={styles.genres} aria-label="Genres">
      {genres.map((genre) => (
        <li key={genre}>{genre}</li>
      ))}
    </ul>
  );
}

function ImdbLink({ id }: { id: string }) {
  return (
    <a
      href={`https://www.imdb.com/title/${encodeURIComponent(id)}/`}
      target="_blank"
      rel="noopener noreferrer"
      className={styles.imdbLink}
    >
      IMDb
      <ExternalLink aria-hidden />
    </a>
  );
}
