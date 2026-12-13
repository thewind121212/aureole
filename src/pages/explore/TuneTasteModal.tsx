import { useEffect, useState } from "react";
import { Ban, Check, Heart, RotateCcw, SlidersHorizontal, Sparkles, Star, X } from "lucide-react";
import type { ExploreEraPref, ExploreFacetItem, ExploreTastePrefs } from "@/api";
import { Button } from "@/components/ui/Button";
import { cx } from "@/lib/cx";
import styles from "./TuneTasteModal.module.scss";

export const DEFAULT_TASTE_PREFS: ExploreTastePrefs = {
  min_rating: 6.0,
  formats: ["movie", "show", "anime", "animation"],
  loved_genres: [],
  hidden_genres: [],
  loved_countries: [],
  hidden_countries: [],
  era: "any",
};

export function isTasteCustomized(prefs: ExploreTastePrefs | null): boolean {
  if (!prefs) return false;
  return (
    Math.abs(prefs.min_rating - DEFAULT_TASTE_PREFS.min_rating) > 0.01 ||
    prefs.formats.length !== DEFAULT_TASTE_PREFS.formats.length ||
    prefs.loved_genres.length > 0 ||
    prefs.hidden_genres.length > 0 ||
    prefs.loved_countries.length > 0 ||
    prefs.hidden_countries.length > 0 ||
    prefs.era !== DEFAULT_TASTE_PREFS.era
  );
}

const RATING_OPTIONS: readonly { value: number; label: string }[] = [
  { value: 0, label: "Any" },
  { value: 6.0, label: "6.0+" },
  { value: 6.5, label: "6.5+" },
  { value: 7.0, label: "7.0+" },
  { value: 7.5, label: "7.5+" },
  { value: 8.0, label: "8.0+" },
];

const FORMAT_OPTIONS: readonly { value: "movie" | "show" | "anime" | "animation"; label: string }[] = [
  { value: "movie", label: "Movies" },
  { value: "show", label: "TV Shows" },
  { value: "anime", label: "Anime" },
  { value: "animation", label: "Animation" },
];

const ERA_OPTIONS: readonly { value: ExploreEraPref; label: string }[] = [
  { value: "any", label: "Any era" },
  { value: "modern", label: "Modern 2015+" },
  { value: "recent", label: "Recent 2022+" },
  { value: "classics", label: "Classics < 2005" },
];

type ChipState = "neutral" | "love" | "hide";

function getChipState(slug: string, loved: string[], hidden: string[]): ChipState {
  if (loved.includes(slug)) return "love";
  if (hidden.includes(slug)) return "hide";
  return "neutral";
}

function cycleChip(
  slug: string,
  loved: string[],
  hidden: string[],
): { loved: string[]; hidden: string[] } {
  const current = getChipState(slug, loved, hidden);
  const nextLoved = loved.filter((s) => s !== slug);
  const nextHidden = hidden.filter((s) => s !== slug);
  if (current === "neutral") {
    return { loved: [...nextLoved, slug], hidden: nextHidden };
  }
  if (current === "love") {
    return { loved: nextLoved, hidden: [...nextHidden, slug] };
  }
  return { loved: nextLoved, hidden: nextHidden };
}

interface TuneTasteModalProps {
  open: boolean;
  prefs: ExploreTastePrefs;
  genres: ExploreFacetItem[];
  countries: ExploreFacetItem[];
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (next: ExploreTastePrefs) => void;
}

