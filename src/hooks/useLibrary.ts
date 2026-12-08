import { useCallback, useEffect, useMemo, useRef } from "react";
import { api, type MediaId } from "@/api";
import { useActivity } from "@/app/Activity";
import { continueWatching, groupShows, toLibraryItem } from "@/lib/library";
import { useAsync } from "./useAsync";

/**
 * The library and this account's progress, loaded together. When the server
 * says files or titles changed, it loads again in the background.
 */
export function useLibrary() {
  const result = useAsync(async (signal) => {
    const [movies, progress, titles] = await Promise.all([
      api.listMovies(signal),
      api.listProgress(signal),
      // Without HolyArrs the library still works, with names from file names.
      api.listTitles(signal).catch((error: unknown) => {
        if (signal.aborted) throw error;
        return [];
      }),
    ]);
    return { movies, progress, titles };
  }, []);
  const { data, mutate, refresh } = result;

  const revision = useActivity()?.revision;
  const seenRevision = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (revision === undefined) return;
    if (seenRevision.current !== undefined && seenRevision.current !== revision) refresh();
    seenRevision.current = revision;
  }, [revision, refresh]);

  const library = useMemo(() => {
    if (!data) return null;
    const titles = new Map(data.titles.map((title) => [title.id, title]));
    const items = data.movies.map((movie) => toLibraryItem(movie, titles));
    return {
      items,
      movies: items.filter((item) => item.kind === "movie"),
      shows: groupShows(items),
      continueEntries: continueWatching(data.progress, items),
      progressById: new Map(data.progress.map((entry) => [entry.movie_id, entry])),
    };
  }, [data]);

  const forgetProgress = useCallback(
    async (movieId: MediaId) => {
      await api.forgetProgress(movieId);
      mutate((current) => ({
        ...current,
        progress: current.progress.filter((entry) => entry.movie_id !== movieId),
      }));
    },
    [mutate],
  );

  return {
    status: result.status,
    error: result.error,
    reload: result.reload,
    library,
    forgetProgress,
  };
}
