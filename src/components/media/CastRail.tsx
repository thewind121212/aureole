import { useId, useRef, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Link } from "react-router";
import type { PersonSummary } from "@/api";
import { paths } from "@/app/paths";
import { IconButton } from "@/components/ui/IconButton";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { useScrollRail } from "@/hooks/useScrollRail";
import { artStyle } from "@/lib/art";
import { cx } from "@/lib/cx";
import styles from "./CastRail.module.scss";

interface CastRailProps {
  people: readonly PersonSummary[];
}

function imdbPersonUrl(name: string): string {
  return `https://www.imdb.com/find/?q=${encodeURIComponent(name)}&s=nm`;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts.at(-1)![0] ?? ""}`.toUpperCase();
}

/** Jellyfin-style Cast & Crew horizontal rail linking to each person's detail page. */
export function CastRail({ people }: CastRailProps) {
  const titleId = useId();
  const trackRef = useRef<HTMLUListElement>(null);
  const { atStart, atEnd, page } = useScrollRail(trackRef, people.length);

  if (people.length === 0) return null;

  return (
    <section className={styles.section} aria-labelledby={titleId}>
      <SectionHeader
        title="Cast & Crew"
        subtitle="Select a person for biography, credits and IMDb"
        titleId={titleId}
        actions={
          <>
            <IconButton size="sm" icon={ArrowLeft} label="Scroll cast back" disabled={atStart} onClick={() => page(-1)} />
            <IconButton size="sm" icon={ArrowRight} label="Scroll cast forward" disabled={atEnd} onClick={() => page(1)} />
          </>
        }
      />
      <ul ref={trackRef} className={styles.track}>
        {people.map((person, index) => (
          <li key={`${person.id ?? person.name}:${index}`}>
            <PersonCard person={person} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function PersonCard({ person }: { person: PersonSummary }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const photo = person.profile_url && !failed ? person.profile_url : null;
  const sub = person.character || (person.role && person.role !== "actor" ? person.role : null);

  const inner = (
    <>
      <div className={cx(styles.avatar, photo && loaded && styles.hasPhoto)} style={artStyle(person.name)}>
        <span aria-hidden className={styles.initials}>
          {initials(person.name)}
        </span>
        {photo && (
          <img
            src={photo}
            alt=""
            loading="lazy"
            decoding="async"
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
          />
        )}
      </div>
      <span className={styles.name} title={person.name}>
        {person.name}
      </span>
      {sub && (
        <span className={styles.role} title={sub}>
          {sub}
        </span>
      )}
    </>
  );

  if (person.id) {
    return (
      <Link
        to={paths.person(person.id)}
        className={styles.card}
        aria-label={`${person.name}${sub ? `, ${sub}` : ""}`}
      >
        {inner}
      </Link>
    );
  }

  return (
    <a
      href={imdbPersonUrl(person.name)}
      target="_blank"
      rel="noopener noreferrer"
      className={styles.card}
      aria-label={`${person.name}${sub ? `, ${sub}` : ""} — open on IMDb`}
    >
      {inner}
    </a>
  );
}