export function TuneTasteModal({
  open,
  prefs,
  genres,
  countries,
  saving,
  error,
  onClose,
  onSave,
}: TuneTasteModalProps) {
  const [draft, setDraft] = useState<ExploreTastePrefs>(prefs);
  const [showAllGenres, setShowAllGenres] = useState(false);
  const [showAllCountries, setShowAllCountries] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(prefs);
      setShowAllGenres(false);
      setShowAllCountries(false);
    }
  }, [open, prefs]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, saving, onClose]);

  if (!open) return null;

  const toggleFormat = (fmt: "movie" | "show" | "anime" | "animation") => {
    setDraft((prev) => {
      const exists = prev.formats.includes(fmt);
      if (exists && prev.formats.length <= 1) return prev;
      return {
        ...prev,
        formats: exists ? prev.formats.filter((f) => f !== fmt) : [...prev.formats, fmt],
      };
    });
  };

  const toggleGenre = (slug: string) => {
    setDraft((prev) => {
      const next = cycleChip(slug, prev.loved_genres, prev.hidden_genres);
      return { ...prev, loved_genres: next.loved, hidden_genres: next.hidden };
    });
  };

  const toggleCountry = (slug: string) => {
    setDraft((prev) => {
      const next = cycleChip(slug, prev.loved_countries, prev.hidden_countries);
      return { ...prev, loved_countries: next.loved, hidden_countries: next.hidden };
    });
  };

  const visibleGenres = showAllGenres ? genres : genres.slice(0, 18);
  const visibleCountries = showAllCountries ? countries : countries.slice(0, 14);

  return (
    <div
      className={styles.backdrop}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tune-taste-title"
      >
        <header className={styles.header}>
          <div className={styles.headerText}>
            <div className={styles.eyebrow}>
              <Sparkles aria-hidden />
              Personalize Recommended
            </div>
            <h2 id="tune-taste-title" className={styles.title}>
              Tune your recommendations
            </h2>
            <p className={styles.subtitle}>
              Layers live on top of your watch history. Shelves stay sorted best-match first.
            </p>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            disabled={saving}
            aria-label="Close"
          >
            <X aria-hidden />
          </button>
        </header>

        <div className={styles.body}>
          <section className={styles.section}>
            <div className={styles.sectionHead}>
              <span className={styles.sectionLabel}>Minimum rating (TMDB)</span>
              <span className={styles.sectionHint}>Default allows 6.0+ titles</span>
            </div>
            <div className={styles.pillRow}>
              {RATING_OPTIONS.map((opt) => {
                const active = Math.abs(draft.min_rating - opt.value) < 0.01;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    className={cx(styles.pill, active && styles.pillActive)}
                    onClick={() => setDraft((prev) => ({ ...prev, min_rating: opt.value }))}
                  >
                    {opt.value > 0 && <Star aria-hidden className={styles.starIcon} />}
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </section>

          <section className={styles.section}>
            <div className={styles.sectionHead}>
              <span className={styles.sectionLabel}>Formats</span>
              <span className={styles.sectionHint}>Turn off any format you don't watch</span>
            </div>
            <div className={styles.pillRow}>
              {FORMAT_OPTIONS.map((opt) => {
                const active = draft.formats.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    className={cx(styles.pill, active && styles.pillActive)}
                    onClick={() => toggleFormat(opt.value)}
                  >
                    {active && <Check aria-hidden />}
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </section>

          {genres.length > 0 && (
            <section className={styles.section}>
              <div className={styles.sectionHead}>
                <span className={styles.sectionLabel}>Genres</span>
                <span className={styles.legend}>
                  Click to cycle: <b>Neutral</b> → <span className={styles.legendLove}>♥ Love</span> →{" "}
                  <span className={styles.legendHide}>✕ Hide</span>
                </span>
              </div>
              <div className={styles.chipCloud}>
                {visibleGenres.map((g) => {
                  const state = getChipState(g.slug, draft.loved_genres, draft.hidden_genres);
                  return (
                    <button
                      key={g.slug}
                      type="button"
                      className={cx(
                        styles.chip,
                        state === "love" && styles.chipLove,
                        state === "hide" && styles.chipHide,
                      )}
                      onClick={() => toggleGenre(g.slug)}
                    >
                      {state === "love" && <Heart aria-hidden className={styles.heartIcon} />}
                      {state === "hide" && <Ban aria-hidden />}
                      <span>{g.name}</span>
                    </button>
                  );
                })}
                {genres.length > 18 && (
                  <button
                    type="button"
                    className={styles.moreBtn}
                    onClick={() => setShowAllGenres((v) => !v)}
                  >
                    {showAllGenres ? "Show less" : `+${genres.length - 18} more`}
                  </button>
                )}
              </div>
            </section>
          )}

          {countries.length > 0 && (
            <section className={styles.section}>
              <div className={styles.sectionHead}>
                <span className={styles.sectionLabel}>Regions & countries</span>
                <span className={styles.sectionHint}>Boost favorites or hide regions</span>
              </div>
              <div className={styles.chipCloud}>
                {visibleCountries.map((c) => {
                  const state = getChipState(c.slug, draft.loved_countries, draft.hidden_countries);
                  return (
                    <button
                      key={c.slug}
                      type="button"
                      className={cx(
                        styles.chip,
                        state === "love" && styles.chipLove,
                        state === "hide" && styles.chipHide,
                      )}
                      onClick={() => toggleCountry(c.slug)}
                    >
                      {state === "love" && <Heart aria-hidden className={styles.heartIcon} />}
                      {state === "hide" && <Ban aria-hidden />}
                      <span>{c.name}</span>
                    </button>
                  );
                })}
                {countries.length > 14 && (
                  <button
                    type="button"
                    className={styles.moreBtn}
                    onClick={() => setShowAllCountries((v) => !v)}
                  >
                    {showAllCountries ? "Show less" : `+${countries.length - 14} more`}
                  </button>
                )}
              </div>
            </section>
          )}

          <section className={styles.section}>
            <div className={styles.sectionHead}>
              <span className={styles.sectionLabel}>Release era</span>
              <span className={styles.sectionHint}>Soft boost without hiding other eras</span>
            </div>
            <div className={styles.pillRow}>
              {ERA_OPTIONS.map((opt) => {
                const active = draft.era === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    className={cx(styles.pill, active && styles.pillActive)}
                    onClick={() => setDraft((prev) => ({ ...prev, era: opt.value }))}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </section>

          {error && <p className={styles.error}>{error}</p>}
        </div>

        <footer className={styles.footer}>
          <button
            type="button"
            className={styles.resetBtn}
            disabled={saving}
            onClick={() => setDraft(DEFAULT_TASTE_PREFS)}
          >
            <RotateCcw aria-hidden />
            Reset defaults
          </button>

          <div className={styles.footerActions}>
            <Button variant="ghost" disabled={saving} onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              icon={SlidersHorizontal}
              disabled={saving}
              onClick={() => onSave(draft)}
            >
              {saving ? "Saving..." : "Save & refresh"}
            </Button>
          </div>
        </footer>
      </div>
    </div>
  );
}
