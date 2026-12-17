import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Check,
  Clapperboard,
  ChevronRight,
  ListVideo,
  Play,
  RefreshCw,
  Search,
  SearchX,
  Sparkles,
  X,
} from "lucide-react";
import type { MediaId, ProgressResponse } from "@/api";
import { useLanguage } from "@/app/Language";
import { Metadata } from "@/app/Metadata";
import { itemCard, showCard } from "@/components/media/cardModels";
import { MediaCard } from "@/components/media/MediaCard";
import { PosterArt } from "@/components/media/PosterArt";
import { Badge } from "@/components/ui/Badge";
import { ChoiceGroup, type Choice } from "@/components/ui/ChoiceGroup";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { cx } from "@/lib/cx";
import { formatDuration } from "@/lib/format";
import {
  CONTINUE_MIN_SECS,
  headline,
  posterOf,
  showKey,
  watchedPercent,
  widePictureOf,
  type LibraryItem,
  type ShowGroup,
} from "@/lib/library";
import {
  buildRoomCatalog,
  filterRoomCatalog,
  indexRoomMedia,
  searchRoomMedia,
  type RoomMediaFormat,
} from "./roomMedia";
import { RoomStandbyArt } from "./RoomStandbyArt";
import styles from "./RoomMediaPicker.module.scss";

interface Props {
  items: readonly LibraryItem[];
  selected?: LibraryItem;
  progressById?: ReadonlyMap<MediaId, ProgressResponse>;
  onChange: (id: MediaId) => void;
  /** In a live room, clearing the selection affects everyone. */
  inRoom?: boolean;
  /** Show the remove/standby control when a title is selected (default true). */
  allowClear?: boolean;
  /** Use the white button on the standby stage or the compact sidebar picker. */
  standbyCta?: "compact" | "stage";
  disabled?: boolean;
}

const INITIAL_CHUNK = 48;
const CHUNK_STEP = 48;

function TriggerSummary({ item }: { item: LibraryItem }) {
  const vi = useLanguage().language === "vi";
  const episode = item.kind === "episode";
  const title = headline(item);
  const episodeName =
    vi && item.name === `Episode ${item.episode}` ? `Tập ${item.episode}` : item.name;
  const details = episode
    ? [item.episodeCode, episodeName, item.quality]
    : [vi ? "Phim lẻ" : "Movie", item.year, item.quality];

  return (
    <>
      <span className={styles.triggerPoster}>
        <PosterArt
          seed={title}
          caption={item.episodeCode ?? item.year?.toString()}
          src={posterOf(item) ?? item.still}
        />
      </span>
      <span className={styles.triggerCopy}>
        <strong>{title}</strong>
        <span>{details.filter(Boolean).join(" · ")}</span>
      </span>
    </>
  );
}

export function RoomMediaPicker({
  items,
  selected,
  progressById,
  onChange,
  inRoom = false,
  allowClear = true,
  standbyCta,
  disabled,
}: Props) {
  const vi = useLanguage().language === "vi";
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const changeLabel = vi ? "Đổi phim hoặc tập phim" : "Switch movie or episode";
  const clearLabel = inRoom
    ? vi ? "Chuyển phòng sang chế độ chờ" : "Put room on standby"
    : vi ? "Bỏ chọn phim" : "Remove title";

  if (!items.length) {
    return (
      <div role="status" className={styles.standbyNote}>
        <span className={styles.standbyThumb}>
          <RoomStandbyArt compact />
        </span>
        <span className={styles.triggerCopy}>
          <strong>{vi ? "Chế độ chờ" : "Standby mode"}</strong>
          <span>
            {vi
              ? "Thư viện chưa có phim — phòng sẽ ở chế độ chờ."
              : "No titles in library yet — room will start in standby."}
          </span>
        </span>
      </div>
    );
  }

  return (
    <>
      <div className={styles.triggerRow}>
        <button
          ref={trigger}
          type="button"
          className={cx(styles.trigger, standbyCta === "compact" && styles.triggerCta, standbyCta === "stage" && styles.stageTrigger)}
          aria-label={selected ? changeLabel : undefined}
          aria-description={selected ? [headline(selected), selected.episodeCode].filter(Boolean).join(" · ") : undefined}
          title={selected ? changeLabel : undefined}
          aria-haspopup="dialog"
          aria-expanded={open}
          disabled={disabled}
          onClick={() => setOpen(true)}
        >
          {selected ? (
            <>
              <TriggerSummary item={selected} />
              <span className={styles.switchIcon}><RefreshCw aria-hidden /></span>
            </>
          ) : standbyCta ? (
            <>
              {standbyCta === "stage" ? <Clapperboard aria-hidden /> : <Search aria-hidden />}
              <strong>{vi ? "Chọn phim để phát" : "Choose a title to play"}</strong>
              {standbyCta === "stage" && <ChevronRight aria-hidden />}
            </>
          ) : (
            <>
              <span className={styles.standbyThumb}>
                <RoomStandbyArt compact />
              </span>
              <span className={styles.triggerCopy}>
                <strong>
                  {vi ? "Chế độ chờ (chưa chọn phim)" : "Standby mode (no title chosen)"}
                </strong>
                <span>
                  {vi
                    ? "Bấm để chọn phim ngay hoặc chọn sau trong phòng"
                    : "Click to choose a title now, or pick later in the room"}
                </span>
              </span>
              <span className={styles.change}>{vi ? "Chọn phim" : "Choose"}</span>
            </>
          )}
          {!selected && !standbyCta && <ChevronRight aria-hidden />}
        </button>

        {selected && allowClear && (
          <button
            type="button"
            className={styles.removeBtn}
            disabled={disabled}
            onClick={() => onChange("")}
            aria-haspopup={inRoom ? "dialog" : undefined}
            title={clearLabel}
            aria-label={clearLabel}
          >
            <X aria-hidden />
          </button>
        )}
      </div>
      {open &&
        createPortal(
          <MediaSheet
            items={items}
            selected={selected}
            progressById={progressById}
            allowClear={allowClear}
            onChange={onChange}
            onClose={() => {
              setOpen(false);
              trigger.current?.focus({ preventScroll: true });
            }}
          />,
          document.body,
        )}
    </>
  );
}

