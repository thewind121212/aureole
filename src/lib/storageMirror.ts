import { createStore, type StoreApi } from "zustand/vanilla";

export interface StorageMirror<T> extends StoreApi<T> {
  /** Read localStorage again. Call it after every write to the mirrored keys. */
  reload(): void;
}

/**
 * A zustand store holding what `read` makes of localStorage, so components can
 * subscribe instead of reading storage on every render.
 *
 * Its owner is the only code in this tab that writes `keys`, and calls `reload`
 * after each write, so the store holds what reading storage would give. When
 * another tab changes one of `keys` the browser fires `storage` here and the
 * store reloads, so it still answers what a fresh read would.
 */
export function createStorageMirror<T>(
  read: () => T,
  keys: readonly string[],
  events: Pick<EventTarget, "addEventListener"> | undefined = globalThis.window,
): StorageMirror<T> {
  const store = createStore<T>()(() => read());
  const reload = () => store.setState(read(), true);
  events?.addEventListener("storage", (event) => {
    const key = (event as StorageEvent).key;
    // A null key means another tab cleared storage.
    if (key === null || keys.includes(key)) reload();
  });
  return Object.assign(store, { reload });
}
