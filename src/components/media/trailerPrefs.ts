import { useStore } from "zustand";
import { createStorageMirror } from "../../lib/storageMirror.ts";

const key = "aureole.trailer.autoplay";
const volumeKey = "aureole.trailer.volume";
const mutedKey = "aureole.trailer.muted";
const DEFAULT_TRAILER_VOLUME = 0.7;

interface SavedTrailerPrefs {
  /** The viewer's choice, or null to follow the system's reduced-motion setting. */
  autoplay: boolean | null;
  volume: number;
  muted: boolean;
}

function readOnOff(name: string): boolean | null {
  try {
    const value = localStorage.getItem(name);
    if (value === "on" || value === "off") return value === "on";
  } catch {
    // Storage may be disabled.
  }
  return null;
}

function readVolume(): number {
  try {
    const raw = localStorage.getItem(volumeKey);
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) return parsed;
    }
  } catch {
    // Storage may be disabled.
  }
  return DEFAULT_TRAILER_VOLUME;
}

const store = createStorageMirror<SavedTrailerPrefs>(
  () => ({ autoplay: readOnOff(key), volume: readVolume(), muted: readOnOff(mutedKey) ?? true }),
  [key, volumeKey, mutedKey],
);

/** Read storage again. Only tests need this: they swap localStorage between cases. */
export const reloadTrailerPrefs = store.reload;

const listeners = new Set<() => void>();
function notify() {
  for (const listener of listeners) listener();
}

/** Hears every volume and mute save, even one storage refused, so the UI can show what was kept. Autoplay saves are not announced. */
export function subscribeTrailerPrefs(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function followsSystem() {
  return !matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function write(name: string, value: string): boolean {
  try {
    localStorage.setItem(name, value);
    return true;
  } catch {
    return false;
  } finally {
    store.reload();
  }
}

export function autoplayTrailers() {
  return store.getState().autoplay ?? followsSystem();
}

/** Same answer as autoplayTrailers, and re-renders when it is saved here or in another tab. */
export function useAutoplayTrailers(): boolean {
  return useStore(store, (prefs) => prefs.autoplay) ?? followsSystem();
}

export function saveTrailerAutoplay(enabled: boolean) {
  return write(key, enabled ? "on" : "off");
}

export function trailerVolume() {
  return store.getState().volume;
}

/** A volume between 0 and 1, rounded to hundredths: what the trailer slider shows and saves. */
export function clampTrailerVolume(volume: number) {
  return Math.min(1, Math.max(0, Math.round(volume * 100) / 100));
}

export function saveTrailerVolume(volume: number) {
  const saved = write(volumeKey, String(clampTrailerVolume(volume)));
  notify();
  return saved;
}

export function trailerMuted() {
  return store.getState().muted;
}

export function saveTrailerMuted(muted: boolean) {
  const saved = write(mutedKey, muted ? "on" : "off");
  notify();
  return saved;
}
