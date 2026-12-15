const key = "aureole.trailer.autoplay";
const volumeKey = "aureole.trailer.volume";
const DEFAULT_TRAILER_VOLUME = 0.7;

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
  const clamped = Math.min(1, Math.max(0, volume));
  try {
    localStorage.setItem(volumeKey, String(Math.round(clamped * 100) / 100));
    return true;
  } catch {
    return false;
  }
}
