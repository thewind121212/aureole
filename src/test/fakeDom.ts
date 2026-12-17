// Browser stand-ins for `node --test`, which has no localStorage or matchMedia.

/** localStorage kept in a Map. `refuseReads` / `refuseWrites` act like a browser that disabled storage. */
export class MemoryStorage implements Storage {
  private items = new Map<string, string>();
  refuseReads = false;
  refuseWrites = false;

  constructor(seed: Record<string, string> = {}) {
    for (const [key, value] of Object.entries(seed)) this.items.set(key, value);
  }

  get length(): number {
    return this.items.size;
  }

  key(index: number): string | null {
    return [...this.items.keys()][index] ?? null;
  }

  getItem(key: string): string | null {
    if (this.refuseReads) throw new Error("storage disabled");
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.refuseWrites) throw new Error("quota exceeded");
    this.items.set(key, String(value));
  }

  removeItem(key: string): void {
    this.items.delete(key);
  }

  clear(): void {
    this.items.clear();
  }

  /** Every key and value, for comparing what two implementations left behind. */
  snapshot(): Record<string, string> {
    return Object.fromEntries([...this.items.entries()].sort(([a], [b]) => a.localeCompare(b)));
  }
}

/** Makes `storage` the global localStorage until the next call. */
export function installStorage(storage: MemoryStorage): MemoryStorage {
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true, writable: true });
  return storage;
}

/** A matchMedia that answers `reduce` for prefers-reduced-motion and false for everything else. */
export function installMatchMedia(reducedMotion: boolean): void {
  const matchMedia = (query: string) => ({
    matches: query.includes("prefers-reduced-motion") ? reducedMotion : false,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  });
  Object.defineProperty(globalThis, "matchMedia", { value: matchMedia, configurable: true, writable: true });
}
