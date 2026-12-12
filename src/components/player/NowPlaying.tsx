import {
  createContext,
  lazy,
  Suspense,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Maximize2, Pause, Play, X } from "lucide-react";
import { useLocation, useNavigate } from "react-router";
import { IconButton } from "@/components/ui/IconButton";
import { cx } from "@/lib/cx";
import type { LivePlayerProps } from "@/pages/live/LivePlayer";
import type { PlayerProps } from "@/pages/watch/Player";
import styles from "./NowPlaying.module.scss";
import { useCornerFrame } from "./useCornerFrame";

const Player = lazy(async () => ({ default: (await import("@/pages/watch/Player")).Player }));
const LivePlayer = lazy(async () => ({ default: (await import("@/pages/live/LivePlayer")).LivePlayer }));

/** What is playing, and the page it plays on. */
export type NowPlayingSpec =
  | { kind: "movie"; path: string; props: PlayerProps }
  | { kind: "live"; path: string; props: LivePlayerProps };

type Place = "none" | "page" | "corner";

interface NowPlayingActions {
  publish: (spec: NowPlayingSpec) => void;
  attachSlot: (slot: HTMLDivElement | null) => void;
  bringBack: () => void;
  toCorner: () => void;
}

const ActionsContext = createContext<NowPlayingActions | null>(null);

// A phone, upright or on its side, keeps the player on its page: a window in
// the corner would cover most of the screen.
const PHONE = "(max-width: 767.98px), (pointer: coarse) and (max-height: 540px)";
// Apart, so a player half in view does not flicker between page and corner.
const TO_CORNER_BELOW = 0.35;
const TO_PAGE_FROM = 0.6;
const MOVE_MS = 380;
const TOUCH_AWAKE_MS = 3000;
const MEDIA_EVENTS = ["play", "pause", "playing", "waiting", "canplay", "loadstart", "emptied", "ended"];
const HANDLES = ["nw", "ne", "sw", "se"] as const;

function isPhone(): boolean {
  return window.matchMedia(PHONE).matches;
}

