// The trailer preferences as they were before the zustand store, kept unchanged as the
// reference that trailerPrefs.test.ts compares the store against. Delete with that comparison.

const key = "aureole.trailer.autoplay";
const volumeKey = "aureole.trailer.volume";
const mutedKey = "aureole.trailer.muted";
const DEFAULT_TRAILER_VOLUME = 0.7;

const listeners = new Set<() => void>();
function notify() {
  for (const listener of listeners) listener();
}

export function subscribeTrailerPrefs(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function autoplayTrailers() {
  try {
    const value = localStorage.getItem(key);
    if (value === "on" || value === "off") return value === "on";
  } catch {
    // Storage may be disabled.
  }
  return !matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function saveTrailerAutoplay(enabled: boolean) {
  try {
    localStorage.setItem(key, enabled ? "on" : "off");
    return true;
  } catch {
    return false;
  }
}

export function trailerVolume() {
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

export function saveTrailerVolume(volume: number) {
  const clamped = Math.min(1, Math.max(0, Math.round(volume * 100) / 100));
  try {
    localStorage.setItem(volumeKey, String(clamped));
    notify();
    return true;
  } catch {
    notify();
    return false;
  }
}

export function trailerMuted() {
  try {
    const value = localStorage.getItem(mutedKey);
    if (value === "on" || value === "off") return value === "on";
  } catch {
    // Storage may be disabled.
  }
  return true;
}

export function saveTrailerMuted(muted: boolean) {
  try {
    localStorage.setItem(mutedKey, muted ? "on" : "off");
    notify();
    return true;
  } catch {
    notify();
    return false;
  }
}
