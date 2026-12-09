import { useCallback, useEffect, useRef, useState } from "react";
import { RotateCw } from "lucide-react";
import { useParams, useSearchParams } from "react-router";
import { paths } from "@/app/paths";
import { Notice } from "@/components/feedback/Notice";
import { PlayerSlot } from "@/components/player/NowPlaying";
import { Button, ButtonLink } from "@/components/ui/Button";
import { useLibrary } from "@/hooks/useLibrary";
import { artStyle } from "@/lib/art";
import { cx } from "@/lib/cx";
import { episodeAfter, episodeBefore, showKey, type LibraryItem } from "@/lib/library";
import { WatchDetails } from "./WatchDetails";
import styles from "./WatchPage.module.scss";

const THEATER_KEY = "aureole.player.theater";

// The player plays from the app's frame, not this page; fetch it with the page.
void import("./Player");

// A phone turned on its side: the player fills the screen, and goes back to
// the page when it is turned upright again.
const SIDEWAYS_PHONE = "(orientation: landscape) and (pointer: coarse) and (max-height: 540px)";

function readTheater(): boolean {
  try {
    return localStorage.getItem(THEATER_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * The player sits at the top of the page, under the navbar, with what is
 * playing written below it. Fullscreen is the viewer's choice: the button,
 * the F key or a double click.
 */
export function WatchPage() {
  const { movieId = "" } = useParams();
  const [params] = useSearchParams();
  const { status, error, reload, library } = useLibrary();
  // The library reloads by itself when HolyArrs changes files. If it swaps
  // the file being watched for a better copy, the film keeps playing.
  const opened = useRef<LibraryItem | null>(null);
  // Outlives each episode's player, so fullscreen carries on to the next one.
  const frameRef = useRef<HTMLDivElement>(null);
  const [theater, setTheater] = useState(readTheater);
  const [expanded, setExpanded] = useState(() => window.matchMedia(SIDEWAYS_PHONE).matches);

  const toggleTheater = useCallback(() => {
    setTheater((current) => {
      try {
        localStorage.setItem(THEATER_KEY, current ? "0" : "1");
      } catch {
        // Private windows may refuse storage; theater mode still works for this visit.
      }
      return !current;
    });
  }, []);

  useEffect(() => {
    const sideways = window.matchMedia(SIDEWAYS_PHONE);
    const follow = () => setExpanded(sideways.matches);
    sideways.addEventListener("change", follow);
    return () => sideways.removeEventListener("change", follow);
  }, []);

  // While the player fills the window, the page behind it must not scroll.
  useEffect(() => {
    if (!expanded) return;
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = before;
    };
  }, [expanded]);

  if (status === "loading") {
    return (
      <div className={styles.stage}>
        <div className={cx(styles.frame, styles.frameLoading)} role="status">
          <span className="visually-hidden">Opening the player</span>
        </div>
      </div>
    );
  }
  const found = library?.items.find((candidate) => candidate.id === movieId);
  if (found) opened.current = found;
  const item = found ?? (opened.current?.id === movieId ? opened.current : undefined);
  if (error || !library || !item) {
    return (
      <div className={cx("container", styles.message)}>
        <Notice
          kind={error ? "error" : "empty"}
          title={error ? "The player could not open." : "This file is not on the server any more."}
          action={
            error ? (
              <Button variant="secondary" icon={RotateCw} onClick={reload}>
                Try again
              </Button>
            ) : (
              <ButtonLink to={paths.home} variant="secondary">
                Back to the library
              </ButtonLink>
            )
          }
        >
          {error?.message ?? "It may have been moved or renamed."}
        </Notice>
      </div>
    );
  }

  const saved = library.progressById.get(item.id);
  const fromStart = params.get("from") === "start";
  const key = showKey(item);
  const show = key ? (library.shows.find((s) => s.key === key) ?? null) : null;
  const prev = episodeBefore(library.items, item);
  const next = episodeAfter(library.items, item);
  return (
    <article style={artStyle(show?.name ?? item.name)}>
      <div className={cx(styles.stage, expanded ? styles.expanded : theater && styles.theater)}>
        <div ref={frameRef} className={styles.frame}>
          <PlayerSlot
            spec={{
              kind: "movie",
              path: paths.watch(item.id),
              props: {
                item,
                show,
                progressById: library.progressById,
                startSecs: fromStart || !saved || saved.finished ? 0 : saved.resume_secs,
                savedAudioTrack: saved?.audio_track ?? null,
                savedSubtitleTrack: saved?.subtitle_track ?? null,
                prev,
                next,
                backTo: key ? paths.show(key) : item.kind === "movie" ? paths.movie(item.id) : paths.home,
                frameRef,
                theater,
                onToggleTheater: toggleTheater,
                expanded,
                onExpandedChange: setExpanded,
              },
            }}
          />
        </div>
      </div>
      <WatchDetails item={item} show={show} progressById={library.progressById} prev={prev} next={next} />
    </article>
  );
}
