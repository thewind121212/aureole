import { useLabel, useLanguage } from "@/app/Language";
import { Metadata } from "@/app/Metadata";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Play,
  SkipBack,
  SkipForward,
  X,
} from "lucide-react";
import type { MediaId, ProgressResponse } from "@/api";
import { useActivity } from "@/app/Activity";
import { PosterArt } from "@/components/media/PosterArt";
import { SelectMenu, type SelectOption } from "@/components/ui/SelectMenu";
import { useScrollRail } from "@/hooks/useScrollRail";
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

/**
 * Switches episodes from the player. On a big player it is a row of episodes
 * above the timeline; in a sheet on a small player it is a list.
 */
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
  const local = useLabel();
  const vi = useLanguage().language === "vi";
  const currentEpisode = show.episodes.find((ep) => ep.id === currentId);
  const initialSeason = currentEpisode?.season ?? show.seasons[0] ?? 1;
  const [season, setSeason] = useState<number>(initialSeason);
  const activeCardRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const scrolledOnce = useRef(false);

  // Scrolls only the list itself: scrollIntoView would also scroll the page,
  // which moves the player out of sight now that it sits inline. The playing
  // episode is in the middle when the list opens.
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const behavior: ScrollBehavior = scrolledOnce.current ? "smooth" : "instant";
    scrolledOnce.current = true;
    const card = activeCardRef.current;
    if (!card) {
      list.scrollTo({ top: 0, left: 0, behavior });
      return;
    }
    const listBox = list.getBoundingClientRect();
    const cardBox = card.getBoundingClientRect();
    if (inSheet) {
      const top = list.scrollTop + (cardBox.top - listBox.top) - (list.clientHeight - cardBox.height) / 2;
      list.scrollTo({ top: Math.max(0, top), behavior });
    } else {
      const left = list.scrollLeft + (cardBox.left - listBox.left) - (list.clientWidth - cardBox.width) / 2;
      list.scrollTo({ left: Math.max(0, left), behavior });
    }
  }, [season, inSheet]);

  // A mouse wheel only scrolls up and down; in the row it scrolls along.
  useEffect(() => {
    const list = listRef.current;
    if (inSheet || !list) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || list.scrollWidth <= list.clientWidth) return;
      e.preventDefault();
      e.stopPropagation();
      list.scrollBy({ left: e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 40 : e.deltaY });
    };
    list.addEventListener("wheel", onWheel, { passive: false });
    return () => list.removeEventListener("wheel", onWheel);
  }, [inSheet]);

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
        const parts = [vi ? `${ready} tập có sẵn` : `${ready} ready`];
        if (coming > 0) parts.push(vi ? `${coming} tập đang tải` : `${coming} downloading`);
        if (soon > 0) parts.push(vi ? `${soon} tập sắp chiếu` : `${soon} soon`);
        return {
          value: String(s),
          label: s === 0 ? "Specials" : `Season ${s}`,
          hint: parts.length > 1 ? parts.join(" · ") : vi ? `${ready} tập` : `${ready} eps`,
        };
      }),
    [allSeasons, show.episodes, pending, vi],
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

  const rail = useScrollRail(listRef, rows.length);

  const stepButtons = (
    <div className={styles.stepBtns}>
      <button
        type="button"
        className={styles.stepBtn}
        disabled={!prev}
        onClick={onPrev}
        title={prev ? `${local("Previous")} · ${prev.episodeCode}` : local("No previous episode")}
      >
        <SkipBack aria-hidden />
        <span>{prev?.episodeCode ?? local("Prev")}</span>
      </button>
      <button
        type="button"
        className={styles.stepBtn}
        disabled={!next}
        onClick={onNext}
        title={next ? `${local("Next")} · ${next.episodeCode}` : local("No next episode")}
      >
        <span>{next?.episodeCode ?? local("Next")}</span>
        <SkipForward aria-hidden />
      </button>
    </div>
  );

  const seasonPicker = allSeasons.length > 1 && (
    <SelectMenu
      label={local("Season")}
      options={seasonOptions}
      value={String(season)}
      onChange={(val) => setSeason(Number(val))}
      align={inSheet ? "right" : "left"}
    />
  );

  return (
    <section
      className={cx(styles.drawer, inSheet ? styles.inSheet : styles.row)}
      aria-label={`${local("Episodes of")} ${show.name}`}
      onClick={(e) => e.stopPropagation()}
    >
      {inSheet ? (
        <div className={styles.controls}>
          {stepButtons}
          {seasonPicker}
        </div>
      ) : (
        <header className={styles.head}>
          <div className={styles.headCopy}>
            <span className={styles.eyebrow}>{local("Episodes")}</span>
            <h2 className={styles.showName}>{show.name}</h2>
          </div>
          {seasonPicker}
          <div className={styles.headEnd}>
            {stepButtons}
            <button type="button" className={styles.closeBtn} aria-label={local("Close episodes")} onClick={onClose}>
              <X aria-hidden />
            </button>
          </div>
        </header>
      )}

      <div className={styles.rail}>
      <ul
        ref={listRef}
        className={cx(styles.list, !inSheet && !rail.atStart && styles.fadeStart, !inSheet && !rail.atEnd && styles.fadeEnd)}
      >
        {rows.map((row) => {
          if (row.kind === "pending") {
            const ep = row.item;
            const code = episodeCode(ep.season, ep.episode);
            const dateLabel = ep.airDate ? formatReleaseDate(ep.airDate, vi) : null;
            const download = ep.status.kind === "download" ? ep.status.download : null;
            const tag = download ? downloadLabel(download, vi) : ep.status.kind === "upcoming" ? (vi ? "Sắp chiếu" : ep.status.countdown) : local("Unavailable");
            const timeLeft = download ? downloadTimeLeft(download, vi) : null;
            const fallbackBrief = download
              ? (timeLeft ?? tag)
              : vi ? (dateLabel ? `Khởi chiếu ngày ${dateLabel}` : tag) : `Releases ${tag.toLowerCase()}${dateLabel ? ` · ${dateLabel}` : ""}`;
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
                    <p className={styles.epTitle}><Metadata text={ep.name}/></p>
                    <p className={styles.epBrief}>{ep.overview ? <Metadata text={ep.overview}/> : fallbackBrief}</p>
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
                      {local("Playing")}
                    </span>
                  ) : watched ? (
                    <span className={styles.watchedTag} aria-label={local("Watched")}>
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
                  <p className={styles.epTitle}><Metadata text={ep.name}/></p>
                  {ep.overview && <p className={styles.epBrief}><Metadata text={ep.overview}/></p>}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
      {!inSheet && !rail.atStart && (
        <button type="button" className={cx(styles.railBtn, styles.railPrev)} aria-label={local("Earlier episodes")} onClick={() => rail.page(-1)}>
          <ChevronLeft aria-hidden />
        </button>
      )}
      {!inSheet && !rail.atEnd && (
        <button type="button" className={cx(styles.railBtn, styles.railNext)} aria-label={local("Later episodes")} onClick={() => rail.page(1)}>
          <ChevronRight aria-hidden />
        </button>
      )}
      </div>
    </section>
  );
}
