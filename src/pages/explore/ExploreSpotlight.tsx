import { useEffect, useState } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, Sparkles, Star } from "lucide-react";
import { Link } from "react-router";
import type { ExploreTitle } from "@/api";
import { paths } from "@/app/paths";
import { PosterArt } from "@/components/media/PosterArt";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { cx } from "@/lib/cx";
import styles from "./ExploreSpotlight.module.scss";

const AUTO_ADVANCE_MS = 8500;

function kindLabel(item: ExploreTitle): string {
  if (item.kind === "anime") return item.season_count > 1 ? `Anime · ${item.season_count} seasons` : "Anime";
  if (item.kind === "show") return item.season_count > 1 ? `TV Show · ${item.season_count} seasons` : "TV Show";
  return "Movie";
}

interface ExploreSpotlightProps {
  items: readonly ExploreTitle[];
}

/** HolyArrs-inspired big cinema Spotlight carousel for Explore Recommended. */
export function ExploreSpotlight({ items }: ExploreSpotlightProps) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const count = items.length;
  const safeIndex = count > 0 ? index % count : 0;
  const current = items[safeIndex];

  useEffect(() => {
    setIndex(0);
  }, [items]);

  useEffect(() => {
    if (count <= 1 || paused) return;
    const timer = window.setInterval(() => {
      setIndex((i) => (i + 1) % count);
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [count, paused]);

  if (!current) return null;

  const prev = () => setIndex((i) => (i - 1 + count) % count);
  const next = () => setIndex((i) => (i + 1) % count);

  const metaParts = [
    current.year > 0 ? String(current.year) : "",
    kindLabel(current),
    current.countries[0]?.name ?? "",
    current.duration || "",
  ].filter(Boolean);

  return (
    <section
      className={styles.spotlight}
      aria-label="Featured Explore Spotlight"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div key={current.slug} className={styles.inner}>
        {current.backdrop ? (
          <img src={current.backdrop} alt="" className={styles.backdrop} aria-hidden />
        ) : (
          <div className={styles.backdropFallback} aria-hidden />
        )}
        <div className={styles.scrim} aria-hidden />

        <div className={styles.body}>
          <div className={styles.copy}>
            <div className={styles.badges}>
              <Badge tone="glow" icon={Sparkles}>
                Spotlight
              </Badge>
              {current.rating > 0 && (
                <Badge tone="warning" icon={Star}>
                  {current.rating.toFixed(1)}
                </Badge>
              )}
              {current.theatrical && <Badge tone="neutral">Theatrical</Badge>}
            </div>

            <div className={styles.titleBlock}>
              <h2 className={styles.title}>
                <Link to={paths.exploreRadio(current.slug)} className={styles.titleLink}>
                  {current.name}
                </Link>
              </h2>
              {current.origin_name && current.origin_name !== current.name && (
                <p className={styles.origin}>{current.origin_name}</p>
              )}
            </div>

            {metaParts.length > 0 && (
              <p className={styles.meta}>
                {metaParts.map((part) => (
                  <span key={part}>{part}</span>
                ))}
              </p>
            )}

            {current.genres.length > 0 && (
              <div className={styles.genres}>
                {current.genres.slice(0, 4).map((g) => (
                  <span key={g.slug} className={styles.genrePill}>
                    {g.name}
                  </span>
                ))}
              </div>
            )}

            {current.overview && <p className={styles.overview}>{current.overview}</p>}

            <div className={styles.actions}>
              <ButtonLink
                to={paths.exploreRadio(current.slug)}
                variant="primary"
                size="lg"
                trailingIcon={ArrowRight}
              >
                Open Details
              </ButtonLink>

              {count > 1 && (
                <div className={styles.controls} aria-label="Spotlight slides">
                  <button
                    type="button"
                    className={styles.arrowBtn}
                    onClick={prev}
                    aria-label="Previous spotlight pick"
                  >
                    <ChevronLeft aria-hidden />
                  </button>

                  <div className={styles.dots} role="tablist" aria-label="Choose spotlight title">
                    {items.map((item, i) => (
                      <button
                        key={item.slug}
                        type="button"
                        role="tab"
                        aria-selected={i === safeIndex}
                        aria-label={`Spotlight ${i + 1}: ${item.name}`}
                        className={cx(styles.dot, i === safeIndex && styles.dotActive)}
                        onClick={() => setIndex(i)}
                      />
                    ))}
                  </div>

                  <button
                    type="button"
                    className={styles.arrowBtn}
                    onClick={next}
                    aria-label="Next spotlight pick"
                  >
                    <ChevronRight aria-hidden />
                  </button>
                </div>
              )}
            </div>
          </div>

          {current.poster && (
            <Link
              to={paths.exploreRadio(current.slug)}
              className={styles.posterLink}
              tabIndex={-1}
              aria-hidden
            >
              <PosterArt
                seed={current.name}
                title={current.name}
                src={current.poster}
                caption={current.year > 0 ? String(current.year) : undefined}
              />
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}

/** Exact-proportion skeleton matching `ExploreSpotlight` for zero layout jump. */
export function ExploreSpotlightSkeleton() {
  return (
    <section className={styles.spotlight} aria-label="Loading spotlight" role="status">
      <span className="visually-hidden">Loading spotlight</span>
      <div className={styles.inner}>
        <div className={styles.body}>
          <div className={styles.copy}>
            <div className={styles.badges}>
              <Skeleton className={styles.skBadgeLg} />
              <Skeleton className={styles.skBadgeSm} />
            </div>
            <div className={styles.titleBlock}>
              <Skeleton className={styles.skTitle} />
              <Skeleton className={styles.skOrigin} />
            </div>
            <Skeleton className={styles.skMeta} />
            <div className={styles.genres}>
              <Skeleton className={styles.skGenre} />
              <Skeleton className={styles.skGenre} />
              <Skeleton className={styles.skGenre} />
            </div>
            <div className={styles.actions}>
              <Skeleton className={styles.skBtn} />
            </div>
          </div>
          <Skeleton className={styles.skPoster} />
        </div>
      </div>
    </section>
  );
}
