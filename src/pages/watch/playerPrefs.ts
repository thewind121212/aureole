export const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

import { useStore } from "zustand";
import type { MediaId, SubtitleTrackResponse } from "@/api";
import { createStorageMirror } from "../../lib/storageMirror.ts";

// ---------------------------------------------------------------- quality

export type QualityPreset = "auto" | "original" | "2160p-25m" | "1080p-8m" | "720p-4m" | "480p-1.2m" | "360p-600k";

export interface QualityOption {
  value: QualityPreset;
  label: string;
  shortLabel: string;
  detail: string;
  /** Minimum source height required to show this preset (0 = always shown). */
  minSourceHeight: number;
}

export const QUALITY_OPTIONS: readonly QualityOption[] = [
  { value: "auto", label: "Auto", shortLabel: "Auto", detail: "Adapts to your connection", minSourceHeight: 0 },
  { value: "original", label: "Original", shortLabel: "Original", detail: "Direct Play / Remux when supported", minSourceHeight: 0 },
  { value: "2160p-25m", label: "4K (2160p)", shortLabel: "4K", detail: "25 Mbps · Ultra HD", minSourceHeight: 1800 },
  { value: "1080p-8m", label: "1080p HD", shortLabel: "1080p", detail: "8 Mbps · Full HD", minSourceHeight: 900 },
  { value: "720p-4m", label: "720p", shortLabel: "720p", detail: "4 Mbps · HD", minSourceHeight: 600 },
  { value: "480p-1.2m", label: "480p", shortLabel: "480p", detail: "1.2 Mbps · Data saver", minSourceHeight: 0 },
  { value: "360p-600k", label: "360p", shortLabel: "360p", detail: "600 kbps · Low bandwidth", minSourceHeight: 0 },
];

const VALID_QUALITIES = new Set<string>(QUALITY_OPTIONS.map((o) => o.value));

// ---------------------------------------------------------- player prefs

const PREFS_KEY = "aureole.player.prefs";
const QUALITY_KEY = "aureole.player.quality";

// A shared device can have several viewers. Keep the old browser choice as
// the initial default, but never write another account's choice over it.
function readQualities(): Record<string, QualityPreset> {
  try {
    const saved: Record<string, QualityPreset> = JSON.parse(localStorage.getItem(QUALITY_KEY) ?? "{}");
    return Object.fromEntries(Object.entries(saved).filter(([, value]) => VALID_QUALITIES.has(value)));
  } catch {
    return {};
  }
}

const qualities = createStorageMirror(readQualities, [QUALITY_KEY]);

export function useViewerQuality(userId?: number): QualityPreset {
  const choice = useStore(qualities, (values) => values[userId ?? "guest"]);
  const initial = useStore(playerPrefsStore, (prefs) => prefs.quality);
  return choice ?? initial;
}

export function saveViewerQuality(userId: number | undefined, value: QualityPreset): boolean {
  const key = userId ?? "guest";
  try {
    localStorage.setItem(QUALITY_KEY, JSON.stringify({ ...readQualities(), [key]: value }));
    qualities.reload();
    return qualities.getState()[key] === value;
  } catch {
    return false;
  }
}

export interface PlayerPrefs {
  volume: number;
  muted: boolean;
  rate: number;
  quality: QualityPreset;
}

function parsePlayerPrefs(): PlayerPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { volume: 1, muted: false, rate: 1, quality: "auto" };
    const parsed = JSON.parse(raw) as Partial<PlayerPrefs>;
    return {
      volume: typeof parsed.volume === "number" && parsed.volume >= 0 && parsed.volume <= 1 ? parsed.volume : 1,
      muted: typeof parsed.muted === "boolean" ? parsed.muted : false,
      rate: typeof parsed.rate === "number" && parsed.rate >= 0.5 && parsed.rate <= 2 ? parsed.rate : 1,
      quality: typeof parsed.quality === "string" && VALID_QUALITIES.has(parsed.quality)
        ? (parsed.quality as QualityPreset)
        : "auto",
    };
  } catch {
    return { volume: 1, muted: false, rate: 1, quality: "auto" };
  }
}

export function readPlayerPrefs(): PlayerPrefs {
  return { ...playerPrefsStore.getState() };
}

/** The saved preferences; re-renders when they are saved here or in another tab. Read only. */
export function usePlayerPrefs(): Readonly<PlayerPrefs> {
  return useStore(playerPrefsStore);
}

export function writePlayerPrefs(prefs: PlayerPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage refusal in private browsing.
  }
  playerPrefsStore.reload();
}

