const key = "aureole.trailer.autoplay";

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
