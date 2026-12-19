import { useEffect, useState, type ReactNode } from "react";
import { useLanguage } from "@/app/Language";
import { api, type ShowcaseTitle } from "@/api";
import { Logo } from "@/components/brand/Logo";
import { cx } from "@/lib/cx";
import styles from "./AuthLayout.module.scss";

interface AuthLayoutProps {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
}

/** How long each title stays behind the form. */
const SLIDE_MS = 9000;

let showcaseRequest: Promise<ShowcaseTitle[]> | null = null;

/** Fetched once per visit, so moving between sign-in steps keeps the same order. */
function loadShowcase(): Promise<ShowcaseTitle[]> {
  showcaseRequest ??= api
    .showcase()
    .then(shuffle)
    .catch(() => {
      showcaseRequest = null;
      return [];
    });
  return showcaseRequest;
}

function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * The library's titles in turn, each shown once its picture has loaded. Only
 * the current and the previous title are on the page, so the browser never
 * fetches every backdrop at once.
 */
function useShowcase() {
  const [titles, setTitles] = useState<ShowcaseTitle[]>([]);
  const [slides, setSlides] = useState<{ active: number; previous: number | null }>({ active: -1, previous: null });

  useEffect(() => {
    let live = true;
    void loadShowcase().then((loaded) => live && setTitles(loaded));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (titles.length === 0) return;
    let cancelled = false;
    let timer: number | undefined;
    const show = (index: number) => {
      const title = titles[index];
      if (!title) return;
      const picture = new Image();
      picture.onload = () => {
        if (cancelled) return;
        setSlides((now) => ({ active: index, previous: now.active >= 0 ? now.active : null }));
        if (titles.length > 1) timer = window.setTimeout(() => show((index + 1) % titles.length), SLIDE_MS);
      };
      picture.onerror = () => {
        if (!cancelled && titles.length > 1) timer = window.setTimeout(() => show((index + 1) % titles.length), 400);
      };
      picture.src = title.backdrop_url;
    };
    show(0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [titles]);

  return { titles, ...slides };
}

/** The sign-in steps' card, over the library's titles. */
export function AuthLayout({ title, subtitle, children, footer }: AuthLayoutProps) {
  const { titles, active, previous } = useShowcase();
  const current = titles[active];

  return (
    <main className={cx(styles.page, current && styles.withShowcase)}>
      {current ? (
        <div aria-hidden className={styles.backdrops}>
          {previous !== null && previous !== active && titles[previous] && (
            <div
              key={previous}
              className={styles.slide}
              style={{ backgroundImage: `url(${titles[previous].backdrop_url})` }}
            />
          )}
          <div key={active} className={styles.slide} style={{ backgroundImage: `url(${current.backdrop_url})` }} />
          <div className={styles.scrim} />
        </div>
      ) : (
        <div aria-hidden className={styles.halo} />
      )}

      {current && <Feature key={active} title={current} position={active} count={titles.length} />}

      <section className={styles.card} aria-labelledby="auth-title">
        <Logo />
        <div className={styles.heading}>
          <h1 id="auth-title" className={styles.title}>
            {title}
          </h1>
          <p className={styles.subtitle}>{subtitle}</p>
        </div>
        {children}
        {footer && <div className={styles.footer}>{footer}</div>}
      </section>
    </main>
  );
}

function Feature({ title, position, count }: { title: ShowcaseTitle; position: number; count: number }) {
  const vi = useLanguage().language === "vi";
  const [logoFailed, setLogoFailed] = useState(false);
  const meta = [
    title.year ? String(title.year) : null,
    title.genres.slice(0, 2).join(" · ") || null,
    title.runtime_mins ? runtime(title.runtime_mins) : null,
  ].filter(Boolean);

  return (
    <aside className={styles.feature} aria-label={vi ? "Từ thư viện" : "From the library"}>
      <span className={styles.eyebrow}>
        {vi ? (title.kind === "show" ? "Phim bộ" : "Phim lẻ") : title.kind === "show" ? "Series" : "Movie"}
      </span>
      {title.logo_url && !logoFailed ? (
        <img className={styles.featureLogo} src={title.logo_url} alt={title.name} onError={() => setLogoFailed(true)} />
      ) : (
        <h2 className={styles.featureName}>{title.name}</h2>
      )}
      <p className={styles.featureMeta}>
        {title.score ? <span className={styles.score}>★ {title.score.toFixed(1)}</span> : null}
        {meta.join("  •  ")}
      </p>
      {title.overview && <p className={styles.overview}>{title.overview}</p>}
      {count > 1 && (
        <div aria-hidden className={styles.dots}>
          {Array.from({ length: count }, (_, i) => (
            <span key={i} className={cx(styles.dot, i === position && styles.dotActive)} />
          ))}
        </div>
      )}
    </aside>
  );
}

function runtime(mins: number): string {
  const hours = Math.floor(mins / 60);
  return hours > 0 ? `${hours}h ${mins % 60}m` : `${mins}m`;
}
