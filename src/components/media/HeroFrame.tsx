import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentPropsWithoutRef, type ReactNode } from "react";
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
  title?: string;
  poster: string | null | undefined;
  backdrop?: string | null;
  trailer?: ReturnType<typeof useHeroTrailer>;
  mobile?: ReactNode;
};
export function HeroFrame({ seed, title, poster, backdrop, trailer, mobile, children, ...props }: Props) {
  const heroRef = useRef<HTMLElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const compact = useSyncExternalStore(subscribe, () => phone.matches) && mobile !== undefined;
  const picture = backdrop || (compact ? poster : null);
  const [loadedBackdrop, setLoadedBackdrop] = useState<string | null>(null);
  const showsBackdrop = !!picture && loadedBackdrop === picture;
  const onViewportChange = trailer?.onViewportChange;
  const expanded = Boolean(trailer?.expanded);
  const shrinking = Boolean(trailer?.shrinking);
  const finishShrink = trailer?.finishShrink;
  const playing = Boolean(trailer?.playing);
  const prevExpandedRef = useRef(false);
  const animRef = useRef<Animation[]>([]);
  const ariaLabel = props["aria-label"];
  const trailerTitle = title ?? (ariaLabel && !/spotlight|featured pick/i.test(ariaLabel) ? ariaLabel : seed);

  useEffect(() => {
    const node = heroRef.current;
    if (!node || !onViewportChange || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        const visible = entry.isIntersecting && entry.intersectionRatio >= 0.2;
        onViewportChange(visible, entry.boundingClientRect.top < 0);
      },
      { rootMargin: "-64px 0px 0px 0px", threshold: [0, 0.2] },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [onViewportChange]);

  // Pure GPU-composited FLIP morph (clip-path on backdrop + uniform transform on video layer)
  // so expanding and returning to the hero banner run at 60/120fps with zero layout reflow,
  // zero object-fit snap, and zero flash on handoff.
  useLayoutEffect(() => {
    const wasExpanded = prevExpandedRef.current;
    prevExpandedRef.current = expanded;

    const hero = heroRef.current;
    const backdropEl = backdropRef.current;
    if (!hero || !backdropEl) return;

    if (!expanded) {
      for (const anim of animRef.current) anim.cancel();
      animRef.current = [];
      return;
    }

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      if (shrinking) finishShrink?.();
      return;
    }

    function computeGeometry() {
      const rect = hero!.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const top = Math.max(0, rect.top);
      const left = Math.max(0, rect.left);
      const right = Math.max(0, vw - rect.right);
      const bottom = Math.max(0, vh - rect.bottom);
      const heroClip = `inset(${top}px ${right}px ${bottom}px ${left}px)`;
      const fullClip = "inset(0px 0px 0px 0px)";

      const video = backdropEl!.querySelector("video");
      const media = video ?? backdropEl!.querySelector("iframe");
      const layer = media?.parentElement ?? null;
      const ar = video && video.videoWidth > 0 && video.videoHeight > 0
        ? video.videoWidth / video.videoHeight
        : 16 / 9;
      const fw = Math.min(vw, vh * ar);
      const hw = Math.max(rect.width, rect.height * ar);
      const scale = fw > 0 ? hw / fw : 1;
      const dx = rect.left + rect.width / 2 - vw / 2;
      const dy = rect.top + rect.height / 2 - vh / 2;
      const heroTransform = `translate(${dx}px, ${dy}px) scale(${scale})`;
      const fullTransform = "translate(0px, 0px) scale(1)";

      return { heroClip, fullClip, layer, heroTransform, fullTransform };
    }

    if (!wasExpanded && expanded && !shrinking) {
      for (const anim of animRef.current) anim.cancel();
      const { heroClip, fullClip, layer, heroTransform, fullTransform } = computeGeometry();
      const opts: KeyframeAnimationOptions = { duration: 320, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };
      const animations: Animation[] = [
        backdropEl.animate([{ clipPath: heroClip }, { clipPath: fullClip }], opts),
      ];
      if (layer) {
        animations.push(layer.animate([{ transform: heroTransform }, { transform: fullTransform }], opts));
      }
      animRef.current = animations;
      return;
    }

    if (expanded && shrinking) {
      for (const anim of animRef.current) anim.cancel();
      const { heroClip, fullClip, layer, heroTransform, fullTransform } = computeGeometry();
      const opts: KeyframeAnimationOptions = {
        duration: 300,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        fill: "forwards",
      };
      const backdropAnim = backdropEl.animate([{ clipPath: fullClip }, { clipPath: heroClip }], opts);
      const animations: Animation[] = [backdropAnim];
      if (layer) {
        animations.push(layer.animate([{ transform: fullTransform }, { transform: heroTransform }], opts));
      }
      animRef.current = animations;
      let cancelled = false;
      backdropAnim.onfinish = () => {
        if (cancelled) return;
        finishShrink?.();
      };
      return () => {
        cancelled = true;
        for (const anim of animations) anim.cancel();
        if (animRef.current === animations) animRef.current = [];
      };
    }
  }, [expanded, shrinking, finishShrink]);

  return (
    <section
      ref={heroRef}
      className={cx(
        styles.hero,
        compact && styles.compact,
        (showsBackdrop || playing) && styles.hasBackdrop,
        expanded && styles.expanded,
        shrinking && styles.shrinking,
      )}
      style={artStyle(seed)}
      {...props}
    >
      <div ref={backdropRef} aria-hidden className={styles.backdrop}>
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
      {expanded && trailer?.renderTheater(trailerTitle)}
      <div className={cx("container", styles.content)}>
        {!compact && poster !== undefined && <PosterArt seed={seed} title={seed} src={poster} eager className={styles.detailCover} />}
        {compact ? mobile : children}
      </div>
    </section>
  );
}
