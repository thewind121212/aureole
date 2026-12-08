import type { CSSProperties } from "react";

/**
 * The backend has no artwork, so every title gets generated art. The same
 * text always gives the same colors, so a card looks the same on every visit.
 */
export interface ArtSeed {
  hue: number;
  hue2: number;
  angle: number;
  ringX: number;
  ringY: number;
}

function hash(text: string): number {
  // FNV-1a: tiny, fast and spreads similar titles far apart.
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// Hues that sit well beside the violet and cyan accents, from cyan through
// blue, violet and rose to a warm amber. Greens clash with the brand.
const HUES = [188, 200, 214, 228, 244, 258, 272, 286, 300, 316, 332, 348, 16, 32];

export function artSeed(text: string): ArtSeed {
  const h = hash(text.toLowerCase());
  const index = h % HUES.length;
  const jitter = ((h >>> 5) % 11) - 5;
  const partner = (index + 1 + ((h >>> 9) % 3)) % HUES.length;
  return {
    hue: (HUES[index] ?? 260) + jitter,
    hue2: HUES[partner] ?? 200,
    angle: 140 + ((h >>> 3) % 80),
    ringX: 30 + ((h >>> 12) % 50),
    ringY: 12 + ((h >>> 17) % 30),
  };
}

/** Inline custom properties read by the art styles. */
export function artStyle(text: string): CSSProperties {
  const seed = artSeed(text);
  return {
    "--h": String(seed.hue),
    "--h2": String(seed.hue2),
    "--angle": `${seed.angle}deg`,
    "--rx": `${seed.ringX}%`,
    "--ry": `${seed.ringY}%`,
  } as CSSProperties;
}
