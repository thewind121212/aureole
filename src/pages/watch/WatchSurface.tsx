import { useState, useRef, useEffect, useCallback } from "react";
import { PlayerSlot } from "@/components/player/NowPlaying";
import { artStyle } from "@/lib/art";
import { cx } from "@/lib/cx";
import { watchPath } from "@/app/paths";
import type { PlayerProps } from "./Player";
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

type Props = Omit<PlayerProps, "frameRef" | "theater" | "onToggleTheater" | "expanded" | "onExpandedChange" | "mini">;
export function WatchSurface(props: Props) {
  const { item, show, progressById, prev, next } = props;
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

  return (
    <article style={artStyle(show?.name ?? item.name)}>
      <div className={cx(styles.stage, expanded ? styles.expanded : theater && styles.theater)}>
        <div ref={frameRef} className={styles.frame}>
          <PlayerSlot
            spec={{
              kind: "movie",
              path: watchPath(item),
              props: {
                ...props,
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
      <WatchDetails item={item} show={show} progressById={progressById} prev={prev} next={next} />
    </article>
  );
}
