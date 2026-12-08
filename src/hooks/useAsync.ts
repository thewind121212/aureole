import { useCallback, useEffect, useRef, useState, type DependencyList } from "react";

export type AsyncState<T> =
  | { status: "loading"; data: undefined; error: undefined }
  | { status: "success"; data: T; error: undefined }
  | { status: "error"; data: undefined; error: Error };

const loading = { status: "loading", data: undefined, error: undefined } as const;

/**
 * Runs `load` when `deps` change and aborts the previous run, so a slow
 * answer for an old request never overwrites a newer one.
 */
export function useAsync<T>(load: (signal: AbortSignal) => Promise<T>, deps: DependencyList) {
  const [state, setState] = useState<AsyncState<T>>(loading);
  const [attempt, setAttempt] = useState(0);
  const quietNext = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    const quiet = quietNext.current;
    quietNext.current = false;
    if (!quiet) setState(loading);
    load(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setState({ status: "success", data, error: undefined });
      },
      (error: unknown) => {
        // A quiet refresh that fails keeps what is on screen.
        if (!controller.signal.aborted && !quiet) {
          setState({
            status: "error",
            data: undefined,
            error: error instanceof Error ? error : new Error(String(error)),
          });
        }
      },
    );
    return () => controller.abort();
    // `load` changes only when `deps` do, so it is left out on purpose.
  }, [...deps, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  /** Loads again in the background, keeping the current data on screen until the new data arrives. */
  const refresh = useCallback(() => {
    quietNext.current = true;
    setAttempt((n) => n + 1);
  }, []);

  /** Updates loaded data in place, for example after a successful delete. */
  const mutate = useCallback((update: (data: T) => T) => {
    setState((current) =>
      current.status === "success" ? { ...current, data: update(current.data) } : current,
    );
  }, []);

  return { ...state, reload, refresh, mutate };
}
