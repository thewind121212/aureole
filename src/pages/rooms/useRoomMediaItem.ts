import { useCallback, useEffect, useState } from "react";
import { api, type MaxQuality } from "@/api";
import { useLanguage } from "@/app/Language";
import { toLibraryItem, type LibraryItem } from "@/lib/library";

type State =
  | { status: "idle" | "loading"; item: null; error: null }
  | { status: "success"; item: LibraryItem | null; error: null; maxQuality: MaxQuality }
  | { status: "error"; item: null; error: Error };

const idle: State = { status: "idle", item: null, error: null };

/**
 * The title a room plays, asked of the room itself. A link guest has no
 * library list to find it in, so the room page uses this instead.
 */
export function useRoomMediaItem(roomId: string, mediaId: string, enabled: boolean) {
  const vi = useLanguage().language === "vi";
  const [state, setState] = useState<State>(idle);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled || !mediaId) {
      setState(idle);
      return;
    }
    const controller = new AbortController();
    setState({ status: "loading", item: null, error: null });
    api.roomMedia(roomId, controller.signal).then(
      ({ movie, title, max_quality }) => {
        if (controller.signal.aborted) return;
        const titles = new Map(
          title ? [[title.id, { ...title, source_name: title.name, name: vi ? title.name_vi || title.name : title.name }]] : [],
        );
        const item = movie && movie.id === mediaId ? toLibraryItem(movie, titles) : null;
        setState({ status: "success", item, error: null, maxQuality: max_quality });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ status: "error", item: null, error: error instanceof Error ? error : new Error(String(error)) });
      },
    );
    return () => controller.abort();
  }, [roomId, mediaId, enabled, vi, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...state, reload };
}
