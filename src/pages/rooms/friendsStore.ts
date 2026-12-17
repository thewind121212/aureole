import { createStore, type StoreApi } from "zustand/vanilla";
import type { FriendsOverview } from "@/api";

export interface FriendsState {
  /** The last answer, or null before the first one. */
  overview: FriendsOverview | null;
  /** Why the last load failed; cleared by the next answer. */
  error: string | null;
  /** Counts announced changes: a request sent, answered or a friend removed. */
  revision: number;
}

export interface FriendsStore {
  store: StoreApi<FriendsState>;
  /**
   * Show friends somewhere until the returned function is called. Loads them
   * again, or joins the load in flight; the last one to stop cancels it.
   */
  retain(): () => void;
  /** Load again now, cancelling the load in flight. */
  refresh(): void;
  /** Say friends changed: everything showing them loads again, and `onChange` listeners hear it. */
  changed(): void;
  onChange(listener: () => void): () => void;
}

/**
 * The signed-in account's friends, shared by everything that shows them, so
 * the Rooms page, the create-room dialog and a room's invite list ask once and
 * agree. Make one per account: nothing here is cleared on sign-out.
 */
export function createFriendsStore(listFriends: (signal: AbortSignal) => Promise<FriendsOverview>): FriendsStore {
  const store = createStore<FriendsState>()(() => ({ overview: null, error: null, revision: 0 }));
  let users = 0;
  let inFlight: AbortController | null = null;

  async function load() {
    inFlight?.abort();
    const controller = new AbortController();
    inFlight = controller;
    try {
      const overview = await listFriends(controller.signal);
      if (controller.signal.aborted) return;
      store.setState({ overview, error: null });
    } catch (cause) {
      if (!controller.signal.aborted) store.setState({ error: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      if (inFlight === controller) inFlight = null;
    }
  }

  function retain() {
    users += 1;
    if (!inFlight) void load();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      users -= 1;
      if (users === 0) {
        inFlight?.abort();
        inFlight = null;
      }
    };
  }

  function changed() {
    store.setState(({ revision }) => ({ revision: revision + 1 }));
    if (users > 0) void load();
  }

  function onChange(listener: () => void) {
    return store.subscribe((state, previous) => {
      if (state.revision !== previous.revision) listener();
    });
  }

  return { store, retain, refresh: () => void load(), changed, onChange };
}