function watchPhone(onChange: () => void): () => void {
  const query = window.matchMedia(PHONE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function navbarHeight(): number {
  return Math.round(document.querySelector("header")?.getBoundingClientRect().height ?? 0);
}

function sameSpec(current: NowPlayingSpec | null, next: NowPlayingSpec): boolean {
  if (!current || current.kind !== next.kind || current.path !== next.path) return false;
  const a = current.props as unknown as Record<string, unknown>;
  const b = next.props as unknown as Record<string, unknown>;
  const keys = Object.keys(b);
  return keys.length === Object.keys(a).length && keys.every((key) => Object.is(a[key], b[key]));
}

/**
 * Moves the player into `target`, gliding from where it was. A media element
 * keeps playing when it is moved, as long as it never leaves the document.
 */
function move(root: HTMLElement, target: HTMLElement, from: DOMRect | null) {
  const start = from ?? (root.isConnected ? root.getBoundingClientRect() : null);
  if (root.parentElement !== target) target.appendChild(root);
  for (const animation of root.getAnimations()) animation.cancel();
  if (!start || start.width === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const end = root.getBoundingClientRect();
  if (end.width === 0 || end.height === 0) return;
  const dx = start.left - end.left;
  const dy = start.top - end.top;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(start.width - end.width) < 1) return;
  root.animate(
    [
      {
        transformOrigin: "0 0",
        transform: `translate(${dx}px, ${dy}px) scale(${start.width / end.width}, ${start.height / end.height})`,
      },
      { transformOrigin: "0 0", transform: "none" },
    ],
    { duration: MOVE_MS, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
  );
}

/**
 * Keeps one player alive while the viewer moves around the app. On its page
 * the player sits in the page's spot; scrolled out of sight or on another
 * page it plays on in a small window, bottom right until the viewer moves it.
 */
export function NowPlayingProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const [spec, setSpec] = useState<NowPlayingSpec | null>(null);
  const [place, setPlace] = useState<Place>("none");
  const [paused, setPaused] = useState(true);
  const [busy, setBusy] = useState(false);
  const [awake, setAwake] = useState(false);
  // The player renders into this element, which moves between the page and
  // the corner without React remounting it.
  const [root] = useState(() => {
    const element = document.createElement("div");
    element.className = styles.root ?? "";
    return element;
  });
  const cornerRef = useRef<HTMLDivElement>(null);
  const cornerSlotRef = useRef<HTMLDivElement>(null);
  const specRef = useRef<NowPlayingSpec | null>(null);
  const slotRef = useRef<HTMLDivElement | null>(null);
  const inViewRef = useRef(true);
  // Sent to the corner by its own button: it stays there, in sight or not,
  // until it is brought back.
  const pinnedRef = useRef(false);
  const observerRef = useRef<IntersectionObserver | null>(null);
  const leftFromRef = useRef<DOMRect | null>(null);
  const pathRef = useRef(pathname);
  pathRef.current = pathname.startsWith("/explore/") ? pathname + search : pathname;
  const awakeTimer = useRef(0);
  const { grip, refit } = useCornerFrame(cornerRef);

  const setNowPlaying = useCallback((next: NowPlayingSpec | null) => {
    specRef.current = next;
    setSpec(next);
  }, []);

  const placePlayer = useCallback(() => {
    const current = specRef.current;
    const slot = slotRef.current;
    let target: HTMLElement | null = null;
    let next: Place = "none";
    if (current && slot && !pinnedRef.current && (inViewRef.current || isPhone())) {
      target = slot;
      next = "page";
    } else if (current && cornerSlotRef.current) {
      target = cornerSlotRef.current;
      next = "corner";
    }
    // Shown before the move, so the glide can measure where it lands.
    if (next === "corner") refit();
    cornerRef.current?.toggleAttribute("data-open", next === "corner");
    if (target) move(root, target, leftFromRef.current);
    else root.remove();
    leftFromRef.current = null;
    setPlace(next);
  }, [root, refit]);

  const publish = useCallback(
    (next: NowPlayingSpec) => {
      if (sameSpec(specRef.current, next)) return;
      setNowPlaying(next);
    },
    [setNowPlaying],
  );

  const attachSlot = useCallback(
    (slot: HTMLDivElement | null) => {
      observerRef.current?.disconnect();
      observerRef.current = null;
      if (slot) {
        slotRef.current = slot;
        inViewRef.current = true;
        // Opening the player's page brings the player back to it.
        pinnedRef.current = false;
        const observer = new IntersectionObserver(
          ([entry]) => {
            if (!entry) return;
            const ratio = entry.isIntersecting ? entry.intersectionRatio : 0;
            const inView = ratio >= TO_PAGE_FROM ? true : ratio < TO_CORNER_BELOW ? false : inViewRef.current;
            if (inView === inViewRef.current) return;
            inViewRef.current = inView;
            placePlayer();
          },
          // What sits under the navbar is out of sight too.
          { threshold: [0, TO_CORNER_BELOW, TO_PAGE_FROM, 1], rootMargin: `-${navbarHeight()}px 0px 0px 0px` },
        );
        observer.observe(slot);
        observerRef.current = observer;
        placePlayer();
        return;
      }
      // The page is going away, and its spot with it. Move the player out
      // first, as a video taken out of the document stops, then decide once
      // the next page is on screen: it may bring its own spot.
      const leaving = slotRef.current;
      slotRef.current = null;
      if (leaving && root.parentElement === leaving && cornerSlotRef.current) {
        leftFromRef.current = root.getBoundingClientRect();
        cornerSlotRef.current.appendChild(root);
      }
      queueMicrotask(() => {
        if (slotRef.current) return;
        if (specRef.current && isPhone()) {
          setNowPlaying(null);
          return;
        }
        placePlayer();
      });
    },
    [placePlayer, root, setNowPlaying],
  );

  const bringBack = useCallback(() => {
    const current = specRef.current;
    if (!current) return;
    if (pathRef.current === current.path && slotRef.current) {
      pinnedRef.current = false;
      if (inViewRef.current) placePlayer();
      else window.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      navigate(current.path);
    }
  }, [navigate, placePlayer]);

  const toCorner = useCallback(() => {
    if (!specRef.current || isPhone()) return;
    pinnedRef.current = true;
    // A fullscreen player leaves fullscreen first, or the corner would be
    // drawn under it.
    if (document.fullscreenElement) {
      void document
        .exitFullscreen()
        .catch(() => undefined)
        .then(() => {
          if (pinnedRef.current) placePlayer();
        });
      return;
    }
    placePlayer();
  }, [placePlayer]);

  const stop = useCallback(() => setNowPlaying(null), [setNowPlaying]);

  const hasSpec = spec !== null;
  useLayoutEffect(() => {
    placePlayer();
  }, [hasSpec, placePlayer]);

  // The corner's buttons follow whichever video is playing, movie or channel.
  useEffect(() => {
    const sync = () => {
      const video = root.querySelector("video");
      if (!video) {
        setPaused(true);
        setBusy(false);
        return;
      }
      setPaused(video.paused);
      // A live channel that is still tuning is waiting too: it starts by itself.
      setBusy(video.readyState < 3 && (!video.paused || video.autoplay));
    };
    // Media events do not bubble, but they can be caught on the way down.
    for (const name of MEDIA_EVENTS) root.addEventListener(name, sync, true);
    sync();
    return () => {
      for (const name of MEDIA_EVENTS) root.removeEventListener(name, sync, true);
    };
  }, [root, place]);

  useEffect(() => () => window.clearTimeout(awakeTimer.current), []);

  const togglePlay = () => {
    const video = root.querySelector("video");
    if (!video) return;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
  };

  const actions = useMemo(
    () => ({ publish, attachSlot, bringBack, toCorner }),
    [publish, attachSlot, bringBack, toCorner],
  );
  const mini = place === "corner";
  const backLabel = spec?.kind === "live" ? "Back to the channel" : "Back to the player";

  return (
    <ActionsContext value={actions}>
      {children}
      {spec &&
        createPortal(
          <Suspense fallback={null}>
            {spec.kind === "movie" ? (
              // A new file is a new player: its own session, progress and tracks.
              <Player key={spec.props.item.id} {...spec.props} mini={mini} />
            ) : (
              <LivePlayer key="live" {...spec.props} mini={mini} />
            )}
          </Suspense>,
          root,
        )}
      <div
        ref={cornerRef}
        className={styles.corner}
        role="region"
        aria-label="Mini player"
        onPointerDown={(event) => {
          if (event.pointerType !== "touch") return;
          setAwake(true);
          window.clearTimeout(awakeTimer.current);
          awakeTimer.current = window.setTimeout(() => setAwake(false), TOUCH_AWAKE_MS);
        }}
      >
        <div ref={cornerSlotRef} className={styles.cornerSlot} />
        {mini && (
          <div className={cx(styles.controls, (awake || paused) && styles.controlsShown)}>
            <IconButton icon={Maximize2} label={backLabel} variant="scrim" size="sm" className={styles.back} onClick={bringBack} />
            <IconButton icon={X} label="Close" variant="scrim" size="sm" className={styles.close} onClick={stop} />
            {busy ? (
              <span className={styles.spinner} aria-hidden />
            ) : (
              <IconButton
                icon={paused ? Play : Pause}
                label={paused ? "Play" : "Pause"}
                variant="scrim"
                className={styles.toggle}
                onClick={togglePlay}
              />
            )}
          </div>
        )}
        {mini &&
          HANDLES.map((handle) => (
            <span
              key={handle}
              className={styles.handle}
              data-handle={handle}
              data-grip={handle === grip ? "" : undefined}
              aria-hidden
            />
          ))}
      </div>
    </ActionsContext>
  );
}

/**
 * The app's own picture in picture: the player's button sends it to the
 * corner window. A phone has no corner window and uses its own instead.
 */
export function useMiniWindow(): { available: boolean; open: () => void } {
  const actions = use(ActionsContext);
  const phone = useSyncExternalStore(watchPhone, isPhone);
  return useMemo(
    () => ({ available: Boolean(actions) && !phone, open: actions?.toCorner ?? noop }),
    [actions, phone],
  );
}

function noop() {}

function useNowPlayingActions(): NowPlayingActions {
  const actions = use(ActionsContext);
  if (!actions) throw new Error("NowPlayingProvider is missing");
  return actions;
}

/**
 * The page's spot for the player, inside the page's own frame, and what to
 * play in it. Leaving the page does not stop what plays.
 */
export function PlayerSlot({ spec }: { spec: NowPlayingSpec }) {
  const { publish, attachSlot, bringBack } = useNowPlayingActions();
  // Runs after the spot is attached, so the player has somewhere to go.
  useLayoutEffect(() => {
    publish(spec);
  });
  return (
    <div ref={attachSlot} className={styles.slot}>
      <div className={styles.away}>
        <p>Playing in the mini player</p>
        <button type="button" className={styles.awayButton} onClick={bringBack}>
          Bring it back
        </button>
      </div>
    </div>
  );
}
