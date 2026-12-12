import { useState, type ComponentPropsWithoutRef } from "react";
import { artStyle } from "@/lib/art";
import { cx } from "@/lib/cx";
import type { useHeroTrailer } from "./useHeroTrailer";
import { PosterArt } from "./PosterArt";
import styles from "./Hero.module.scss";

type Props = ComponentPropsWithoutRef<"section"> & {
  seed: string;
  poster: string | null | undefined;
  backdrop?: string | null;
  trailer?: ReturnType<typeof useHeroTrailer>;
};
export function HeroFrame({ seed, poster, backdrop, trailer, children, ...props }: Props) {
  const [loadedBackdrop, setLoadedBackdrop] = useState<string | null>(null);
  const showsBackdrop = !!backdrop && loadedBackdrop === backdrop;
  return (
    <section
      className={cx(styles.hero, (showsBackdrop || trailer?.playing) && styles.hasBackdrop)}
      style={artStyle(seed)}
      {...props}
    >
      <div aria-hidden className={styles.backdrop}>
        {backdrop && (
          <img
            key={backdrop}
            className={styles.backdropImage}
            src={backdrop}
            alt=""
            fetchPriority="high"
            onLoad={() => setLoadedBackdrop(backdrop)}
          />
        )}
        {trailer?.layer}
        <span className={styles.halo} />
        <span className={styles.haloInner} />
      </div>

      {trailer?.controls}
      <div className={cx("container", styles.content)}>
        {poster !== undefined && <PosterArt seed={seed} title={seed} src={poster} eager className={styles.detailCover} />}
        {children}
      </div>
    </section>
  );
}