// -------------------------------------------------------- subtitle style

const SUB_STYLE_KEY = "aureole.subtitle.style";

export type SubFont = "oswald" | "sans" | "serif" | "mono";
export type SubWeight = "normal" | "medium" | "bold";
export type SubColor = "white" | "yellow" | "cyan" | "silver";
export type SubEdge = "none" | "shadow" | "outline";
export type SubBackdropMode = "none" | "line" | "box";
export type SubBackdropPadding = "compact" | "normal" | "large";
export type SubBackdropWidth = "compact" | "standard" | "wide";
export type SubBackdropColor = "black" | "charcoal" | "navy";
export type SubBackdropBlur = "off" | "glass";
export type SubPosition = "low" | "medium" | "high";

export interface SubtitleStyle {
  /** Font scale in percent (75–175). */
  sizePct: number;
  font: SubFont;
  weight: SubWeight;
  color: SubColor;
  /** Text opacity in percent (70–100). */
  textOpacity: number;
  edge: SubEdge;
  backdropMode: SubBackdropMode;
  backdropPadding: SubBackdropPadding;
  backdropWidth: SubBackdropWidth;
  /** Backdrop opacity in percent (0–100). */
  backdropOpacity: number;
  backdropBlur: SubBackdropBlur;
  backdropColor: SubBackdropColor;
  position: SubPosition;
}

const modern: SubtitleStyle = {
  sizePct: 105,
  font: "sans",
  weight: "bold",
  color: "white",
  textOpacity: 100,
  edge: "outline",
  backdropMode: "line",
  backdropPadding: "normal",
  backdropWidth: "standard",
  backdropOpacity: 62,
  backdropBlur: "glass",
  backdropColor: "black",
  position: "low",
};

export const SUBTITLE_PRESETS = {
  Cinema: {
    ...modern,
    font: "oswald",
    weight: "medium",
    sizePct: 100,
    backdropMode: "none",
    backdropWidth: "wide",
  },
  Modern: modern,
  Classic: { ...modern, font: "serif", weight: "normal", edge: "shadow", backdropMode: "none" },
} satisfies Record<string, SubtitleStyle>;

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = SUBTITLE_PRESETS.Cinema;

function parseSubtitleStyle(): SubtitleStyle {
  try {
    const raw = localStorage.getItem(SUB_STYLE_KEY);
    if (!raw) return DEFAULT_SUBTITLE_STYLE;
    const parsed = JSON.parse(raw) as Partial<SubtitleStyle>;
    return {
      ...DEFAULT_SUBTITLE_STYLE,
      ...parsed,
      sizePct:
        typeof parsed.sizePct === "number" ? Math.min(175, Math.max(75, Math.round(parsed.sizePct))) : DEFAULT_SUBTITLE_STYLE.sizePct,
      textOpacity:
        typeof parsed.textOpacity === "number"
          ? Math.min(100, Math.max(70, Math.round(parsed.textOpacity)))
          : DEFAULT_SUBTITLE_STYLE.textOpacity,
      backdropOpacity:
        typeof parsed.backdropOpacity === "number"
          ? Math.min(100, Math.max(0, Math.round(parsed.backdropOpacity)))
          : DEFAULT_SUBTITLE_STYLE.backdropOpacity,
    };
  } catch {
    return DEFAULT_SUBTITLE_STYLE;
  }
}

export function readSubtitleStyle(): SubtitleStyle {
  return { ...subtitleStyleStore.getState() };
}

export function writeSubtitleStyle(style: SubtitleStyle): void {
  try {
    localStorage.setItem(SUB_STYLE_KEY, JSON.stringify(style));
  } catch {
    // Ignore storage refusal.
  }
  subtitleStyleStore.reload();
}

// Created here, below DEFAULT_SUBTITLE_STYLE, because each reads storage at once.
const playerPrefsStore = createStorageMirror(parsePlayerPrefs, [PREFS_KEY]);
const subtitleStyleStore = createStorageMirror(parseSubtitleStyle, [SUB_STYLE_KEY]);

/** Read storage again. Only tests need this: they swap localStorage between cases. */
export function reloadPlayerPrefs(): void {
  playerPrefsStore.reload();
  subtitleStyleStore.reload();
}

// -------------------------------------------------- 3-tier subtitle memory

export type SavedSubChoice =
  | { mode: "off" }
  | { mode: "track"; trackId?: number; language: string | null; label: string };

