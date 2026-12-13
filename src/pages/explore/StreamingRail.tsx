import { useEffect, useRef, useState } from "react";
import { ArrowRight, Tv } from "lucide-react";
import { Link } from "react-router";
import { api, type ExploreCatalogResponse } from "@/api";
import { Local, useLanguage } from "@/app/Language";
import { paths } from "@/app/paths";
import { ExploreCard as MediaCard } from "./AvailableCard";
import { MediaRail } from "@/components/media/MediaRail";
import { exploreToMediaCard } from "./exploreCard";
import { ExploreRailSkeleton } from "./ExploreSkeletons";
import styles from "./ExplorePage.module.scss";

export const services = [
  ["netflix", "Netflix"],
  ["amazon-prime-video", "Prime Video"],
  ["apple-tv-plus", "Apple TV+"],
  ["disney-plus", "Disney+"],
  ["hulu", "Hulu"],
  ["hbo-max", "HBO Max"],
  ["paramount-plus-premium", "Paramount+"],
  ["peacock", "Peacock"],
] as const;

export function streamingService(id: string | null) {
  return services.find(([key]) => key === id);
}

export function providerLogo(id: string) {
  return `/streaming/${id}.svg?v=2`;
}

function showsNewArrivals(id?: string) {
  return id === "netflix" || id === "amazon-prime-video";
}

function ProviderLogos({ id, onSelect }: {
  id: string;
  onSelect: (option: typeof services[number]) => void;
}) {
  const vi = useLanguage().language === "vi";
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = strip.current;
    const active = row?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (!row || !active) return;
    const item = active.getBoundingClientRect();
    const bounds = row.getBoundingClientRect();
    if (item.left < bounds.left || item.right > bounds.right) {
      row.scrollLeft += item.left - bounds.left - (bounds.width - item.width) / 2;
    }
  }, [id]);
  return (
      <div ref={strip} className={styles.services} role="group" aria-label={vi ? "Nền tảng" : "Streaming services"}>
        {services.map((option) => (
          <button type="button" key={option[0]} aria-pressed={option[0] === id} onClick={() => onSelect(option)}>
            <img src={providerLogo(option[0])} alt={option[1]} />
          </button>
        ))}
      </div>
  );
}

const selection = "aureole.streamingService";
export function StreamingRail() {
  const vi = useLanguage().language === "vi";
  const [service, select] = useState(() => {
    try { return streamingService(localStorage.getItem(selection)) ?? services[0]; }
    catch { return services[0]; }
  });
  const [id, name] = service;
  const arrivals = showsNewArrivals(id);
  const heading = arrivals
    ? vi ? `Phim mới trên ${name}` : `New on ${name}`
    : vi ? `Đang thịnh hành trên ${name}` : `Trending now on ${name}`;
  const [charts, setCharts] = useState<Record<string, ExploreCatalogResponse | null>>({});
  const chart = charts[id];
  useEffect(() => {
    if (chart !== undefined) return;
    const controller = new AbortController();
    const save = (result: ExploreCatalogResponse | null) => {
      if (!controller.signal.aborted) setCharts((prev) => ({ ...prev, [id]: result }));
    };
    api.exploreCatalog({ provider: id, kind: "movie", sort: "streaming", page: 1, limit: 20 }, controller.signal)
      .then(save, () => save(null));
    return () => controller.abort();
  }, [id, chart]);

  return (
    <section className={styles.streaming} aria-labelledby="streaming-title">
      <div className={styles.discoveryHeading}>
        <h2 id="streaming-title" className={styles.sectionTitle}>
          <Tv aria-hidden /> {vi ? "Phim trên các nền tảng" : "Streaming services"}
        </h2>
        <Link className={styles.seeAllBtn} to={paths.streaming()}>
          {vi ? "Xem tất cả phim" : "See all movies"} <ArrowRight aria-hidden />
        </Link>
      </div>
      <ProviderLogos id={id} onSelect={(option) => {
        select(option);
        try { localStorage.setItem(selection, option[0]); } catch { /* Private browsing */ }
      }} />
      {chart === undefined ? <ExploreRailSkeleton count={6} /> : chart?.items.length ? (
        <MediaRail key={id} shape="poster-lg" title={heading}
          total={chart.items.length}
          actions={<Link className={styles.seeAllBtn} to={paths.streaming(id)}>
            <Local text="See all" /> <ArrowRight aria-hidden />
          </Link>}>
          {chart.items.map((item) => <MediaCard key={item.slug} data={exploreToMediaCard(item)} size="lg" />)}
        </MediaRail>
      ) : (
        <div role="status">
          {vi ? `Chưa có dữ liệu cho ${name}. ` : `No chart available for ${name} yet. `}
          <button type="button" className={styles.seeAllBtn} onClick={() => {
            setCharts((prev) => { const next = { ...prev }; delete next[id]; return next; });
          }}>{vi ? "Thử lại" : "Retry"}</button>
        </div>
      )}
    </section>
  );
}
