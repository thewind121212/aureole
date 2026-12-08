import { useEffect, useState } from "react";
import { ArrowLeft, Calendar, ExternalLink, Film, MapPin, RotateCw } from "lucide-react";
import { useNavigate, useParams } from "react-router";
import { api, type PersonDetailResponse } from "@/api";
import { paths } from "@/app/paths";
import { Notice } from "@/components/feedback/Notice";
import { itemCard, showCard, type MediaCardData } from "@/components/media/cardModels";
import { MediaCard } from "@/components/media/MediaCard";
import { MediaRail } from "@/components/media/MediaRail";
import { PosterArt } from "@/components/media/PosterArt";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonAnchor, ButtonLink } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useLibrary } from "@/hooks/useLibrary";
import { artStyle } from "@/lib/art";
import { cx } from "@/lib/cx";
import styles from "./PersonPage.module.scss";

const birthdayFormat = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "long", day: "numeric" });

function formatBirthday(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso;
  const date = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  const now = new Date();
  let age = now.getFullYear() - date.getFullYear();
  const hadBirthday =
    now.getMonth() > date.getMonth() || (now.getMonth() === date.getMonth() && now.getDate() >= date.getDate());
  if (!hadBirthday) age -= 1;
  return age > 0 && age < 130 ? `${birthdayFormat.format(date)} (age ${age})` : birthdayFormat.format(date);
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts.at(-1)![0] ?? ""}`.toUpperCase();
}

export function PersonPage() {
  const { personId = "" } = useParams();
  const navigate = useNavigate();
  const { library } = useLibrary();
  const [person, setPerson] = useState<PersonDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [photoLoaded, setPhotoLoaded] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [bioExpanded, setBioExpanded] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setPhotoLoaded(false);
    setPhotoFailed(false);
    setBioExpanded(false);
    api
      .getPerson(personId, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setPerson(data);
        setLoading(false);
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : String(cause));
        setLoading(false);
      });
    return () => controller.abort();
  }, [personId, reloadTick]);

  if (loading) return <PersonSkeleton />;

  if (error || !person) {
    return (
      <div className={cx("container", styles.message)}>
        <Notice
          kind={error ? "error" : "empty"}
          title="This person could not be loaded."
          action={
            <div className={styles.errorActions}>
              <Button variant="secondary" icon={RotateCw} onClick={() => setReloadTick((n) => n + 1)}>
                Try again
              </Button>
              <ButtonLink to={paths.home} variant="ghost">
                Back to home
              </ButtonLink>
            </div>
          }
        >
          {error ?? "No details were found for this person."}
        </Notice>
      </div>
    );
  }

  // Titles on this server featuring this person.
  const onServerCards: MediaCardData[] = [];
  if (library) {
    const matchesPerson = (cast: readonly { id: string | null; name: string }[]) =>
      cast.some((p) => (p.id && p.id === person.id) || p.name.toLowerCase() === person.name.toLowerCase());

    for (const movie of library.movies) {
      if (movie.title && matchesPerson(movie.title.cast)) {
        onServerCards.push(itemCard(movie, library.progressById.get(movie.id)));
      }
    }
    for (const show of library.shows) {
      if (show.title && matchesPerson(show.title.cast)) {
        onServerCards.push(showCard(show, library.progressById));
      }
    }
  }

  const imdbUrl = `https://www.imdb.com/find/?q=${encodeURIComponent(person.name)}&s=nm`;
  const tmdbUrl = `https://www.themoviedb.org/person/${encodeURIComponent(person.id)}`;
  const photo = person.profile_url && !photoFailed ? person.profile_url : null;
  const bio = person.biography ?? "";
  const longBio = bio.length > 620;
  const shownBio = longBio && !bioExpanded ? `${bio.slice(0, 620).trimEnd()}…` : bio;

  return (
    <article style={artStyle(person.name)}>
      <header className={styles.header}>
        <div aria-hidden className={styles.backdrop} />

        <div className={cx("container", styles.headerInner)}>
          <div className={styles.portraitCol}>
            <button type="button" className={styles.backBtn} onClick={() => navigate(-1)}>
              <ArrowLeft aria-hidden />
              Back
            </button>
            <div className={cx(styles.portrait, photo && photoLoaded && styles.hasPhoto)}>
              <span aria-hidden className={styles.initials}>
                {initials(person.name)}
              </span>
              {photo && (
                <img
                  src={photo}
                  alt={person.name}
                  fetchPriority="high"
                  onLoad={() => setPhotoLoaded(true)}
                  onError={() => setPhotoFailed(true)}
                />
              )}
            </div>
          </div>

          <div className={styles.copy}>
            <p className={styles.eyebrow}>{person.department ?? "Cast & Crew"}</p>
            <h1 className={styles.title}>{person.name}</h1>

            {(person.birthday || person.birthplace) && (
              <ul className={styles.meta}>
                {person.birthday && (
                  <li>
                    <Calendar aria-hidden />
                    {formatBirthday(person.birthday)}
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

            <div className={styles.actions}>
              <ButtonAnchor href={imdbUrl} target="_blank" rel="noopener noreferrer" size="md" trailingIcon={ExternalLink}>
                View on IMDb
              </ButtonAnchor>
              <ButtonAnchor
                href={tmdbUrl}
                target="_blank"
                rel="noopener noreferrer"
                size="md"
                variant="secondary"
                trailingIcon={ExternalLink}
              >
                TMDB Profile
              </ButtonAnchor>
            </div>

            <div className={styles.bioSection}>
              <h2 className={styles.bioHeading}>Biography</h2>
              {bio ? (
                <>
                  <div className={styles.bioText}>
                    {shownBio.split(/\n\s*\n/).map((paragraph, index) => (
                      <p key={index}>{paragraph}</p>
                    ))}
                  </div>
                  {longBio && (
                    <Button variant="ghost" size="sm" onClick={() => setBioExpanded((open) => !open)}>
                      {bioExpanded ? "Show less" : "Read full biography"}
                    </Button>
                  )}
                </>
              ) : (
                <p className={styles.muted}>No biography is available for {person.name} yet.</p>
              )}
            </div>
          </div>
        </div>
      </header>

      <div className={cx("container", styles.body)}>
        {onServerCards.length > 0 && (
          <MediaRail
            title="On your server"
            subtitle={`Movies and shows in your library with ${person.name}`}
            total={onServerCards.length}
          >
            {onServerCards.map((card) => (
              <MediaCard key={card.id} data={card} />
            ))}
          </MediaRail>
        )}

        {person.known_for.length > 0 && (
          <section className={styles.knownFor} aria-labelledby="known-for-title">
            <h2 id="known-for-title" className={styles.sectionTitle}>
              <Film aria-hidden />
              Known for
            </h2>
            <ul className={styles.creditGrid}>
              {person.known_for.map((credit, index) => (
                <li key={`${credit.name}:${credit.year ?? ""}:${index}`} className={styles.creditCard}>
                  <div className={styles.creditBanner}>
                    <PosterArt
                      ratio="wide"
                      seed={credit.name}
                      title={credit.name}
                      caption={credit.year ? String(credit.year) : undefined}
                      src={credit.backdrop_url ?? credit.poster_url}
                    />
                    {credit.year && (
                      <span className={styles.creditYear}>
                        <Badge surface="overlay">{credit.year}</Badge>
                      </span>
                    )}
                  </div>
                  <div className={styles.creditBody}>
                    <span className={styles.creditName} title={credit.name}>
                      {credit.name}
                    </span>
                    {(credit.characters.length > 0 || credit.roles.length > 0) && (
                      <p className={styles.creditRole}>
                        {credit.characters.length > 0 ? credit.characters.join(", ") : credit.roles.join(", ")}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </article>
  );
}

function PersonSkeleton() {
  return (
    <div className={cx("container", styles.skeleton)} role="status">
      <span className="visually-hidden">Loading person details</span>
      <Skeleton className={styles.skeletonPortrait} />
      <div className={styles.skeletonCopy}>
        <Skeleton className={styles.skeletonTitle} />
        <Skeleton className={styles.skeletonLine} />
        <Skeleton className={styles.skeletonLine} />
        <Skeleton className={styles.skeletonLine} />
      </div>
    </div>
  );
}
