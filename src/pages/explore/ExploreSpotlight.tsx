import { exploreKindLabel } from "./exploreCard";
import { Rating } from "@/components/media/TitleMetadata";
import { Metadata } from "@/app/Metadata";
import { displayTitle, label, useLanguage, Local } from "@/app/Language";
import type { Featured } from "../home/featured";
import { Hero } from "../home/sections/Hero";
import { useHeroTrailer } from "@/components/media/useHeroTrailer";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Info, Play } from "lucide-react";
import type { ExploreTitle } from "@/api";
import { paths } from "@/app/paths";
import { ButtonLink } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Badge } from "@/components/ui/Badge";
import { HeroFrame } from "@/components/media/HeroFrame";
import { MobileSpotlight } from "@/components/media/MobileSpotlight";
import { cx } from "@/lib/cx";
import { GlobalSearch } from "@/pages/search/GlobalSearch";
import { useSearchLibrary } from "@/pages/search/SearchLibrary";
import styles from "@/components/media/Hero.module.scss";

export function ExploreSpotlight({
  items,
  featured,
  libraryLoading,
  compact,
  loading,
}: {
  featured: Featured | null;
  libraryLoading: boolean;
  items: readonly ExploreTitle[];
  compact: boolean;
  loading: boolean;
}) {
  const { language } = useLanguage();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const { lookup } = useSearchLibrary();
  const picks = featured ? items.filter((t) => lookup(t)?.card.playTo !== paths.watch(featured.item.id)) : items;
  const offset = featured ? 1 : 0;
  const count = picks.length + offset;
  const current = index % Math.max(count, 1);
  const item = picks[current - offset];
  const entry = item && lookup(item);
  const title = entry?.title;
  const source =
    title && (title.trailer_key || title.tmdb_id) ? title.id : item && Number(item.tmdb_id) > 0 ? item.slug : undefined;
  const trailer = useHeroTrailer(compact || libraryLoading ? undefined : source, title?.trailer_key);
  useEffect(() => {
    if (
      !item ||
      libraryLoading ||
      compact ||
      trailer.playing ||
      count < 2 ||
      paused ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % count), 8500);
    return () => clearInterval(timer);
  }, [compact, count, paused, trailer.playing, index, item, libraryLoading]);
  if (compact)
    return (
      <div className={cx("container", styles.collectionSearch)}>
        <GlobalSearch />
      </div>
    );
  const controls = count > 1 && (
    <div className={styles.spotlightControls}>
      <IconButton
        size="lg"
        label="Previous spotlight"
        icon={ChevronLeft}
        onClick={() => setIndex((i) => (i + count - 1) % count)}
      />
      <IconButton
        size="lg"
        label="Next spotlight"
        icon={ChevronRight}
        onClick={() => setIndex((i) => (i + 1) % count)}
      />
    </div>
  );
  if (libraryLoading || !item)
    return <Hero featured={featured} loading={libraryLoading || loading} controls={controls} />;
  const match = entry?.card;
  const local = match && !match.downloading ? match : null;
  const detailsTo = local?.to ?? paths.exploreRadio(item.slug);
  const name = displayTitle(item, language);
  return (
    <HeroFrame
      seed={item?.name ?? "Explore"}
      title={name}
      poster={item ? (item.poster ?? null) : undefined}
      backdrop={item?.backdrop}
      trailer={trailer}
      mobile={
        <MobileSpotlight
          title={name}
          kind={exploreKindLabel(item)}
          year={item.year}
          score={item.rating}
          playTo={local?.playTo}
          resume={local?.actionLabel.startsWith("Resume")}
          detailsTo={detailsTo}
          controls={controls}
        />
      }
      aria-label="Explore spotlight"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setPaused(false);
      }}
    >
      <p className={styles.eyebrow}>
        <Local text="Explore · Spotlight" />
      </p>
      <h1 className={styles.title}>{name}</h1>
      <span className={styles.underline} aria-hidden />
      {item && (
        <>
          <ul className={styles.meta}>
            <li>
              <Local text={exploreKindLabel(item)} />
            </li>
            {item.year > 0 && <li>{item.year}</li>}
            <li><Rating score={item.rating} /></li>
            <li>
              {item.genres
                .slice(0, 3)
                .map((g) => label(g.name, language))
                .join(" · ")}
            </li>
            {match && (
              <li>
                <Badge tone="success">{match.downloading?.detail ?? "In your library"}</Badge>
              </li>
            )}
          </ul>
          {item.overview && (
            <p className={cx(styles.summary, styles.overview)}>
              <Metadata text={item.overview} />
            </p>
          )}
          <div className={styles.actions}>
            {local?.playTo && (
              <ButtonLink size="lg" icon={Play} to={local.playTo}>
                {local.actionLabel.startsWith("Resume") ? "Resume" : "Play"}
              </ButtonLink>
            )}
            <ButtonLink
              size="lg"
              variant={local ? "secondary" : "primary"}
              icon={Info}
              to={detailsTo}
            >
              Details
            </ButtonLink>
            {trailer.button}
            {controls}
          </div>
        </>
      )}
      <GlobalSearch />
    </HeroFrame>
  );
}