const SUB_FILE_PREFIX = "aureole.sub.file.";
const SUB_SHOW_PREFIX = "aureole.sub.show.";
const SUB_GLOBAL_KEY = "aureole.sub.global";

function readSubKey(key: string): SavedSubChoice | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedSubChoice;
    if (parsed.mode === "off") return { mode: "off" };
    if (parsed.mode === "track" && typeof parsed.label === "string") return parsed;
    return null;
  } catch {
    return null;
  }
}

function writeSubKey(key: string, choice: SavedSubChoice): void {
  try {
    localStorage.setItem(key, JSON.stringify(choice));
  } catch {
    // Ignore storage refusal.
  }
}

/** Save the viewer's subtitle choice across file, show (when watching a series), and global levels. */
export function rememberSubtitleChoice(
  movieId: MediaId,
  showKey: string | null,
  track: SubtitleTrackResponse | null,
): void {
  const fileChoice: SavedSubChoice = track
    ? { mode: "track", trackId: track.track_id, language: track.language, label: track.label }
    : { mode: "off" };
  const sharedChoice: SavedSubChoice = track
    ? { mode: "track", language: track.language, label: track.label }
    : { mode: "off" };

  writeSubKey(`${SUB_FILE_PREFIX}${movieId}`, fileChoice);
  if (showKey) writeSubKey(`${SUB_SHOW_PREFIX}${showKey}`, sharedChoice);
  writeSubKey(SUB_GLOBAL_KEY, sharedChoice);
}

function norm(s: string | null | undefined): string {
  return (s ?? "").trim().toLowerCase();
}

function matchTrack(tracks: readonly SubtitleTrackResponse[], pref: SavedSubChoice): SubtitleTrackResponse | null {
  if (pref.mode === "off") return null;
  const wantLang = norm(pref.language);
  const wantLabel = norm(pref.label);
  // Adding a sidecar can reassign the same numeric ID to a different language.
  if (pref.trackId !== undefined) {
    const exact = tracks.find((t) => t.track_id === pref.trackId);
    if (exact && (!wantLang || norm(exact.language) === wantLang) && (!wantLabel || norm(exact.label) === wantLabel)) {
      return exact;
    }
  }
  if (wantLang && wantLabel) {
    const both = tracks.find((t) => norm(t.language) === wantLang && norm(t.label) === wantLabel);
    if (both) return both;
  }
  if (wantLang) {
    // Match exact code or 2/3-letter prefix (e.g. "vi" / "vie", "en" / "eng").
    const byLang = tracks.find((t) => {
      const code = norm(t.language);
      return code === wantLang || (code.length >= 2 && wantLang.length >= 2 && code.slice(0, 2) === wantLang.slice(0, 2));
    });
    if (byLang) return byLang;
  }
  if (wantLabel) {
    const byLabel = tracks.find((t) => norm(t.label) === wantLabel || norm(t.label).includes(wantLabel));
    if (byLabel) return byLabel;
  }
  return null;
}

/**
 * Resolve which subtitle track should be active when opening a file:
 * 1. Explicit per-file choice (including explicit Off)
 * 2. Server-saved progress subtitle_track for this file
 * 3. Per-show preference (remembers your choice when moving to the next episode!)
 * 4. Account-level subtitle_language or global localStorage preference
 */
export function resolveInitialSubtitleTrack(
  tracks: readonly SubtitleTrackResponse[],
  movieId: MediaId,
  showKey: string | null,
  serverSavedTrackId: number | null,
  accountSubtitleLanguage: string | null,
): number | null {
  if (tracks.length === 0) return null;

  const filePref = readSubKey(`${SUB_FILE_PREFIX}${movieId}`);
  if (filePref) {
    return matchTrack(tracks, filePref)?.track_id ?? null;
  }

  if (serverSavedTrackId !== null) {
    const serverTrack = tracks.find((t) => t.track_id === serverSavedTrackId);
    if (serverTrack) return serverTrack.track_id;
  }

  if (showKey) {
    const showPref = readSubKey(`${SUB_SHOW_PREFIX}${showKey}`);
    if (showPref) {
      return matchTrack(tracks, showPref)?.track_id ?? null;
    }
  }

  const globalPref = readSubKey(SUB_GLOBAL_KEY);
  if (globalPref) {
    return matchTrack(tracks, globalPref)?.track_id ?? null;
  }

  if (accountSubtitleLanguage) {
    return (
      matchTrack(tracks, { mode: "track", language: accountSubtitleLanguage, label: accountSubtitleLanguage })
        ?.track_id ?? null
    );
  }

  return null;
}
