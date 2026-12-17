import { useLocation } from "react-router";
import { useEffect, useState, useLayoutEffect } from "react";
import { api, type ExploreKind, type ExploreTitle } from "@/api";
import { useCurrentUser } from "@/app/CurrentUser";
import { normalizeSearch as normalize } from "@/lib/search";
import { useSearchLibrary } from "./SearchLibrary";

// Keep a few result pages in memory for Back navigation. Availability always
// comes from the live library and queue, never from this catalog snapshot.
type Snapshot = { key: string; items: ExploreTitle[]; pages: number; page: number; error: boolean };
const historyResults = new Map<string, { result: Snapshot; y: number }>();

export function useResults(q: string, kind: ExploreKind = "all", preview = false) {
  const { local, pending, lookup, library, error: libraryError } = useSearchLibrary();
  // Without Explore, search covers only the library.
  const explore = useCurrentUser().can("explore");
  const key = JSON.stringify([q, kind]);
  const location = useLocation();
  const [saved] = useState(() => (preview ? undefined : historyResults.get(location.key)));
  const [page, setPage] = useState(saved?.result.page ?? 1);
  const [result, setResult] = useState<Snapshot>(
    saved?.result ?? { key: "", items: [], pages: 0, page: 0, error: false },
  );
  const [retry, setRetry] = useState(0);
  const current = result.key === key;
  const ready = !!library || !!libraryError;
  useLayoutEffect(() => {
    if (saved && ready) window.scrollTo({ top: saved.y, behavior: "instant" });
  }, [saved, ready]);
  useLayoutEffect(() => {
    if (preview || !current || result.error) return;
    return () => {
      historyResults.set(location.key, { result, y: window.scrollY });
      if (historyResults.size > 8) historyResults.delete(historyResults.keys().next().value!);
    };
  }, [preview, current, result, location.key]);
  useEffect(() => {
    if (!q || !explore || (saved && page === saved.result.page && !retry)) return;
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        api
          .exploreCatalog({ q, kind, page, preview, limit: preview ? 5 : 36 }, controller.signal)
          .then((data) => {
            if (!controller.signal.aborted)
              setResult((prev) => ({
                key,
                items: page === 1 ? data.items : [...prev.items, ...data.items],
                pages: data.total_pages,
                page,
                error: false,
              }));
          })
          .catch(() => {
            if (!controller.signal.aborted)
              setResult((prev) => ({ key, items: page === 1 ? [] : prev.items, pages: page, page, error: true }));
          });
      },
      preview ? 240 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, q, kind, page, preview, retry, saved, explore]);
  const needle = normalize(q);
  const matches = (entry: (typeof local)[number]) =>
    needle && entry.words.includes(needle) && (kind === "all" || entry.kind === kind);
  const owned = new Set(local.filter(matches));
  const downloads = new Set(pending.filter(matches));
  const more: ExploreTitle[] = [];
  const seen = new Set<string>();
  if (current && explore)
    for (const item of result.items) {
      if (seen.has(item.slug)) continue;
      seen.add(item.slug);
      const hit = lookup(item);
      if (!hit) more.push(item);
      else if (hit.card.downloading) downloads.add(hit);
      else owned.add(hit);
    }
  return {
    owned: [...owned],
    downloads: [...downloads],
    more,
    loading: !!q && ((explore && (!current || result.page !== page)) || (!library && !libraryError)),
    error: explore && current && result.error,
    libraryError,
    hasMore: explore && current && page < result.pages,
    loadMore: () => setPage(page + 1),
    retry: () => {
      setResult({ ...result, error: false, page: 0 });
      setRetry(retry + 1);
    },
  };
}
