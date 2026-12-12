import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Compass,
  Dices,
  Film,
  Flame,
  Ghost,
  Heart,
  RotateCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Trophy,
  X,
  type LucideIcon,
} from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router";
import {
  api,
  type ExploreBecauseResponse,
  type ExploreCatalogParams,
  type ExploreDiscoveryResponse,
  type ExploreFacetsResponse,
  type ExploreForYouResponse,
  type ExploreKind,
  type ExploreSort,
  type ExploreTastePrefs,
  type ExploreTitle,
} from "@/api";
import { paths } from "@/app/paths";
import { Notice } from "@/components/feedback/Notice";
import { MediaCard } from "@/components/media/MediaCard";
import { MediaRail } from "@/components/media/MediaRail";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ChoiceGroup, type Choice } from "@/components/ui/ChoiceGroup";
import { SelectMenu, type SelectOption } from "@/components/ui/SelectMenu";
import { cx } from "@/lib/cx";
import {
  clearExploreRecommendationsCache,
  clearExploreSessionCache,
  getCachedBecause,
  getCachedCatalog,
  getCachedDiscovery,
  getCachedFacets,
  getCachedForYou,
  getCachedPrefs,
  setCachedBecause,
  setCachedCatalog,
  setCachedDiscovery,
  setCachedFacets,
  setCachedForYou,
  setCachedPrefs,
  updateCachedCatalogScroll,
} from "./exploreCache";
import { exploreToMediaCard, radioToMediaCard } from "./exploreCard";
import {
  ExploreCardSkeleton,
  ExploreGridSkeleton,
  ExploreRailSkeleton,
} from "./ExploreSkeletons";
import { ExploreSpotlight, ExploreSpotlightSkeleton } from "./ExploreSpotlight";
import { DEFAULT_TASTE_PREFS, isTasteCustomized, TuneTasteModal } from "./TuneTasteModal";
import { WhatsNewRails } from "./WhatsNewRails";
import styles from "./ExplorePage.module.scss";

const PAGE_SIZE = 36;

type ExploreTab = "recommended" | "browse";

const KIND_CHOICES: readonly Choice<ExploreKind>[] = [
  { value: "all", label: "All" },
  { value: "movie", label: "Movies" },
  { value: "show", label: "TV Shows" },
  { value: "anime", label: "Anime" },
];

const SORT_OPTIONS: readonly SelectOption<ExploreSort>[] = [
  { value: "recommended", label: "Recommended for you" },
  { value: "rating", label: "Top rated (TMDB)" },
  { value: "newest", label: "Year: newest first" },
  { value: "popular", label: "Most popular" },
];

const ERA_OPTIONS: readonly SelectOption<string>[] = [
  { value: "any", label: "Any year" },
  { value: "2026-2026", label: "2026" },
  { value: "2025-2025", label: "2025" },
  { value: "2024-2024", label: "2024" },
  { value: "2020-2026", label: "2020s (2020–2026)" },
  { value: "2010-2019", label: "2010s (2010–2019)" },
  { value: "2000-2009", label: "2000s (2000–2009)" },
  { value: "1900-1999", label: "Classics (< 2000)" },
];

const RATING_OPTIONS: readonly SelectOption<string>[] = [
  { value: "0", label: "Any rating" },
  { value: "6", label: "6.0+ ★" },
  { value: "7", label: "7.0+ ★" },
  { value: "7.5", label: "7.5+ ★" },
  { value: "8", label: "8.0+ ★" },
];

const LANG_OPTIONS: readonly SelectOption<string>[] = [
  { value: "", label: "Any audio/sub" },
  { value: "Vietsub", label: "Vietsub" },
  { value: "Thuyết Minh", label: "Thuyết Minh" },
  { value: "Lồng Tiếng", label: "Lồng Tiếng" },
];

interface QuickPreset {
  id: string;
  label: string;
  apply: () => Record<string, string>;
}

const PRESETS: readonly QuickPreset[] = [
  { id: "top", label: "Top Rated 7.5+", apply: () => ({ min_rating: "7.5", sort: "rating" }) },
  { id: "cinema", label: "Theatrical", apply: () => ({ theatrical: "1", sort: "rating" }) },
  { id: "kr", label: "Korean", apply: () => ({ countries: "han-quoc", sort: "rating" }) },
  { id: "us", label: "Hollywood", apply: () => ({ countries: "au-my", sort: "rating" }) },
  { id: "crime", label: "Crime & Thriller", apply: () => ({ genres: "hinh-su,tam-ly", sort: "rating" }) },
  {
    id: "scifi",
    label: "Sci-Fi & Mystery",
    apply: () => ({ genres: "vien-tuong,bi-an", genre_mode: "any", sort: "rating" }),
  },
  { id: "anime", label: "Top Anime", apply: () => ({ kind: "anime", min_rating: "7", sort: "rating" }) },
  { id: "vn", label: "Vietnam", apply: () => ({ countries: "viet-nam", sort: "newest" }) },
];

interface MoodCollection {
  id: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  icon: LucideIcon;
  tone: "crimson" | "cobalt" | "violet" | "amber" | "emerald" | "rose";
  query: ExploreCatalogParams;
}

