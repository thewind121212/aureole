import { useState, useSyncExternalStore, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { artStyle } from "@/lib/art";
import { cx } from "@/lib/cx";
import type { useHeroTrailer } from "./useHeroTrailer";
import { PosterArt } from "./PosterArt";
import styles from "./Hero.module.scss";

const phone = window.matchMedia("(max-width: 767.98px)");
function subscribe(update: () => void) {
  phone.addEventListener("change", update);
  return () => phone.removeEventListener("change", update);
}

type Props = ComponentPropsWithoutRef<"section"> & {
  seed: string;
  poster: string | null | undefined;
  backdrop?: string | null;
  trailer?: ReturnType<typeof useHeroTrailer>;
  mobile?: ReactNode;
};
export function HeroFrame({ seed, poster, backdrop, trailer, mobile, children, ...props }: Props) {
  const compact = useSyncExternalStore(subscribe, () => phone.matches) && mobile !== undefined;
  const picture = backdrop || (compact ? poster : null);
  const [loadedBackdrop, setLoadedBackdrop] = useState<string | null>(null);
  const showsBackdrop = !!picture && loadedBackdrop === picture;
  return (
    <section
      className={cx(styles.hero, compact && styles.compact, (showsBackdrop || trailer?.playing) && styles.hasBackdrop)}
      style={artStyle(seed)}
      {...props}
    >
      <div aria-hidden className={styles.backdrop}>
        {picture && (
          <img
            key={picture}
            className={styles.backdropImage}
            src={picture}
            alt=""
            fetchPriority="high"
            onLoad={() => setLoadedBackdrop(picture)}
          />
        )}
        {trailer?.layer}
        <span className={styles.halo} />
        <span className={styles.haloInner} />
      </div>

      {trailer?.controls}
      <div className={cx("container", styles.content)}>
        {!compact && poster !== undefined && <PosterArt seed={seed} title={seed} src={poster} eager className={styles.detailCover} />}
        {compact ? mobile : children}
      </div>
    </section>
  );
}
