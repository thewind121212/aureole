import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Play, SkipBack, SkipForward, X } from "lucide-react";
import type { MediaId, ProgressResponse } from "@/api";
import { PosterArt } from "@/components/media/PosterArt";
import { SelectMenu, type SelectOption } from "@/components/ui/SelectMenu";
import { cx } from "@/lib/cx";
import { formatDuration } from "@/lib/format";
import { CONTINUE_MIN_SECS, watchedPercent, widePictureOf, type LibraryItem, type ShowGroup } from "@/lib/library";
import styles from "./EpisodesDrawer.module.scss";

interface EpisodesDrawerProps {
  show: ShowGroup;
  currentId: MediaId;
  progressById: ReadonlyMap<MediaId, ProgressResponse>;
  prev: LibraryItem | null;
  next: LibraryItem | null;
  onPrev: () => void;
  onNext: () => void;
  onSelectEpisode: (id: MediaId) => void;
  onClose: () => void;
}

/** Netflix-style episode switcher drawer sliding in from the right inside the theater. */
export function EpisodesDrawer({
  show,
  currentId,
  progressById,
  prev,
  next,
  onPrev,
  onNext,
  onSelectEpisode,
  onClose,
}: EpisodesDrawerProps) {
  const currentEpisode = show.episodes.find((ep) => ep.id === currentId);
  const initialSeason = currentEpisode?.season ?? show.seasons[0] ?? 1;
  const [season, setSeason] = useState<number>(initialSeason);
  const activeCardRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    activeCardRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [season]);

  const seasonOptions = useMemo<SelectOption<string>[]>(
    () =>
      show.seasons.map((s) => ({
        value: String(s),
        label: `Season ${s}`,
        hint: `${show.episodes.filter((ep) => ep.season === s).length} eps`,
      })),
    [show],
  );

  const episodes = useMemo(
    () => show.episodes.filter((ep) => (ep.season ?? 1) === season),
    [show.episodes, season],
  );

  return (
    <aside
      className={styles.drawer}
      role="dialog"
      aria-label={`Episodes of ${show.name}`}
      onClick={(e) => e.stopPropagation()}
    >
      <header className={styles.head}>
        <div className={styles.headCopy}>
          <span className={styles.eyebrow}>Episodes</span>
          <h2 className={styles.showName}>{show.name}</h2>
        </div>
        <button type="button" className={styles.closeBtn} aria-label="Close episodes" onClick={onClose}>
          <X aria-hidden />
        </button>
      </header>

      <div className={styles.controls}>
        <div className={styles.stepBtns}>
          <button
            type="button"
            className={styles.stepBtn}
            disabled={!prev}
            onClick={onPrev}
            title={prev ? `Previous: ${prev.episodeCode}` : "No previous episode"}
          >
            <SkipBack aria-hidden />
            <span>{prev?.episodeCode ?? "Prev"}</span>
          </button>
          <button
            type="button"
            className={styles.stepBtn}
            disabled={!next}
            onClick={onNext}
            title={next ? `Next: ${next.episodeCode}` : "No next episode"}
          >
            <span>{next?.episodeCode ?? "Next"}</span>
            <SkipForward aria-hidden />
          </button>
        </div>

        {show.seasons.length > 1 && (
          <SelectMenu
            label="Season"
            options={seasonOptions}
            value={String(season)}
            onChange={(val) => setSeason(Number(val))}
            align="right"
          />
        )}
      </div>

      <ul className={styles.list}>
        {episodes.map((ep) => {
          const isCurrent = ep.id === currentId;
          const progress = progressById.get(ep.id);
          const watched = Boolean(progress?.finished);
          const inProgress = Boolean(progress && !watched && progress.position_secs >= CONTINUE_MIN_SECS);
          const pct = inProgress && progress ? watchedPercent(progress) : watched ? 100 : 0;

          return (
            <li key={ep.id}>
              <button
                ref={isCurrent ? activeCardRef : undefined}
                type="button"
                className={cx(styles.epCard, isCurrent && styles.epCurrent)}
                aria-current={isCurrent ? "true" : undefined}
                onClick={() => {
                  if (!isCurrent) onSelectEpisode(ep.id);
                  else onClose();
                }}
              >
                <div className={styles.thumb}>
                  <PosterArt
                    ratio="wide"
                    seed={`${show.name}-${ep.episodeCode ?? ep.name}`}
                    caption={ep.episodeCode ?? undefined}
                    src={widePictureOf(ep)}
                  />
                  {isCurrent ? (
                    <span className={styles.playingTag}>
                      <Play aria-hidden />
                      Playing
                    </span>
                  ) : watched ? (
                    <span className={styles.watchedTag} aria-label="Watched">
                      <Check aria-hidden />
                    </span>
                  ) : (
                    <span className={styles.playHover} aria-hidden>
                      <Play />
                    </span>
                  )}
                  {pct > 0 && (
                    <span className={styles.bar}>
                      <span
                        className={cx(styles.barFill, watched && styles.barDone)}
                        style={{ width: `${Math.round(pct)}%` }}
                      />
                    </span>
                  )}
                </div>

                <div className={styles.epBody}>
                  <div className={styles.epTop}>
                    <span className={styles.epCode}>{ep.episodeCode}</span>
                    {ep.runtimeMins && <span className={styles.epDur}>{formatDuration(ep.runtimeMins * 60)}</span>}
                  </div>
                  <p className={styles.epTitle}>{ep.name}</p>
                  {ep.overview && <p className={styles.epBrief}>{ep.overview}</p>}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