function MediaSheet({
  items,
  selected,
  progressById,
  allowClear = true,
  onChange,
  onClose,
}: Props & { onClose: () => void }) {
  const vi = useLanguage().language === "vi";
  const titleId = useId();
  const listId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLUListElement>(null);
  const dragStart = useRef<number | null>(null);

  const catalog = useMemo(() => buildRoomCatalog(items), [items]);
  const [format, setFormat] = useState<RoomMediaFormat>("all");
  const [catalogQuery, setCatalogQuery] = useState("");
  const [activeShowKey, setActiveShowKey] = useState<string | null>(null);
  const [activeSeason, setActiveSeason] = useState<number>(1);
  const [episodeQuery, setEpisodeQuery] = useState("");
  const [cursor, setCursor] = useState(-1);
  const [limit, setLimit] = useState(INITIAL_CHUNK);

  const activeShow = activeShowKey ? (catalog.showsByKey.get(activeShowKey) ?? null) : null;
  const selectedShow = useMemo(() => {
    if (selected?.kind !== "episode") return null;
    const key = showKey(selected);
    return key ? (catalog.showsByKey.get(key) ?? null) : null;
  }, [catalog.showsByKey, selected]);

  const catalogResults = useMemo(
    () => filterRoomCatalog(catalog, catalogQuery, format),
    [catalog, catalogQuery, format],
  );
  const visibleCatalog = useMemo(
    () => catalogResults.slice(0, limit),
    [catalogResults, limit],
  );

  const activeShowIndex = useMemo(
    () => (activeShow ? indexRoomMedia(activeShow.episodes) : []),
    [activeShow],
  );
  const visibleEpisodes = useMemo(() => {
    if (!activeShow) return [];
    if (episodeQuery.trim()) {
      return searchRoomMedia(activeShowIndex, episodeQuery).map(({ item }) => item);
    }
    return activeShow.episodes.filter((ep) => (ep.season ?? 0) === activeSeason);
  }, [activeShow, activeShowIndex, activeSeason, episodeQuery]);

  const totalChoicesCount = activeShow ? visibleEpisodes.length : catalogResults.length;
  const activeCursor =
    cursor >= 0 && totalChoicesCount > 0 ? Math.min(cursor, totalChoicesCount - 1) : -1;

  const formatChoices = useMemo<Choice<RoomMediaFormat>[]>(
    () => [
      { value: "all", label: "All", count: catalog.movieCount + catalog.showCount },
      { value: "movie", label: "Movies", count: catalog.movieCount },
      { value: "show", label: "TV Shows", count: catalog.showCount },
    ],
    [catalog.movieCount, catalog.showCount],
  );

  const seasonChoices = useMemo<Choice<string>[]>(() => {
    if (!activeShow) return [];
    return activeShow.seasons.map((s) => ({
      value: String(s),
      label: s === 0 ? "Specials" : `Season ${s}`,
      count: activeShow.episodes.filter((ep) => (ep.season ?? 0) === s).length,
    }));
  }, [activeShow]);

  useLayoutEffect(() => {
    const sheet = dialog.current!;
    const viewport = window.visualViewport;
    function resize() {
      if (!viewport) return;
      sheet.style.setProperty("--available", `${viewport.height}px`);
      sheet.style.bottom = `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`;
    }
    resize();
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", resize);
    sheet.showModal();
    if (!window.matchMedia("(pointer: coarse)").matches) {
      input.current?.focus({ preventScroll: true });
    }
    return () => {
      viewport?.removeEventListener("resize", resize);
      viewport?.removeEventListener("scroll", resize);
      if (sheet.open) sheet.close();
    };
  }, []);

  useEffect(() => {
    if (activeCursor < 0) return;
    document.getElementById(`${listId}-${activeCursor}`)?.scrollIntoView({ block: "nearest" });
  }, [activeCursor, listId]);

  function dismiss(id?: MediaId) {
    const sheet = dialog.current;
    if (!sheet || sheet.dataset.closing) return;
    sheet.dataset.closing = "true";
    const finish = () => {
      if (!sheet.open) return;
      sheet.close();
      onClose();
      // Restore focus before a live room opens a confirmation dialog.
      if (id !== undefined) onChange(id);
    };
    if (
      typeof sheet.animate !== "function" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      finish();
      return;
    }
    const currentTransform = getComputedStyle(sheet).transform;
    const exit = sheet.animate(
      [
        { transform: currentTransform === "none" ? "translateY(0px)" : currentTransform },
        { transform: "translateY(100%)" },
      ],
      { duration: 220, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "forwards" },
    );
    exit.onfinish = finish;
    exit.oncancel = finish;
  }

  function finishDrag(y: number | null) {
    if (dragStart.current === null) return;
    const distance = y === null ? 0 : y - dragStart.current;
    dragStart.current = null;
    const sheet = dialog.current!;
    if (distance > Math.min(110, sheet.clientHeight / 5)) {
      dismiss();
    } else {
      sheet.style.transform = "";
    }
  }

  function openShow(show: ShowGroup) {
    const preferredSeason =
      selected?.kind === "episode" && showKey(selected) === show.key && selected.season !== null
        ? selected.season
        : (show.seasons[0] ?? 1);
    setActiveShowKey(show.key);
    setActiveSeason(preferredSeason);
    setEpisodeQuery("");
    setCursor(-1);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }

  function closeShow() {
    setActiveShowKey(null);
    setEpisodeQuery("");
    setCursor(-1);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }

  function updateQuery(text: string) {
    if (activeShow) {
      setEpisodeQuery(text);
    } else {
      setCatalogQuery(text);
      setLimit(INITIAL_CHUNK);
    }
    setCursor(text.trim() ? 0 : -1);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }

  function handleFormatChange(next: RoomMediaFormat) {
    setFormat(next);
    setLimit(INITIAL_CHUNK);
    setCursor(-1);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }

  function getColumnCount(): number {
    const grid = gridRef.current;
    if (!grid) return 1;
    const template = getComputedStyle(grid).gridTemplateColumns;
    if (!template || template === "none") return 1;
    return Math.max(1, template.trim().split(/\s+/).length);
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      const idx = activeCursor >= 0 ? activeCursor : 0;
      if (activeShow) {
        const ep = visibleEpisodes[idx];
        if (ep) dismiss(ep.id);
        return;
      }
      const match = catalogResults[idx];
      if (!match) return;
      if (match.kind === "item") dismiss(match.item.id);
      else openShow(match.show);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (totalChoicesCount === 0) return;
      event.preventDefault();
      const cols = getColumnCount();
      const step = event.key === "ArrowDown" ? cols : -cols;
      const next =
        activeCursor < 0
          ? 0
          : Math.max(0, Math.min(totalChoicesCount - 1, activeCursor + step));
      if (!activeShow && next >= limit - cols) {
        setLimit((prev) => Math.max(prev, next + CHUNK_STEP));
      }
      setCursor(next);
    }
  }

  const query = activeShow ? episodeQuery : catalogQuery;
  const searchLabel = activeShow
    ? vi
      ? `Tìm tập trong ${activeShow.name}`
      : `Search episodes in ${activeShow.name}`
    : vi
      ? "Tìm phim lẻ, phim bộ hoặc mã tập (S01E01)"
      : "Search movies, TV shows, or episode (S01E01)";

  return (
    <dialog
      ref={dialog}
      className={styles.sheet}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          dismiss();
        }
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <div className={styles.panel}>
        <header
          className={styles.header}
          onPointerDown={(event) => {
            if (
              !event.isPrimary ||
              event.button !== 0 ||
              (event.target as Element).closest("button")
            ) {
              return;
            }
            event.currentTarget.setPointerCapture(event.pointerId);
            dragStart.current = event.clientY;
          }}
          onPointerMove={(event) => {
            if (dragStart.current === null || !event.isPrimary) return;
            const delta = Math.max(0, event.clientY - dragStart.current);
            dialog.current!.style.transform = `translateY(${delta}px)`;
          }}
          onPointerUp={(event) => {
            if (event.isPrimary) finishDrag(event.clientY);
          }}
          onLostPointerCapture={() => finishDrag(null)}
        >
          <div className={styles.headerStart}>
            {activeShow && (
              <button
                type="button"
                className={styles.backBtn}
                onClick={closeShow}
                aria-label={vi ? "Quay lại tất cả phim" : "Back to all titles"}
              >
                <ArrowLeft aria-hidden />
                <span>{vi ? "Tất cả phim" : "All titles"}</span>
              </button>
            )}
            <div className={styles.titleRow}>
              <h2 id={titleId} className={styles.sheetTitle}>
                {activeShow ? activeShow.name : vi ? "Chọn phim" : "Choose a title"}
              </h2>
              <span className={styles.countPill} role="status">
                {totalChoicesCount.toLocaleString(vi ? "vi-VN" : "en-US")}
              </span>
            </div>
          </div>

          <div className={styles.headerEnd}>
            {selected && allowClear && (
              <button
                type="button"
                className={styles.standbyBtn}
                onClick={() => dismiss("")}
              >
                <Sparkles aria-hidden />
                <span>{vi ? "Bỏ phim (Chế độ chờ)" : "Remove title (Standby)"}</span>
              </button>
            )}
            {!activeShow && selectedShow && (
              <button
                type="button"
                className={styles.quickShowBtn}
                onClick={() => openShow(selectedShow)}
              >
                <ListVideo aria-hidden />
                <span>
                  {vi ? `Các tập ${selectedShow.name}` : `${selectedShow.name} episodes`}
                </span>
              </button>
            )}
            <button
              type="button"
              className={styles.closeBtn}
              aria-label={vi ? "Đóng bảng chọn phim" : "Close picker"}
              onClick={() => dismiss()}
            >
              <X aria-hidden />
            </button>
          </div>
        </header>

        <div className={styles.toolbar}>
          <div className={styles.search}>
            <Search aria-hidden />
            <input
              ref={input}
              type="text"
              role="combobox"
              enterKeyHint="search"
              aria-label={searchLabel}
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeCursor >= 0 ? `${listId}-${activeCursor}` : undefined}
              placeholder={`${searchLabel}…`}
              autoComplete="off"
              value={query}
              onChange={(event) => updateQuery(event.target.value)}
              onKeyDown={handleKey}
            />
            {query && (
              <button
                type="button"
                className={styles.clearBtn}
                aria-label={vi ? "Xóa tìm kiếm" : "Clear search"}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  updateQuery("");
                  input.current?.focus({ preventScroll: true });
                }}
              >
                <X aria-hidden />
              </button>
            )}
          </div>

          {!activeShow && catalog.movieCount > 0 && catalog.showCount > 0 && (
            <ChoiceGroup
              label={vi ? "Loại phim" : "Format"}
              variant="segmented"
              choices={formatChoices}
              value={format}
              onChange={handleFormatChange}
            />
          )}

          {activeShow && !episodeQuery.trim() && activeShow.seasons.length > 1 && (
            <ChoiceGroup
              label={vi ? "Mùa" : "Season"}
              variant="segmented"
              choices={seasonChoices}
              value={String(activeSeason)}
              onChange={(val) => {
                setActiveSeason(Number(val));
                setCursor(-1);
                if (bodyRef.current) bodyRef.current.scrollTop = 0;
              }}
            />
          )}
        </div>

        <div
          ref={bodyRef}
          className={styles.body}
          id={listId}
          onScroll={({ currentTarget }) => {
            if (activeShow || visibleCatalog.length >= catalogResults.length) return;
            const remaining =
              currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight;
            if (remaining < 640) {
              setLimit((prev) => Math.min(catalogResults.length, prev + CHUNK_STEP));
            }
          }}
        >
          {activeShow ? (
            visibleEpisodes.length > 0 ? (
              <ul ref={gridRef} className={styles.episodeGrid}>
                {visibleEpisodes.map((ep, index) => {
                  const isSelected = selected?.id === ep.id;
                  const progress = progressById?.get(ep.id);
                  const watched = Boolean(progress?.finished);
                  const inProgress = Boolean(
                    progress && !watched && progress.position_secs >= CONTINUE_MIN_SECS,
                  );
                  const pct = inProgress && progress ? watchedPercent(progress) : undefined;
                  const epTitle =
                    vi && ep.name === `Episode ${ep.episode}` ? `Tập ${ep.episode}` : ep.name;

                  return (
                    <li key={ep.id}>
                      <button
                        id={`${listId}-${index}`}
                        type="button"
                        aria-pressed={isSelected}
                        data-active={activeCursor === index || undefined}
                        className={cx(styles.epCard, isSelected && styles.epSelected)}
                        onClick={() => dismiss(ep.id)}
                      >
                        <div className={styles.epThumb}>
                          <PosterArt
                            ratio="wide"
                            seed={`${activeShow.name}-${ep.episodeCode ?? ep.name}`}
                            caption={ep.episodeCode ?? undefined}
                            src={widePictureOf(ep)}
                          />
                          <span className={styles.epBadges}>
                            {isSelected && (
                              <Badge surface="overlay" tone="accent" icon={Check}>
                                {vi ? "Đang chọn" : "Selected"}
                              </Badge>
                            )}
                            {watched && !isSelected && (
                              <Badge surface="overlay" tone="success" icon={Check}>
                                {vi ? "Đã xem" : "Watched"}
                              </Badge>
                            )}
                            {ep.quality && (
                              <Badge
                                surface="overlay"
                                tone={ep.quality === "4K" ? "glow" : "neutral"}
                              >
                                {ep.quality}
                              </Badge>
                            )}
                          </span>
                          <span className={styles.epPlayHover} aria-hidden>
                            <Play />
                          </span>
                          {pct !== undefined && (
                            <ProgressBar
                              className={styles.epProgress}
                              value={pct}
                              label={vi ? `Đã xem ${Math.round(pct)}%` : `${Math.round(pct)}% watched`}
                            />
                          )}
                        </div>

                        <div className={styles.epBody}>
                          <div className={styles.epMeta}>
                            <span className={styles.epCode}>{ep.episodeCode}</span>
                            {ep.runtimeMins && (
                              <span className={styles.epDuration}>
                                {formatDuration(ep.runtimeMins * 60)}
                              </span>
                            )}
                          </div>
                          <p className={styles.epTitle}>
                            <Metadata text={epTitle} />
                          </p>
                          {ep.overview && (
                            <p className={styles.epOverview}>
                              <Metadata text={ep.overview} />
                            </p>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className={styles.empty}>
                <SearchX aria-hidden />
                <p>{vi ? "Không tìm thấy tập phim phù hợp." : "No matching episodes."}</p>
              </div>
            )
          ) : visibleCatalog.length > 0 ? (
            <ul ref={gridRef} className={styles.posterGrid}>
              {visibleCatalog.map((entry, index) => {
                if (entry.kind === "show") {
                  const chosenInShow =
                    selected?.kind === "episode" && showKey(selected) === entry.show.key
                      ? selected
                      : undefined;
                  return (
                    <li key={entry.id}>
                      <MediaCard
                        buttonId={`${listId}-${index}`}
                        data={showCard(entry.show, progressById)}
                        size="lg"
                        showKind={format === "all"}
                        selected={Boolean(chosenInShow)}
                        selectedLabel={chosenInShow?.episodeCode ?? undefined}
                        active={activeCursor === index}
                        onSelect={() => openShow(entry.show)}
                      />
                    </li>
                  );
                }

                const item = entry.item;
                const isSelected = selected?.id === item.id;
                return (
                  <li key={entry.id}>
                    <MediaCard
                      buttonId={`${listId}-${index}`}
                      data={itemCard(item, progressById?.get(item.id))}
                      size="lg"
                      showKind={format === "all" || item.kind === "episode"}
                      selected={isSelected}
                      selectedLabel={
                        item.kind === "episode" && item.episodeCode ? item.episodeCode : undefined
                      }
                      active={activeCursor === index}
                      onSelect={() => dismiss(item.id)}
                    />
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className={styles.empty}>
              <SearchX aria-hidden />
              <p>{vi ? "Không tìm thấy phim phù hợp." : "No matching titles."}</p>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
