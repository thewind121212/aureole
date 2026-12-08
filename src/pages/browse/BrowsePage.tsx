import { RotateCw } from "lucide-react";
import { itemCard, showCard, type MediaCardData } from "@/components/media/cardModels";
import { MediaCard } from "@/components/media/MediaCard";
import { Notice } from "@/components/feedback/Notice";
import { Button } from "@/components/ui/Button";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { useLibrary } from "@/hooks/useLibrary";
import { cx } from "@/lib/cx";
import { plural } from "@/lib/format";
import styles from "./BrowsePage.module.scss";

type Kind = "movies" | "shows";

const copy: Record<Kind, { title: string; empty: string; noun: string }> = {
  movies: { title: "Movies", empty: "There are no movies on this server yet.", noun: "movie" },
  shows: { title: "TV Shows", empty: "There are no shows on this server yet.", noun: "show" },
};

/** Every movie, or every show, as a grid of posters. */
export function BrowsePage({ kind }: { kind: Kind }) {
  const { status, error, reload, library } = useLibrary();
  const text = copy[kind];
  const cards: MediaCardData[] = !library
    ? []
    : kind === "movies"
      ? [...library.movies]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((item) => itemCard(item, library.progressById.get(item.id)))
      : library.shows.map(showCard);

  return (
    <div className={cx("container", styles.page)}>
      <SectionHeader
        title={text.title}
        subtitle={library ? `${plural(cards.length, text.noun)} on your server` : undefined}
      />
      {status === "loading" && (
        <div className={styles.grid} role="status">
          <span className="visually-hidden">Loading</span>
          {Array.from({ length: 12 }, (_, i) => (
            <Skeleton key={i} className={styles.skeleton} />
          ))}
        </div>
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
      {library && cards.length === 0 && <Notice title={text.empty} />}
      {cards.length > 0 && (
        <ul className={styles.grid}>
          {cards.map((card) => (
            <li key={card.id}>
              <MediaCard data={card} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
