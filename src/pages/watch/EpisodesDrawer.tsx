import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, Check, Clock, Play, SkipBack, SkipForward, X } from "lucide-react";
import type { MediaId, ProgressResponse } from "@/api";
import { useActivity } from "@/app/Activity";
import { PosterArt } from "@/components/media/PosterArt";
import { SelectMenu, type SelectOption } from "@/components/ui/SelectMenu";
import { cx } from "@/lib/cx";
import { formatDuration, formatReleaseDate } from "@/lib/format";
import {
  CONTINUE_MIN_SECS,
  downloadLabel,
  downloadTimeLeft,
  downloadTone,
  episodeCode,
  pendingEpisodes,
  seasonsWithPending,
  watchedPercent,
  widePictureOf,
  type LibraryItem,
  type PendingEpisode,
  type ShowGroup,
} from "@/lib/library";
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
  /** Inside a sheet on a small player, which brings its own title and close button. */
  inSheet?: boolean;
}

type DrawerRow =
  | { kind: "available"; number: number; item: LibraryItem }
  | { kind: "pending"; number: number; item: PendingEpisode };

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
  inSheet = false,
}: EpisodesDrawerProps) {
  const currentEpisode = show.episodes.find((ep) => ep.id === currentId);
  const initialSeason = currentEpisode?.season ?? show.seasons[0] ?? 1;
  const [season, setSeason] = useState<number>(initialSeason);
  const activeCardRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  // Scrolls only the drawer's own list: scrollIntoView would also scroll the
  // page, which moves the player out of sight now that it sits inline.
  useEffect(() => {
    const list = listRef.current;
    const card = activeCardRef.current;
    if (!list || !card) return;
    const listBox = list.getBoundingClientRect();
    const cardBox = card.getBoundingClientRect();
    const top = list.scrollTop + (cardBox.top - listBox.top) - (list.clientHeight - cardBox.height) / 2;
    list.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }, [season]);

  const downloads = useActivity()?.downloads;
  const pending = useMemo(() => pendingEpisodes(show, downloads ?? []), [show, downloads]);
  const allSeasons = useMemo(() => seasonsWithPending(show, pending), [show, pending]);

  const seasonOptions = useMemo<SelectOption<string>[]>(
    () =>
      allSeasons.map((s) => {
        const ready = show.episodes.filter((ep) => (ep.season ?? 1) === s).length;
        const inSeason = pending.filter((ep) => ep.season === s);
        const coming = inSeason.filter((ep) => ep.status.kind === "download").length;
        const soon = inSeason.length - coming;
        const parts = [`${ready} ready`];
        if (coming > 0) parts.push(`${coming} downloading`);
        if (soon > 0) parts.push(`${soon} soon`);
        return {
          value: String(s),
          label: s === 0 ? "Specials" : `Season ${s}`,
          hint: parts.length > 1 ? parts.join(" · ") : `${ready} eps`,
        };
      }),
    [allSeasons, show.episodes, pending],
  );

  const rows = useMemo<DrawerRow[]>(() => {
    const list: DrawerRow[] = [];
    for (const ep of show.episodes) {
      if ((ep.season ?? 1) === season) {
        list.push({ kind: "available", number: ep.episode ?? 0, item: ep });
      }
    }
    for (const ep of pending) {
      if (ep.season === season) list.push({ kind: "pending", number: ep.episode, item: ep });
    }
    list.sort((a, b) => a.number - b.number);
    return list;
  }, [show.episodes, pending, season]);

  return (
    <aside
      className={cx(styles.drawer, inSheet && styles.inSheet)}
      role={inSheet ? undefined : "dialog"}
      aria-label={`Episodes of ${show.name}`}
      onClick={(e) => e.stopPropagation()}
    >
      {!inSheet && (
        <header className={styles.head}>
          <div className={styles.headCopy}>
            <span className={styles.eyebrow}>Episodes</span>
            <h2 className={styles.showName}>{show.name}</h2>
          </div>
          <button type="button" className={styles.closeBtn} aria-label="Close episodes" onClick={onClose}>
            <X aria-hidden />
          </button>
        </header>
      )}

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

        {allSeasons.length > 1 && (
          <SelectMenu
            label="Season"
            options={seasonOptions}
            value={String(season)}
            onChange={(val) => setSeason(Number(val))}
            align="right"
          />
        )}
      </div>

      <ul ref={listRef} className={styles.list}>
        {rows.map((row) => {
          if (row.kind === "pending") {
            const ep = row.item;
            const code = episodeCode(ep.season, ep.episode);
            const dateLabel = ep.airDate ? formatReleaseDate(ep.airDate) : null;
            const download = ep.status.kind === "download" ? ep.status.download : null;
            const tag = download ? downloadLabel(download) : ep.status.kind === "upcoming" ? ep.status.countdown : "";
            const timeLeft = download ? downloadTimeLeft(download) : null;
            const fallbackBrief = download
              ? (timeLeft ?? tag)
              : `Releases ${tag.toLowerCase()}${dateLabel ? ` · ${dateLabel}` : ""}`;
            return (
              <li key={`pending:${ep.season}:${ep.episode}`}>
                <div
                  className={cx(styles.epCard, download ? styles.epDownloading : styles.epUpcoming)}
                  aria-disabled="true"
                >
                  <div className={cx(styles.thumb, styles.thumbUpcoming)}>
                    <PosterArt
                      ratio="wide"
                      seed={`${show.name}-${code}`}
                      caption={code}
                      src={ep.still ?? show.title?.backdrop_url}
                    />
                    <span className={cx(styles.upcomingShade, download && styles.downloadShade)} aria-hidden>
                      {download ? <ArrowDownToLine /> : <Clock />}
                    </span>
                    <span className={cx(styles.countdownTag, download && styles.downloadTag)}>{tag}</span>
                    {download && (
                      <span className={styles.bar}>
                        <span
                          className={cx(
                            styles.barFill,
                            styles.barDownload,
                            downloadTone(download) === "stuck" && styles.barStuck,
                          )}
                          style={{ width: `${Math.round(download.progress * 100)}%` }}
                        />
                      </span>
                    )}
                  </div>

                  <div className={styles.epBody}>
                    <div className={styles.epTop}>
                      <span className={styles.epCode}>{code}</span>
                      {dateLabel && <span className={styles.epDur}>{dateLabel}</span>}
                    </div>
                    <p className={styles.epTitle}>{ep.name}</p>
                    <p className={styles.epBrief}>{ep.overview ?? fallbackBrief}</p>
                  </div>
                </div>
              </li>
            );
          }

          const ep = row.item;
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
