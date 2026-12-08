import { useState, type CSSProperties } from "react";
import { artStyle } from "@/lib/art";
import { cx } from "@/lib/cx";
import styles from "./PosterArt.module.scss";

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

/** Cover art: the HolyArrs picture when there is one, generated art otherwise. Decorative only. */
export function PosterArt({ seed, title = "", caption, src, ratio = "poster", eager, className }: PosterArtProps) {
  const [shown, setShown] = useState<"loading" | "loaded" | "failed">("loading");
  const picture = src && shown !== "failed" ? src : null;
  // The styles shrink the title until its longest word fits on one line.
  const longest = Math.max(1, ...title.split(/\s+/).map((word) => word.length));
  const style = { ...artStyle(seed), "--longest": longest } as CSSProperties;

  return (
    <div
      aria-hidden
      className={cx(styles.art, styles[ratio], picture && shown === "loaded" && styles.hasPicture, className)}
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
          key={picture}
          className={styles.picture}
          src={picture}
          alt=""
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          onLoad={() => setShown("loaded")}
          onError={() => setShown("failed")}
        />
      )}
    </div>
  );
}
