import type {
  ExploreBecauseResponse,
  ExploreDiscoveryResponse,
  ExploreFacetsResponse,
  ExploreForYouResponse,
  ExploreRadioResponse,
  ExploreSeasonEpisodesResponse,
  ExploreSuggestionsResponse,
  ExploreTastePrefs,
  ExploreTitle,
} from "@/api";

const SESSION_TTL_MS = 10 * 60 * 1000;
const MAX_CATALOG_ENTRIES = 12;
const MAX_RADIO_ENTRIES = 24;

export interface ExploreCatalogSnapshot {
  items: ExploreTitle[];
  totalItems: number;
  page: number;
  hasMore: boolean;
  scrollY: number;
  cachedAt: number;
}

interface Timed<T> {
  value: T;
  cachedAt: number;
}

let facetsEntry: Timed<ExploreFacetsResponse> | null = null;
let suggestionsEntry: Timed<ExploreSuggestionsResponse> | null = null;
let discoveryEntry: Timed<ExploreDiscoveryResponse> | null = null;
let forYouEntry: Timed<ExploreForYouResponse> | null = null;
let becauseEntry: Timed<ExploreBecauseResponse> | null = null;
let prefsEntry: Timed<ExploreTastePrefs> | null = null;
const catalogCache = new Map<string, ExploreCatalogSnapshot>();
const radioCache = new Map<string, Timed<ExploreRadioResponse>>();
const episodesCache = new Map<string, Timed<ExploreSeasonEpisodesResponse>>();

function isFresh(cachedAt: number): boolean {
  return Date.now() - cachedAt < SESSION_TTL_MS;
}

export function getCachedFacets(): ExploreFacetsResponse | null {
  if (!facetsEntry || !isFresh(facetsEntry.cachedAt)) return null;
  return facetsEntry.value;
}

export function setCachedFacets(value: ExploreFacetsResponse): void {
  facetsEntry = { value, cachedAt: Date.now() };
}

export function getCachedSuggestions(): ExploreSuggestionsResponse | null {
  if (!suggestionsEntry || !isFresh(suggestionsEntry.cachedAt)) return null;
  return suggestionsEntry.value;
}

export function setCachedSuggestions(value: ExploreSuggestionsResponse): void {
  suggestionsEntry = { value, cachedAt: Date.now() };
}

export function getCachedDiscovery(): ExploreDiscoveryResponse | null {
  if (!discoveryEntry || !isFresh(discoveryEntry.cachedAt)) return null;
  return discoveryEntry.value;
}

export function setCachedDiscovery(value: ExploreDiscoveryResponse): void {
  discoveryEntry = { value, cachedAt: Date.now() };
}

export function getCachedForYou(): ExploreForYouResponse | null {
  if (!forYouEntry || !isFresh(forYouEntry.cachedAt)) return null;
  return forYouEntry.value;
}

export function setCachedForYou(value: ExploreForYouResponse): void {
  forYouEntry = { value, cachedAt: Date.now() };
}

export function getCachedBecause(): ExploreBecauseResponse | null {
  if (!becauseEntry || !isFresh(becauseEntry.cachedAt)) return null;
  return becauseEntry.value;
}

export function setCachedBecause(value: ExploreBecauseResponse): void {
  becauseEntry = { value, cachedAt: Date.now() };
}

export function getCachedPrefs(): ExploreTastePrefs | null {
  if (!prefsEntry || !isFresh(prefsEntry.cachedAt)) return null;
  return prefsEntry.value;
}

export function setCachedPrefs(value: ExploreTastePrefs): void {
  prefsEntry = { value, cachedAt: Date.now() };
}

export function getCachedCatalog(key: string): ExploreCatalogSnapshot | null {
  const entry = catalogCache.get(key);
  if (!entry || !isFresh(entry.cachedAt)) return null;
  return entry;
}

export function setCachedCatalog(key: string, snapshot: Omit<ExploreCatalogSnapshot, "cachedAt">): void {
  if (catalogCache.has(key)) {
    catalogCache.delete(key);
  } else if (catalogCache.size >= MAX_CATALOG_ENTRIES) {
    const oldest = catalogCache.keys().next().value;
    if (oldest !== undefined) catalogCache.delete(oldest);
  }
  catalogCache.set(key, { ...snapshot, cachedAt: Date.now() });
}

export function updateCachedCatalogScroll(key: string, scrollY: number): void {
  const entry = catalogCache.get(key);
  if (entry) {
    entry.scrollY = scrollY;
  } else if (key === "__recommended__") {
    catalogCache.set(key, {
      items: [],
      totalItems: 0,
      page: 1,
      hasMore: false,
      scrollY,
      cachedAt: Date.now(),
    });
  }
}

export function getCachedRadio(slug: string): ExploreRadioResponse | null {
  const entry = radioCache.get(slug);
  if (!entry || !isFresh(entry.cachedAt)) return null;
  return entry.value;
}

export function setCachedRadio(slug: string, value: ExploreRadioResponse): void {
  if (radioCache.has(slug)) {
    radioCache.delete(slug);
  } else if (radioCache.size >= MAX_RADIO_ENTRIES) {
    const oldest = radioCache.keys().next().value;
    if (oldest !== undefined) radioCache.delete(oldest);
  }
  radioCache.set(slug, { value, cachedAt: Date.now() });
}

export function getCachedSeasonEpisodes(slug: string): ExploreSeasonEpisodesResponse | null {
  const entry = episodesCache.get(slug);
  if (!entry || !isFresh(entry.cachedAt)) return null;
  return entry.value;
}

export function setCachedSeasonEpisodes(slug: string, value: ExploreSeasonEpisodesResponse): void {
  if (episodesCache.size >= 40) {
    const oldest = episodesCache.keys().next().value;
    if (oldest !== undefined) episodesCache.delete(oldest);
  }
  episodesCache.set(slug, { value, cachedAt: Date.now() });
}

export function clearExploreSessionCache(): void {
  facetsEntry = null;
  suggestionsEntry = null;
  discoveryEntry = null;
  forYouEntry = null;
  becauseEntry = null;
  prefsEntry = null;
  catalogCache.clear();
  radioCache.clear();
  episodesCache.clear();
}

export function clearExploreRecommendationsCache(): void {
  suggestionsEntry = null;
  discoveryEntry = null;
  forYouEntry = null;
  becauseEntry = null;
  for (const key of Array.from(catalogCache.keys())) {
    if (key.startsWith("collection:") || key === "__recommended__") {
      catalogCache.delete(key);
    }
  }
}
