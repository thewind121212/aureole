import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { artStyle } from "@/lib/art";
import { cx } from "@/lib/cx";
import styles from "./PosterArt.module.scss";

const RETRY_DELAYS_MS = [2_000, 5_000] as const;

interface PosterArtProps {
  /** Text the colors are derived from; episodes pass the show name. */
  seed: string;
  /** Printed on the art; leave empty when the card shows it elsewhere. */
  title?: string;
  /** Small line above the title, such as "S01E03" or a year. */
  caption?: string;
  /** A real picture from HolyArrs. The generated art shows until it loads, and stays if it fails. */
  src?: string | null;
  ratio?: "poster" | "wide";
  /** Load at once: for pictures in the first screen, such as the hero. */
  eager?: boolean;
  className?: string;
}

interface ImageState {
  src: string | null | undefined;
  status: "loading" | "loaded" | "failed";
  attempt: number;
}

/** Cover art: the HolyArrs picture when there is one, generated art otherwise. Decorative only. */
export function PosterArt({ seed, title = "", caption, src, ratio = "poster", eager, className }: PosterArtProps) {
  const [state, setState] = useState<ImageState>({ src, status: "loading", attempt: 0 });
  const status = state.src === src ? state.status : "loading";
  const attempt = state.src === src ? state.attempt : 0;

  useEffect(() => {
    if (!src || status !== "failed" || attempt >= RETRY_DELAYS_MS.length) return;
    const timer = window.setTimeout(() => {
      setState({ src, status: "loading", attempt: attempt + 1 });
    }, RETRY_DELAYS_MS[attempt]);
    return () => window.clearTimeout(timer);
  }, [src, status, attempt]);

  const imgRef = useCallback(
    (node: HTMLImageElement | null) => {
      if (node && node.complete && node.naturalWidth > 0) {
        setState((prev) =>
          prev.src === src && prev.status === "loaded"
            ? prev
            : { src, status: "loaded", attempt: prev.src === src ? prev.attempt : 0 },
        );
      }
    },
    [src],
  );

  const picture = src && status !== "failed" ? src : null;
  // The styles shrink the title until its longest word fits on one line.
  const longest = Math.max(1, ...title.split(/\s+/).map((word) => word.length));
  const style = { ...artStyle(seed), "--longest": longest } as CSSProperties;

  return (
    <div
      aria-hidden
      className={cx(styles.art, styles[ratio], picture && status === "loaded" && styles.hasPicture, className)}
      style={style}
    >
      <span className={styles.ring} />
      {(title || caption) && (
        <span className={styles.label}>
          {caption && <span className={styles.caption}>{caption}</span>}
          {title && <span className={styles.title}>{title}</span>}
        </span>
      )}
      {picture && (
        <img
          ref={imgRef}
          key={`${picture}#${attempt}`}
          className={styles.picture}
          src={picture}
          alt=""
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          onLoad={() => setState({ src, status: "loaded", attempt })}
          onError={() => setState({ src, status: "failed", attempt })}
        />
      )}
    </div>
  );
}
