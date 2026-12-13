import { SelectMenu } from "@/components/ui/SelectMenu";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp } from "lucide-react";
import { Navigate, useLocation, useParams } from "react-router";
import { api, type ExploreCatalogResponse } from "@/api";
import { useLanguage } from "@/app/Language";
import { paths } from "@/app/paths";
import { PosterSkeleton } from "@/components/media/PosterSkeleton";
import { cx } from "@/lib/cx";
import { ExploreCard } from "./AvailableCard";
import { exploreToMediaCard } from "./exploreCard";
import { services, providerLogo } from "./StreamingRail";
import shared from "./ExplorePage.module.scss";
import styles from "./StreamingPage.module.scss";

type Movies = ExploreCatalogResponse["items"];
type Charts = Record<string, Movies | null>;

// Keep the last visit's layout ready for React Router's scroll restoration.
let lastVisit: { key: string; charts: Charts } | undefined;

export function StreamingPage() {
  const { provider } = useParams();
  const index = services.findIndex(([id]) => id === provider);
  if (provider && index < 0) return <Navigate replace to={paths.streaming()} />;
  return <StreamingList target={index} />;
}

function StreamingList({ target }: { target: number }) {
  const { key } = useLocation();
  const vi = useLanguage().language === "vi";
  const [charts, setCharts] = useState<Charts>(() => lastVisit?.key === key ? lastVisit.charts : {});
  const [jump, setJump] = useState(lastVisit?.key === key ? -1 : target);
  const [moving, setMoving] = useState(-1);
  const [current, setCurrent] = useState(0);
  const selected = services[jump >= 0 ? jump : moving >= 0 ? moving : current]?.[0];
  const mobile = useRef<HTMLDivElement>(null);
  const offset = useRef(0);
  const available = services.filter(([id]) => charts[id]?.length !== 0);
  const label = vi ? "Nền tảng" : "Providers";
  function select(id: string) {
    const index = services.findIndex(([key]) => key === id);
    setMoving(-1);
    setThrough((prev) => Math.max(prev, index));
    setJump(index);
  }
  const [through, setThrough] = useState(Math.max(0, target));
  const [showTop, setShowTop] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const menu = mobile.current;
    if (!menu) return;
    const measure = () => {
      const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--nav-bottom")) || 64;
      offset.current = header + menu.offsetHeight + 12;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(menu);
    const header = document.querySelector("header");
    if (header) observer.observe(header);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    lastVisit = { key, charts };
    const destination = services[jump];
    if (!destination || !services.slice(0, jump + 1).every(([id]) => id in charts)) return;
    setJump(-1);
    const section = document.getElementById(destination[0]);
    if (!section) return;
    const top = Math.max(0, window.scrollY + section.getBoundingClientRect().top - offset.current);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduced) setMoving(jump);
    window.scrollTo({ top, behavior: reduced ? "instant" : "smooth" });
  }, [charts, key, jump]);

  // Keep the selected logo highlighted while passing intermediate providers.
  useEffect(() => {
    if (moving < 0) return;
    let timer: number;
    const settle = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setMoving(-1), 160);
    };
    settle();
    window.addEventListener("scroll", settle, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("scroll", settle);
    };
  }, [moving]);

  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const index = Number(entry.target.getAttribute("data-index"));
        setThrough((prev) => Math.max(prev, index));
        observer.unobserve(entry.target);
      }
    }, { rootMargin: "700px 0px" });
    root.current?.querySelectorAll("[data-index]").forEach((el) => observer.observe(el));
    const onScroll = () => {
      setShowTop(window.scrollY > window.innerHeight);
      let visible = 0;
      root.current?.querySelectorAll<HTMLElement>("[data-index]").forEach((section) => {
        if (section.getBoundingClientRect().top <= offset.current + 12) visible = Number(section.dataset.index);
      });
      setCurrent(visible);
    };
    onScroll();
    const cancelJump = () => {
      setJump(-1);
      setMoving(-1);
    };
    window.addEventListener("wheel", cancelJump, { passive: true });
    window.addEventListener("touchmove", cancelJump, { passive: true });
    window.addEventListener("resize", onScroll);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("wheel", cancelJump);
      window.removeEventListener("touchmove", cancelJump);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  return (
    <div ref={root} className={cx("container", styles.page)}>
      <h1 className="visually-hidden">{vi ? "Phim trên các nền tảng" : "Streaming services"}</h1>
      <nav className={styles.sidebar} aria-label={label}>
        {available.map(([id, name]) => (
          <button key={id} type="button" onClick={() => select(id)}
            aria-current={selected === id ? "location" : undefined}>
            <img src={providerLogo(id)} alt={name} />
          </button>
        ))}
      </nav>
      <div ref={mobile} className={styles.mobile}>
        <SelectMenu label={label} align="left" searchable={false}
          value={selected ?? ""}
          options={available.map(([value, label]) => ({ value, label }))}
          onChange={select} />
      </div>
      <div className={styles.content}>
      {services.map(([id, name], index) => (
        <ProviderSection key={id} id={id} name={name} index={index}
          active={index <= through} movies={charts[id]} save={setCharts} />
      ))}
      </div>
      {showTop && (
        <button type="button" className={styles.top} aria-label={vi ? "Về đầu trang" : "Back to top"}
          onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" })}>
          <ArrowUp aria-hidden />
        </button>
      )}
    </div>
  );
}

function ProviderSection({ id, name, index, active, movies, save }: {
  id: string;
  name: string;
  index: number;
  active: boolean;
  movies?: Movies | null;
  save: React.Dispatch<React.SetStateAction<Charts>>;
}) {
  const vi = useLanguage().language === "vi";
  useEffect(() => {
    if (!active || movies !== undefined) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const items: Movies = [];
      for (let page = 1; ; page++) {
        const result = await api.exploreCatalog({ provider: id, kind: "movie", sort: "streaming", page, limit: 72 }, signal);
        if (signal.aborted) return;
        items.push(...result.items);
        if (page >= result.total_pages || !result.items.length) break;
      }
      save((prev) => ({ ...prev, [id]: items }));
    }
    load().catch(() => {
      if (!signal.aborted) save((prev) => ({ ...prev, [id]: null }));
    });
    return () => controller.abort();
  }, [active, id, movies, save]);

  if (movies?.length === 0) return null;
  return (
    <section id={id} data-index={index} aria-label={name} className={styles.provider}>
      <div className={cx(shared.sectionHead, styles.heading)}>
        <h2><img className={styles.logo} src={providerLogo(id)} alt={name} /></h2>
        {movies && <span className={shared.tasteLine}>{movies.length} {vi ? "phim" : "movies"}</span>}
      </div>
      {movies === null ? (
        <div role="alert">
          {vi ? "Không tải được phim. " : "Couldn’t load movies. "}
          <button type="button" className={shared.seeAllBtn} onClick={() => save((prev) => {
            const next = { ...prev };
            delete next[id];
            return next;
          })}>{vi ? "Thử lại" : "Retry"}</button>
        </div>
      ) : (
        <ul className={shared.grid} aria-busy={!movies}>
          {movies ? movies.map((item) => (
            <li key={item.slug}><ExploreCard data={exploreToMediaCard(item)} size="lg" /></li>
          )) : Array.from({ length: 8 }, (_, i) => (
            <li key={i} aria-hidden><PosterSkeleton /></li>
          ))}
        </ul>
      )}
    </section>
  );
}