const MOOD_COLLECTIONS: readonly MoodCollection[] = [
  {
    id: "crime-noir",
    eyebrow: "Dark & Tense",
    title: "Gritty Crime & Noir",
    subtitle: "High-stakes thrillers, cartels & investigations",
    icon: Flame,
    tone: "crimson",
    query: { genres: ["hinh-su", "tam-ly"], genre_mode: "all", min_rating: 6.5, sort: "recommended" },
  },
  {
    id: "mind-bend",
    eyebrow: "Plot Twists",
    title: "Mind-Bending Sci-Fi",
    subtitle: "Time loops, dystopias & twist mysteries",
    icon: Sparkles,
    tone: "cobalt",
    query: { genres: ["vien-tuong", "bi-an"], genre_mode: "any", min_rating: 6.5, sort: "recommended" },
  },
  {
    id: "korean-gold",
    eyebrow: "Prestige K-Cinema",
    title: "Korean Masterpieces",
    subtitle: "Acclaimed Korean films & standout series",
    icon: Trophy,
    tone: "violet",
    query: { countries: ["han-quoc"], min_rating: 7.0, sort: "recommended" },
  },
  {
    id: "cozy-laugh",
    eyebrow: "Light & Warm",
    title: "Feel-Good Comedy & Romance",
    subtitle: "Witty, heartwarming & easy evening watches",
    icon: Heart,
    tone: "amber",
    query: { genres: ["hai-huoc", "tinh-cam"], genre_mode: "all", min_rating: 6.5, sort: "recommended" },
  },
  {
    id: "epic-anime",
    eyebrow: "Animated Epics",
    title: "Epic Anime Worlds",
    subtitle: "Top-rated fantasy, action & sci-fi series",
    icon: Swords,
    tone: "emerald",
    query: { kind: "anime", min_rating: 7.0, sort: "recommended" },
  },
  {
    id: "dark-horror",
    eyebrow: "After Midnight",
    title: "Late-Night Horror & Mystery",
    subtitle: "Supernatural dread & slow-burn suspense",
    icon: Ghost,
    tone: "rose",
    query: { genres: ["kinh-di", "bi-an"], genre_mode: "any", min_rating: 6.0, sort: "recommended" },
  },
];

interface CollectionDef {
  id: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  tone?: MoodCollection["tone"];
  query: ExploreCatalogParams;
}

const SHELF_COLLECTIONS: Record<string, CollectionDef> = {
  "for-you": {
    id: "for-you",
    eyebrow: "Curated for you",
    title: "Recommended for you",
    subtitle: "Personalized movies, shows, and anime ranked best match first",
    tone: "violet",
    query: { sort: "recommended", apply_prefs: true },
  },
  trending: {
    id: "trending",
    eyebrow: "What's hot right now",
    title: "Trending & new hits",
    subtitle: "Standout 2025–2026 releases ranked by your taste",
    tone: "crimson",
    query: { year_from: 2025, year_to: 2026, min_rating: 6.0, sort: "recommended", apply_prefs: true },
  },
  "hidden-gems": {
    id: "hidden-gems",
    eyebrow: "Under the radar",
    title: "Hidden gems",
    subtitle: "High-rated discoveries (★ 7.4+) ranked by your taste",
    tone: "emerald",
    query: { min_rating: 7.4, sort: "recommended", apply_prefs: true },
  },
  acclaimed: {
    id: "acclaimed",
    eyebrow: "Critics & audience favorites",
    title: "All-time acclaimed",
    subtitle: "Top-rated titles scored 8.0+ on TMDB, ranked by your taste",
    tone: "amber",
    query: { min_rating: 8.0, sort: "recommended", apply_prefs: true },
  },
};

function resolveCollection(id: string | null): CollectionDef | null {
  if (!id) return null;
  if (SHELF_COLLECTIONS[id]) return SHELF_COLLECTIONS[id];
  if (id.startsWith("mood:")) {
    const moodId = id.slice(5);
    const mood = MOOD_COLLECTIONS.find((m) => m.id === moodId);
    if (mood) {
      return {
        id,
        eyebrow: mood.eyebrow,
        title: mood.title,
        subtitle: mood.subtitle,
        tone: mood.tone,
        query: mood.query,
      };
    }
  }
  return null;
}

function parseEra(era: string): { from: number; to: number } {
  if (!era || era === "any") return { from: 0, to: 0 };
  const [a, b] = era.split("-").map(Number);
  return {
    from: a !== undefined && Number.isFinite(a) ? a : 0,
    to: b !== undefined && Number.isFinite(b) ? b : 0,
  };
}

function formatCount(n: number): string {
  return n.toLocaleString("en-US");
}

