import { autoplayTrailers } from "./trailerPrefs";
import { isIPhone, useIPhoneBackground } from "@/components/player/iphone";
import { useEffect, useState } from "react";
import { Clapperboard, Maximize2, Minimize2, Volume2, VolumeX, X } from "lucide-react";
import { label, useLanguage } from "@/app/Language";
import buttonStyles from "@/components/ui/Button.module.scss";
import { Button } from "@/components/ui/Button";
import styles from "@/components/media/Hero.module.scss";
import { BannerTrailer } from "./BannerTrailer";

// A numeric library ID and an Explore slug resolve through the same player.
export function useHeroTrailer(id: number | string | undefined, fallbackKey?: string | null) {
  const { language } = useLanguage();
  const [preview, setPreview] = useState<{
    id: typeof id;
    mode: "waiting" | "playing" | "stopped" | "unavailable";
    muted: boolean;
    expanded?: boolean;
    ready?: boolean;
  }>({ id, mode: "waiting", muted: true });
  if (preview.id !== id) setPreview({ id, mode: "waiting", muted: true });
  const mode = preview.id === id ? preview.mode : "waiting";
  const [autoplay] = useState(autoplayTrailers);
  const manual = mode === "waiting" && !autoplay;
  const ready = preview.id === id && preview.ready;
  const trailerMuted = preview.muted;
  const showTrailer = id !== undefined && mode === "playing";
  useEffect(() => {
    if (id === undefined || mode !== "waiting" || manual) return;
    let timer: number;
    function schedule() {
      window.clearTimeout(timer);
      if (isIPhone && document.hidden) return;
      timer = window.setTimeout(() => {
        if (!isIPhone || !document.hidden) setPreview({ id, mode: "playing", muted: true });
      }, 1600);
    }
    schedule();
    if (isIPhone) document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [id, mode, manual]);
  const expanded = showTrailer && !!preview.expanded;
  const zoomLabel = expanded ? "Shrink trailer" : "Expand trailer";
  useEffect(() => {
    if (!expanded) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setPreview((p) => ({ ...p, expanded: false }));
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [expanded]);
  function stop() {
    setPreview({ id, mode: "stopped", muted: true, ready: true });
  }
  useIPhoneBackground(() => {
    if (showTrailer) stop();
  });
  function toggle() {
    if (showTrailer) stop();
    else setPreview({ id, mode: "playing", muted: false, ready: true });
  }
  return {
    playing: showTrailer,
    layer: id !== undefined && (showTrailer || manual) && (
      <BannerTrailer
        key={id}
        titleId={id}
        fallbackKey={fallbackKey}
        active
        manual={manual}
        onReady={() => setPreview((p) => (p.id === id && !p.ready ? { ...p, ready: true } : p))}
        expanded={expanded}
        muted={trailerMuted}
        onUnavailable={() => setPreview({ id, mode: "unavailable", muted: true })}
      />
    ),
    controls: ready && (showTrailer ? (
      <div
        className={styles.trailerControls}
        data-expanded={expanded}
        onKeyDown={(event) => {
          if (!expanded || event.key !== "Tab") return;
          const buttons = event.currentTarget.querySelectorAll("button");
          const first = buttons[0],
            last = buttons[buttons.length - 1];
          if (event.shiftKey ? event.target === first : event.target === last) {
            event.preventDefault();
            (event.shiftKey ? last : first)?.focus();
          }
        }}
      >
        <button
          type="button"
          className={styles.trailerBtn}
          aria-label={trailerMuted ? "Unmute trailer" : "Mute trailer"}
          title={trailerMuted ? "Unmute trailer" : "Mute trailer"}
          onClick={() => setPreview((p) => ({ ...p, muted: !p.muted }))}
        >
          {trailerMuted ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}
        </button>
        <button
          type="button"
          className={styles.trailerBtn + " " + buttonStyles.rose}
          aria-label={zoomLabel}
          title={zoomLabel}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            setPreview((p) => ({ ...p, expanded: !p.expanded }));
          }}
        >
          {expanded ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
        </button>
        <button
          type="button"
          className={styles.trailerBtn}
          aria-label={label("Stop trailer", language)}
          title={label("Stop trailer", language)}
          onClick={stop}
        >
          <X aria-hidden />
        </button>
      </div>
    ) : (
      <button
        type="button"
        className={styles.trailerBtn + " " + styles.trailerReplay}
        aria-label={label("Trailer", language)}
        title={label("Trailer", language)}
        onClick={toggle}
      >
        <Clapperboard aria-hidden />
      </button>
    )),
    button: ready && (
      <Button className={styles.trailerAction} size="lg" variant="secondary" icon={showTrailer ? X : Clapperboard} onClick={toggle}>
        {showTrailer ? "Stop trailer" : "Trailer"}
      </Button>
    ),
  };
}
