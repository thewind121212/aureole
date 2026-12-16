import { useCurrentUser } from "@/app/CurrentUser";
import { preferredSeason, seriesKey, streamHistory } from "@/lib/series";
import { useLanguage, label } from "@/app/Language";
import { useSessionCache } from "@/app/SessionCache";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { api, type MediaId } from "@/api";
import { useActivity } from "@/app/Activity";
import { continueWatching, groupShows, toLibraryItem } from "@/lib/library";
import { useAsync } from "./useAsync";

/**
 * The library and this account's progress, loaded together. When the server
 * says files or titles changed, it loads again in the background.
 */
export function useLibrary({ playback = false, enabled = true } = {}) {
  const cache = useSessionCache();
  const userId = useCurrentUser().user?.id;
  const { language } = useLanguage();
  const revision = useActivity()?.revision;
  const result = useAsync(async (signal) => {
    // A watch room's link guest has no account, so no library list or progress.
    if (!enabled) return { movies: [], progress: [], titles: [] };
    const now = Date.now();
    const snapshot = cache.library;
    const reuse = snapshot && snapshot.until > now && snapshot.revision === revision;
    // The player reads fresh resume positions and never leaves pre-play progress behind.
    if (playback) cache.progress = undefined;
    const saved = cache.progress;
    let titlesAvailable = true;
    const [movies, progress, titles] = await Promise.all([
      reuse ? snapshot.movies : api.listMovies(signal),
      reuse && saved && saved.until > now ? saved.rows : api.listProgress(signal),
      reuse
        ? snapshot.titles
        : api.listTitles(signal).catch((error: unknown) => {
            if (signal.aborted) throw error;
            titlesAvailable = false;
            return [];
          }),
    ]);
    if (!signal.aborted && titlesAvailable) {
      if (!reuse) cache.library = { movies, titles, revision, until: now + 60_000 };
      if (!playback && progress !== saved?.rows) cache.progress = { rows: progress, until: now + 10_000 };
    }
    return { movies, progress, titles };
  }, [enabled]);
  const { data, mutate, refresh, reload } = result;

  const seenRevision = useRef(revision);
  useEffect(() => {
    if (revision === undefined) return;
    if (seenRevision.current !== undefined && seenRevision.current !== revision) {
      cache.invalidateLibrary();
      refresh();
    } else if (cache.library && cache.library.revision === undefined) {
      cache.library.revision = revision;
    }
    seenRevision.current = revision;
  }, [revision, refresh, cache, data]);

  const reloadLibrary = useCallback(() => {
    cache.invalidateLibrary();
    reload();
  }, [cache, reload]);

  const library = useMemo(() => {
    if (!data) return null;
    const titles = new Map(
      data.titles.map((title) => [
        title.id,
        {
          ...title,
          source_name: title.name,
          name: language === "vi" ? title.name_vi || title.name : title.name,
          logo_url: language === "vi" && title.name_vi && title.name_vi !== title.name ? null : title.logo_url,
          genres: title.genres.map((g) => label(g, language)),
        },
      ]),
    );
    const items = data.movies.map((movie) => toLibraryItem(movie, titles));
    const progressById = new Map(data.progress.map((entry) => [entry.movie_id, entry]));
    const streams = streamHistory(userId);
    const shows = groupShows(items);
    for (const show of shows) {
      show.preferredSeason = preferredSeason(userId, seriesKey(show), show.title?.online_seasons ?? {}, streams, show, progressById);
    }
    return {
      items,
      movies: items.filter((item) => item.kind === "movie"),
      shows,
      continueEntries: continueWatching(data.progress, items),
      progressById,
    };
  }, [data, language, userId]);

  const forgetProgress = useCallback(
    async (movieId: MediaId) => {
      await api.forgetProgress(movieId);
      cache.progress = undefined;
      mutate((current) => ({
        ...current,
        progress: current.progress.filter((entry) => entry.movie_id !== movieId),
      }));
    },
    [mutate, cache],
  );

  return {
    status: result.status,
    error: result.error,
    reload: reloadLibrary,
    library,
    forgetProgress,
  };
}