/** Explore: 2-tab discovery experience — Netflix-style Recommended rails (+ clean filter-free Collections) & full Browse All catalog. */
export function ExplorePage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const sentinelRef = useRef<HTMLDivElement>(null);

  const tabParam = searchParams.get("tab");
  const collectionParam = searchParams.get("collection");
  const activeCollection = useMemo(() => resolveCollection(collectionParam), [collectionParam]);

  const kind = (searchParams.get("kind") as ExploreKind) || "all";
  const query = searchParams.get("q") || "";
  const genresParam = searchParams.get("genres") || "";
  const genres = useMemo(() => genresParam.split(",").filter(Boolean), [genresParam]);
  const genreMode: "all" | "any" = searchParams.get("genre_mode") === "any" ? "any" : "all";
  const country = searchParams.get("countries") || "";
  const era = searchParams.get("era") || "any";
  const minRating = searchParams.get("min_rating") || "0";
  const lang = searchParams.get("lang") || "";
  const theatrical = searchParams.get("theatrical") === "1";
  // "Recently added" is gone from the menu; old ?sort=updated links get the year sort instead.
  const sortParam = (searchParams.get("sort") as ExploreSort) || "recommended";
  const sort: ExploreSort = sortParam === "updated" ? "newest" : sortParam;

  const hasActiveFilters = Boolean(
    query ||
      kind !== "all" ||
      genres.length > 0 ||
      country ||
      era !== "any" ||
      minRating !== "0" ||
      lang ||
      theatrical,
  );
  const activeTab: ExploreTab = activeCollection
    ? "recommended"
    : tabParam === "browse" || hasActiveFilters || sort !== "recommended"
      ? "browse"
      : "recommended";
  const needsCatalogGrid = activeTab === "browse" || Boolean(activeCollection);

  const [searchInput, setSearchInput] = useState(query);
  const [showAllGenres, setShowAllGenres] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [surpriseLoading, setSurpriseLoading] = useState(false);

  const baseFilterKey = activeCollection
    ? `collection:${activeCollection.id}`
    : `${query}|${kind}|${genresParam}|${genreMode}|${country}|${era}|${minRating}|${lang}|${theatrical}|${sort}`;
  const initialCatalog = needsCatalogGrid ? getCachedCatalog(baseFilterKey) : null;

  const [facets, setFacets] = useState<ExploreFacetsResponse | null>(() => getCachedFacets());
  const [discovery, setDiscovery] = useState<ExploreDiscoveryResponse | null>(() => getCachedDiscovery());
  const [discoveryLoading, setDiscoveryLoading] = useState(() => !getCachedDiscovery());
  const [forYou, setForYou] = useState<ExploreForYouResponse | null>(() => getCachedForYou());
  const [forYouLoading, setForYouLoading] = useState(() => !getCachedForYou());
  const [because, setBecause] = useState<ExploreBecauseResponse | null>(() => getCachedBecause());
  const [becauseLoading, setBecauseLoading] = useState(false);
  const [becauseVisible, setBecauseVisible] = useState(() => Boolean(getCachedBecause()));
  const becauseSlotRef = useRef<HTMLDivElement>(null);
  const [tastePrefs, setTastePrefs] = useState<ExploreTastePrefs>(
    () => getCachedPrefs() ?? DEFAULT_TASTE_PREFS,
  );
  const [tasteModalOpen, setTasteModalOpen] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsError, setPrefsError] = useState<string | null>(null);
  const [prefsTick, setPrefsTick] = useState(0);

  // Infinite scroll state (shared cleanly by Browse All and filter-free Collection view)
  const [items, setItems] = useState<ExploreTitle[]>(() => initialCatalog?.items ?? []);
  const [totalItems, setTotalItems] = useState(() => initialCatalog?.totalItems ?? 0);
  const [page, setPage] = useState(() => initialCatalog?.page ?? 1);
  const [hasMore, setHasMore] = useState(() => initialCatalog?.hasMore ?? false);
  const [loadingInitial, setLoadingInitial] = useState(() => needsCatalogGrid && !initialCatalog);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const loadedPageRef = useRef<number>(initialCatalog?.page ?? 0);
  const filterKey = `${baseFilterKey}|${reloadTick}|${prefsTick}`;
  const scrollCacheKey = needsCatalogGrid ? baseFilterKey : "__recommended__";
  const restoredScrollRef = useRef(false);

  // Restore scroll position once when returning from a detail page to Explore.
  useEffect(() => {
    if (restoredScrollRef.current) return;
    restoredScrollRef.current = true;
    const cached = getCachedCatalog(scrollCacheKey);
    if (cached && cached.scrollY > 0) {
      requestAnimationFrame(() => {
        window.scrollTo({ top: cached.scrollY, behavior: "instant" });
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Continuously save scroll position for the active view so Back lands in the exact spot.
  useEffect(() => {
    const saveScroll = () => updateCachedCatalogScroll(scrollCacheKey, window.scrollY);
    window.addEventListener("scroll", saveScroll, { passive: true });
    return () => {
      saveScroll();
      window.removeEventListener("scroll", saveScroll);
    };
  }, [scrollCacheKey]);

  useEffect(() => {
    setSearchInput(query);
  }, [query]);

  const buildCatalogParams = useCallback(
    (targetPage: number): ExploreCatalogParams => {
      if (activeCollection) {
        return {
          ...activeCollection.query,
          page: targetPage,
          limit: PAGE_SIZE,
        };
      }
      const { from, to } = parseEra(era);
      return {
        q: query,
        kind,
        genres,
        genre_mode: genreMode,
        countries: country ? [country] : [],
        year_from: from,
        year_to: to,
        min_rating: Number(minRating) || 0,
        lang,
        theatrical,
        sort,
        page: targetPage,
        limit: PAGE_SIZE,
      };
    },
    [activeCollection, query, kind, genres, genreMode, country, era, minRating, lang, theatrical, sort],
  );

  const updateParams = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams);
      next.delete("page");
      next.delete("collection");
      next.set("tab", "browse");
      for (const [k, v] of Object.entries(patch)) {
        if (!v || v === "all" || v === "any" || v === "0") {
          if (k === "genre_mode" && v === "any") {
            next.set(k, v);
          } else {
            next.delete(k);
          }
        } else {
          next.set(k, v);
        }
      }
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const openBrowseWith = useCallback(
    (params: Record<string, string>) => {
      const next = new URLSearchParams({ tab: "browse", ...params });
      setSearchParams(next, { replace: true });
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [setSearchParams],
  );

  const openCollection = useCallback(
    (collectionId: string) => {
      setSearchParams(new URLSearchParams({ collection: collectionId }));
      window.scrollTo({ top: 0, behavior: "instant" });
    },
    [setSearchParams],
  );

  const closeCollection = useCallback(() => {
    setSearchParams(new URLSearchParams(), { replace: true });
    const cached = getCachedCatalog("__recommended__");
    requestAnimationFrame(() => {
      window.scrollTo({ top: cached?.scrollY ?? 0, behavior: "instant" });
    });
  }, [setSearchParams]);

  const switchTab = useCallback(
    (nextTab: ExploreTab) => {
      if (nextTab === activeTab && !activeCollection) return;
      if (nextTab === "recommended") {
        setSearchInput("");
        setSearchParams(new URLSearchParams(), { replace: true });
      } else {
        setSearchParams(new URLSearchParams({ tab: "browse" }), { replace: true });
      }
      window.scrollTo({ top: 0, behavior: "instant" });
    },
    [activeTab, activeCollection, setSearchParams],
  );

  // Debounce search input -> URL `q` (stays in Browse All).
  useEffect(() => {
    if (activeTab !== "browse") return;
    const trimmed = searchInput.trim();
    if (trimmed === query) return;
    const timer = window.setTimeout(() => {
      updateParams({ q: trimmed || null });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [activeTab, searchInput, query, updateParams]);

  // Load facets once per session (and poll gently only while background indexing is active).
  useEffect(() => {
    const cached = reloadTick === 0 ? getCachedFacets() : null;
    if (cached && !cached.sync.syncing && cached.sync.indexed >= 200) {
      setFacets(cached);
      return;
    }
    let cancelled = false;
    let timer: number | undefined;
    const load = () => {
      api
        .exploreFacets()
        .then((data) => {
          if (cancelled) return;
          setCachedFacets(data);
          setFacets(data);
          if (data.sync.syncing || data.sync.indexed < 200) {
            timer = window.setTimeout(load, 4500);
          }
        })
        .catch(() => undefined);
    };
    load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [reloadTick]);

  // Load per-user Tune Taste preferences once per session.
  useEffect(() => {
    const cached = getCachedPrefs();
    if (cached) {
      setTastePrefs(cached);
      return;
    }
    const controller = new AbortController();
    api
      .explorePrefs(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setCachedPrefs(data);
        setTastePrefs(data);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  // 1. Fast local-SQLite Spotlight + Trending + Hidden Gems + Acclaimed (paints immediately, zero upstream calls).
  useEffect(() => {
    const cached = getCachedDiscovery();
    if (cached) {
      setDiscovery(cached);
      setDiscoveryLoading(false);
      return;
    }
    const controller = new AbortController();
    setDiscoveryLoading(true);
    api
      .exploreShelfDiscovery(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setCachedDiscovery(data);
        setDiscovery(data);
        setDiscoveryLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setDiscoveryLoading(false);
      });
    return () => controller.abort();
  }, [reloadTick, prefsTick]);

  // 2. Independent personalized "Recommended for you" rail (streams in without blocking Spotlight or Trending).
  useEffect(() => {
    const cached = getCachedForYou();
    if (cached) {
      setForYou(cached);
      setForYouLoading(false);
      return;
    }
    const controller = new AbortController();
    setForYouLoading(true);
    api
      .exploreShelfForYou(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setCachedForYou(data);
        setForYou(data);
        setForYouLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setForYouLoading(false);
      });
    return () => controller.abort();
  }, [reloadTick, prefsTick]);

  // 3. Lazy-load "Because you watched" only when the user scrolls near it (never blocks top-of-page paint).
  useEffect(() => {
    if (activeTab !== "recommended" || activeCollection || becauseVisible) return;
    const node = becauseSlotRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setBecauseVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "360px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [activeTab, activeCollection, becauseVisible]);

  useEffect(() => {
    if (!becauseVisible) return;
    const cached = getCachedBecause();
    if (cached) {
      setBecause(cached);
      setBecauseLoading(false);
      return;
    }
    const controller = new AbortController();
    setBecauseLoading(true);
    api
      .exploreShelfBecause(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setCachedBecause(data);
        setBecause(data);
        setBecauseLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setBecauseLoading(false);
      });
    return () => controller.abort();
  }, [becauseVisible, reloadTick, prefsTick]);

  // Fetch page 1 for Browse All or an opened Collection (instant hit if already cached).
  useEffect(() => {
    if (!needsCatalogGrid) return;
    const cached = getCachedCatalog(baseFilterKey);
    if (cached) {
      setItems(cached.items);
      setTotalItems(cached.totalItems);
      setPage(cached.page);
      setHasMore(cached.hasMore);
      loadedPageRef.current = cached.page;
      setLoadingInitial(false);
      setLoadingMore(false);
      setError(null);
      return;
    }

    const controller = new AbortController();
    setLoadingInitial(true);
    setLoadingMore(false);
    setError(null);
    setPage(1);
    loadedPageRef.current = 0;

    api
      .exploreCatalog(buildCatalogParams(1), controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        const more = data.page < data.total_pages;
        setItems(data.items);
        setTotalItems(data.total_items);
        setHasMore(more);
        loadedPageRef.current = 1;
        setLoadingInitial(false);
        setCachedCatalog(baseFilterKey, {
          items: data.items,
          totalItems: data.total_items,
          page: 1,
          hasMore: more,
          scrollY: 0,
        });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Could not load Explore catalog.");
        setLoadingInitial(false);
      });

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsCatalogGrid, filterKey]);

  // Fetch subsequent pages on infinite scroll (for Browse All or Collection view).
  useEffect(() => {
    if (!needsCatalogGrid || page <= 1 || page <= loadedPageRef.current) return;
    const controller = new AbortController();
    setLoadingMore(true);

    api
      .exploreCatalog(buildCatalogParams(page), controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        const more = data.page < data.total_pages;
        loadedPageRef.current = page;
        setItems((prev) => {
          const seen = new Set(prev.map((x) => x.slug));
          const fresh = data.items.filter((x) => !seen.has(x.slug));
          const merged = [...prev, ...fresh];
          setCachedCatalog(baseFilterKey, {
            items: merged,
            totalItems: data.total_items,
            page,
            hasMore: more,
            scrollY: window.scrollY,
          });
          return merged;
        });
        setTotalItems(data.total_items);
        setHasMore(more);
        setLoadingMore(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadingMore(false);
      });

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsCatalogGrid, page]);

  // Observe sentinel at bottom of grid for seamless infinite loading.
  useEffect(() => {
    if (!needsCatalogGrid) return;
    const node = sentinelRef.current;
    if (!node || !hasMore || loadingInitial || loadingMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setPage((p) => p + 1);
        }
      },
      { rootMargin: "700px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [needsCatalogGrid, hasMore, loadingInitial, loadingMore]);

  const toggleGenre = (slug: string) => {
    const next = genres.includes(slug) ? genres.filter((g) => g !== slug) : [...genres, slug];
    updateParams({ genres: next.length > 0 ? next.join(",") : null });
  };

  const clearFilters = () => {
    setSearchInput("");
    setSearchParams(new URLSearchParams({ tab: "browse" }), { replace: true });
  };

  const handleSaveTastePrefs = async (next: ExploreTastePrefs) => {
    setSavingPrefs(true);
    setPrefsError(null);
    try {
      const saved = await api.saveExplorePrefs(next);
      setCachedPrefs(saved);
      setTastePrefs(saved);
      clearExploreRecommendationsCache();
      setTasteModalOpen(false);
      setPrefsTick((n) => n + 1);
    } catch (e) {
      setPrefsError(e instanceof Error ? e.message : "Could not save preferences.");
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleSurpriseRadio = async () => {
    if (surpriseLoading) return;
    setSurpriseLoading(true);
    try {
      const { slug } = await api.exploreSurprise();
      navigate(paths.exploreRadio(slug));
    } catch {
      // Ignore when catalog is still warming up.
    } finally {
      setSurpriseLoading(false);
    }
  };

  const countryOptions = useMemo<SelectOption<string>[]>(() => {
    const list: SelectOption<string>[] = [{ value: "", label: "Any country" }];
    for (const c of facets?.countries.slice(0, 30) ?? []) {
      list.push({ value: c.slug, label: `${c.name} (${formatCount(c.count)})` });
    }
    return list;
  }, [facets]);

  const visibleGenres = useMemo(() => {
    const all = facets?.genres ?? [];
    return showAllGenres ? all : all.slice(0, 16);
  }, [facets, showAllGenres]);

  const sync = facets?.sync;
  const syncPct =
    sync && sync.target > 0 ? Math.min(100, Math.round((sync.indexed / sync.target) * 100)) : 0;

  const tabChoices = useMemo<readonly Choice<ExploreTab>[]>(
    () => [
      { value: "recommended", label: "Recommended" },
      { value: "browse", label: "Browse All", count: sync && sync.indexed > 0 ? sync.indexed : undefined },
    ],
    [sync],
  );

  return (
    <div className={cx("container", styles.page)}>
      <header className={styles.hero}>
        <div className={styles.heroCopy}>
          <div className={styles.heroTitleRow}>
            <h1 className={styles.title}>Explore</h1>
            {sync && sync.syncing && (
              <Badge tone="glow">
                Syncing {formatCount(sync.indexed)} / {formatCount(sync.target)} ({syncPct}%)
              </Badge>
            )}
          </div>
          <p className={styles.subtitle}>
            {activeTab === "recommended"
              ? "Personalized shelves tuned to your library — slide any row or dive into a mood."
              : "Filter across every movie, series, and anime by genre, country, era, and rating."}
          </p>
        </div>

        <div className={styles.heroActions}>
          <button
            type="button"
            className={cx(styles.tuneBtn, isTasteCustomized(tastePrefs) && styles.tuneBtnActive)}
            onClick={() => {
              setPrefsError(null);
              setTasteModalOpen(true);
            }}
          >
            <SlidersHorizontal aria-hidden />
            <span>Tune Taste</span>
            {isTasteCustomized(tastePrefs) && <span className={styles.tuneDot} aria-hidden />}
          </button>

          <Button
            variant="primary"
            icon={Dices}
            disabled={surpriseLoading || !sync || sync.indexed === 0}
            onClick={handleSurpriseRadio}
          >
            {surpriseLoading ? "Tuning..." : "Surprise Radio"}
          </Button>
        </div>
      </header>

      <div className={styles.subTabsBar}>
        <ChoiceGroup
          label="Explore view"
          variant="tabs"
          choices={tabChoices}
          value={activeTab}
          onChange={switchTab}
        />
      </div>

      {activeCollection ? (
        <section className={styles.section} aria-label={activeCollection.title}>
          <div className={cx(styles.collectionBanner, activeCollection.tone && styles[`tone_${activeCollection.tone}`])}>
            <button type="button" className={styles.collectionBackBtn} onClick={closeCollection}>
              <ArrowLeft aria-hidden />
              <span>Back to Recommended</span>
            </button>

            <div className={styles.collectionBannerBody}>
              <span className={styles.collectionEyebrow}>{activeCollection.eyebrow}</span>
              <h2 className={styles.collectionTitle}>{activeCollection.title}</h2>
              <p className={styles.collectionSubtitle}>{activeCollection.subtitle}</p>
            </div>

            {!loadingInitial && totalItems > 0 && (
              <span className={styles.collectionCount}>{formatCount(totalItems)} titles</span>
            )}
          </div>

          {loadingInitial && (
            <ExploreGridSkeleton count={10} label={`Loading ${activeCollection.title}`} />
          )}

          {!loadingInitial && error && (
            <Notice
              kind="error"
              title="Could not load this collection."
              action={
                <Button
                  variant="secondary"
                  icon={RotateCw}
                  onClick={() => {
                    clearExploreSessionCache();
                    setReloadTick((n) => n + 1);
                  }}
                >
                  Try again
                </Button>
              }
            >
              {error}
            </Notice>
          )}

          {!loadingInitial && !error && items.length === 0 && (
            <Notice
              title="No titles found in this collection yet."
              action={
                <Button variant="secondary" icon={ArrowLeft} onClick={closeCollection}>
                  Back to Recommended
                </Button>
              }
            />
          )}

          {!loadingInitial && !error && items.length > 0 && (
            <>
              <ul className={styles.grid}>
                {items.map((item) => (
                  <li key={item.slug}>
                    <MediaCard data={exploreToMediaCard(item)} size="lg" />
                  </li>
                ))}
                {loadingMore &&
                  Array.from({ length: 5 }, (_, i) => (
                    <li key={`more-${i}`}>
                      <ExploreCardSkeleton />
                    </li>
                  ))}
              </ul>

              <div ref={sentinelRef} className={styles.sentinel} aria-hidden />

              {!hasMore && items.length > PAGE_SIZE && (
                <p className={styles.endOfList}>Reached the end of {formatCount(totalItems)} titles.</p>
              )}
            </>
          )}
        </section>
      ) : activeTab === "recommended" ? (
        <div className={styles.discoveryHub}>
          {/* 1. Big HolyArrs-style Spotlight Hero Carousel (instant SQLite payload) */}
          {discoveryLoading && !discovery ? (
            <ExploreSpotlightSkeleton />
          ) : discovery && discovery.spotlight.length > 0 ? (
            <ExploreSpotlight items={discovery.spotlight} />
          ) : null}

          {/* What's new: arrivals and new episodes found by the hourly refresh */}
          <WhatsNewRails />

          {/* 2. Personalized "Recommended for you" (loads independently without blocking Spotlight) */}
          {forYouLoading && !forYou ? (
            <ExploreRailSkeleton withSubtitle count={6} />
          ) : forYou && forYou.items.length > 0 ? (
            <MediaRail
              shape="poster-lg"
              title={forYou.personalized ? "Recommended for you" : "Critically acclaimed picks"}
              subtitle={
                forYou.taste_summary.length > 0
                  ? `Matched to your taste: ${forYou.taste_summary.join(" · ")}`
                  : undefined
              }
              total={forYou.items.length}
              actions={
                <button
                  type="button"
                  className={styles.seeAllBtn}
                  onClick={() => openCollection("for-you")}
                >
                  See all <ArrowRight aria-hidden />
                </button>
              }
            >
              {forYou.items.map((item) => (
                <MediaCard key={item.slug} data={radioToMediaCard(item)} size="lg" />
              ))}
            </MediaRail>
          ) : null}

          {/* 3. Trending & new hits (instant SQLite payload) */}
          {discoveryLoading && !discovery ? (
            <ExploreRailSkeleton count={6} />
          ) : discovery && discovery.trending.length > 0 ? (
            <MediaRail
              shape="poster-lg"
              title="Trending & new hits"
              total={discovery.trending.length}
              actions={
                <button
                  type="button"
                  className={styles.seeAllBtn}
                  onClick={() => openCollection("trending")}
                >
                  See all <ArrowRight aria-hidden />
                </button>
              }
            >
              {discovery.trending.map((item) => (
                <MediaCard key={item.slug} data={exploreToMediaCard(item)} size="lg" />
              ))}
            </MediaRail>
          ) : null}

          {/* 4. Lazy-loaded rotating "Because you watched" spotlight (fetches when scrolled near) */}
          <div ref={becauseSlotRef} className={styles.becauseSlot}>
            {becauseLoading && !because ? (
              <ExploreRailSkeleton withSubtitle count={6} />
            ) : because?.shelf ? (
              <MediaRail
                key={because.shelf.seed_slug}
                shape="poster-lg"
                eyebrow="Because you watched"
                title={because.shelf.seed_name}
                subtitle="Similar stories, atmosphere, and cast — sorted best match first"
                leading={
                  because.shelf.seed_poster ? (
                    <Link
                      to={paths.exploreRadio(because.shelf.seed_slug)}
                      className={styles.becausePosterLink}
                      aria-label={`Open ${because.shelf.seed_name}`}
                    >
                      <img src={because.shelf.seed_poster} alt="" className={styles.becausePoster} loading="lazy" />
                    </Link>
                  ) : undefined
                }
                total={because.shelf.items.length}
                actions={
                  <Link to={paths.exploreRadio(because.shelf.seed_slug)} className={styles.seeAllBtn}>
                    See all <ArrowRight aria-hidden />
                  </Link>
                }
              >
                {because.shelf.items.map((item) => (
                  <MediaCard key={item.slug} data={radioToMediaCard(item)} size="lg" />
                ))}
              </MediaRail>
            ) : null}
          </div>

          {/* 5. Hidden gems & All-time acclaimed (instant SQLite payload) */}
          {discovery && discovery.hidden_gems.length > 0 && (
            <MediaRail
              shape="poster-lg"
              title="Hidden gems"
              subtitle="High-rated discoveries (★ 7.4+) that fly under the radar, tuned to your taste"
              total={discovery.hidden_gems.length}
              actions={
                <button
                  type="button"
                  className={styles.seeAllBtn}
                  onClick={() => openCollection("hidden-gems")}
                >
                  See all <ArrowRight aria-hidden />
                </button>
              }
            >
              {discovery.hidden_gems.map((item) => (
                <MediaCard key={item.slug} data={exploreToMediaCard(item)} size="lg" />
              ))}
            </MediaRail>
          )}

          {discovery && discovery.acclaimed.length > 0 && (
            <MediaRail
              shape="poster-lg"
              title="All-time acclaimed"
              total={discovery.acclaimed.length}
              actions={
                <button
                  type="button"
                  className={styles.seeAllBtn}
                  onClick={() => openCollection("acclaimed")}
                >
                  See all 8.0+ <ArrowRight aria-hidden />
                </button>
              }
            >
              {discovery.acclaimed.map((item) => (
                <MediaCard key={item.slug} data={exploreToMediaCard(item)} size="lg" />
              ))}
            </MediaRail>
          )}

          {/* 6. Pick a mood (renders instantly at 0ms — zero API dependency) */}
          <section className={styles.section} aria-label="Pick a mood">
            <div className={styles.sectionHead}>
              <div className={styles.sectionTitleGroup}>
                <h2 className={styles.sectionTitle}>
                  <Compass className={styles.sparkleIcon} aria-hidden />
                  Pick a mood
                </h2>
                <p className={styles.tasteLine}>
                  Hand-picked cinema collections — jump straight into the vibe
                </p>
              </div>
            </div>
            <div className={styles.moodGrid}>
              {MOOD_COLLECTIONS.map((mood) => {
                const Icon = mood.icon;
                return (
                  <button
                    key={mood.id}
                    type="button"
                    className={cx(styles.moodCard, styles[`tone_${mood.tone}`])}
                    onClick={() => openCollection(`mood:${mood.id}`)}
                  >
                    <span className={styles.moodOrb} aria-hidden />
                    <span className={styles.moodWatermark} aria-hidden>
                      <Icon />
                    </span>
                    <span className={styles.moodTop}>
                      <span className={styles.moodBadge}>
                        <Icon aria-hidden />
                        {mood.eyebrow}
                      </span>
                    </span>
                    <span className={styles.moodCopy}>
                      <span className={styles.moodTitle}>{mood.title}</span>
                      <span className={styles.moodSubtitle}>{mood.subtitle}</span>
                    </span>
                    <span className={styles.moodCta}>
                      <span>Explore collection</span>
                      <ArrowRight className={styles.moodArrow} aria-hidden />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      ) : (
        <section className={styles.section} aria-label="Filter and browse catalog">
          <div className={styles.filterPanel}>
            <div className={styles.topControls}>
              <label className={styles.searchBox}>
                <Search className={styles.searchIcon} aria-hidden />
                <input
                  type="search"
                  className={styles.searchInput}
                  placeholder="Search title, English name, or actor..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                />
                {searchInput && (
                  <button
                    type="button"
                    className={styles.searchClear}
                    aria-label="Clear search"
                    onClick={() => {
                      setSearchInput("");
                      updateParams({ q: null });
                    }}
                  >
                    <X aria-hidden />
                  </button>
                )}
              </label>

              <ChoiceGroup
                label="Format"
                variant="segmented"
                choices={KIND_CHOICES}
                value={kind}
                onChange={(next) => updateParams({ kind: next })}
              />

              <div className={styles.topRight}>
                <SelectMenu
                  label="Sort"
                  options={SORT_OPTIONS}
                  value={sort}
                  onChange={(next) => updateParams({ sort: next })}
                  align="right"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  icon={SlidersHorizontal}
                  trailingIcon={filtersOpen ? ChevronUp : ChevronDown}
                  onClick={() => setFiltersOpen((v) => !v)}
                >
                  Filters
                </Button>
              </div>
            </div>

            <div className={styles.presetsRow} aria-label="Quick filters">
              {PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={styles.presetChip}
                  onClick={() => openBrowseWith(preset.apply())}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {filtersOpen && (
              <div className={styles.advancedFilters}>
                <div className={styles.selectRow}>
                  <SelectMenu
                    label="Country"
                    options={countryOptions}
                    value={country}
                    onChange={(next) => updateParams({ countries: next || null })}
                  />
                  <SelectMenu
                    label="Release era"
                    options={ERA_OPTIONS}
                    value={era}
                    onChange={(next) => updateParams({ era: next })}
                  />
                  <SelectMenu
                    label="Minimum rating"
                    options={RATING_OPTIONS}
                    value={minRating}
                    onChange={(next) => updateParams({ min_rating: next })}
                  />
                  <SelectMenu
                    label="Language"
                    options={LANG_OPTIONS}
                    value={lang}
                    onChange={(next) => updateParams({ lang: next || null })}
                  />
                  <button
                    type="button"
                    className={cx(styles.togglePill, theatrical && styles.togglePillActive)}
                    onClick={() => updateParams({ theatrical: theatrical ? null : "1" })}
                  >
                    <Film aria-hidden /> Theatrical only
                  </button>
                </div>

                {visibleGenres.length > 0 && (
                  <div className={styles.genresBlock}>
                    <div className={styles.genresHeader}>
                      <span className={styles.genresLabel}>
                        Genres {genres.length > 0 ? `(${genres.length} selected)` : ""}
                      </span>
                      <div className={styles.genresHeaderRight}>
                        {genres.length > 1 && (
                          <button
                            type="button"
                            className={styles.modeToggle}
                            onClick={() =>
                              updateParams({ genre_mode: genreMode === "all" ? "any" : null })
                            }
                          >
                            Mode: {genreMode === "all" ? "Match ALL" : "Match ANY"}
                          </button>
                        )}
                        {(facets?.genres.length ?? 0) > 16 && (
                          <button
                            type="button"
                            className={styles.modeToggle}
                            onClick={() => setShowAllGenres((v) => !v)}
                          >
                            {showAllGenres ? "Show fewer" : `All ${facets?.genres.length} genres`}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className={styles.genreChips}>
                      {visibleGenres.map((g) => {
                        const active = genres.includes(g.slug);
                        return (
                          <button
                            key={g.slug}
                            type="button"
                            className={cx(styles.genreChip, active && styles.genreChipActive)}
                            onClick={() => toggleGenre(g.slug)}
                          >
                            <span>{g.name}</span>
                            <span className={styles.genreCount}>{formatCount(g.count)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {hasActiveFilters && (
                  <div className={styles.activeRow}>
                    <span className={styles.resultCount}>
                      {!loadingInitial ? `${formatCount(totalItems)} matching titles` : "Filtering..."}
                    </span>
                    <Button variant="ghost" size="sm" icon={X} onClick={clearFilters}>
                      Clear all filters
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>

          {loadingInitial && <ExploreGridSkeleton count={10} label="Loading Explore titles" />}

          {!loadingInitial && error && (
            <Notice
              kind="error"
              title="Could not load Explore catalog."
              action={
                <Button
                  variant="secondary"
                  icon={RotateCw}
                  onClick={() => {
                    clearExploreSessionCache();
                    setReloadTick((n) => n + 1);
                  }}
                >
                  Try again
                </Button>
              }
            >
              {error}
            </Notice>
          )}

          {!loadingInitial && !error && items.length === 0 && (
            <Notice
              title={
                sync && sync.indexed === 0
                  ? "Indexing catalog for the first time — titles will appear in a few seconds."
                  : "No titles match these filters."
              }
              action={
                hasActiveFilters ? (
                  <Button variant="secondary" onClick={clearFilters}>
                    Reset filters
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    icon={RotateCw}
                    onClick={() => {
                      clearExploreSessionCache();
                      setReloadTick((n) => n + 1);
                    }}
                  >
                    Refresh
                  </Button>
                )
              }
            />
          )}

          {!loadingInitial && !error && items.length > 0 && (
            <>
              <div className={styles.resultsBar}>
                <span className={styles.resultCount}>
                  Showing {formatCount(items.length)} of {formatCount(totalItems)} titles
                </span>
              </div>

              <ul className={styles.grid}>
                {items.map((item) => (
                  <li key={item.slug}>
                    <MediaCard data={exploreToMediaCard(item)} size="lg" />
                  </li>
                ))}
                {loadingMore &&
                  Array.from({ length: 5 }, (_, i) => (
                    <li key={`more-${i}`}>
                      <ExploreCardSkeleton />
                    </li>
                  ))}
              </ul>

              <div ref={sentinelRef} className={styles.sentinel} aria-hidden />

              {!hasMore && items.length > PAGE_SIZE && (
                <p className={styles.endOfList}>Reached the end of {formatCount(totalItems)} titles.</p>
              )}
            </>
          )}
        </section>
      )}
      <TuneTasteModal
        open={tasteModalOpen}
        prefs={tastePrefs}
        genres={facets?.genres ?? []}
        countries={facets?.countries ?? []}
        saving={savingPrefs}
        error={prefsError}
        onClose={() => setTasteModalOpen(false)}
        onSave={handleSaveTastePrefs}
      />
    </div>
  );
}
