/**
 * Hybrid browser storage for Watch Room Voice:
 * - `localStorage["aureole.voice.prefs"]`: global voice output/mic preferences.
 * - `localStorage["aureole.voice.peerPrefs"]`: per-account (`user_id > 0`) volume & mute map, LRU-capped at 100.
 * - `sessionStorage["aureole.voice.guestPeers.{room_id}"]`: per-guest (`user_id < 0`) volume & mute map scoped to one room.
 */

import type { UserId } from "../../api/types.ts";

export type VoiceInputMode = "vad" | "ptt";

export type StorageLike = Pick<Storage, "getItem" | "setItem">;

export const VOICE_PREFS_KEY = "aureole.voice.prefs";
export const VOICE_PEER_PREFS_KEY = "aureole.voice.peerPrefs";
export const VOICE_GUEST_PEERS_PREFIX = "aureole.voice.guestPeers.";
export const VOICE_MAX_GAIN = 1.5;
export const VOICE_MAX_PCT = 150;
export const MAX_STORED_ACCOUNT_PEERS = 100;
export const DEFAULT_MIC_ID = "default";

export interface VoicePrefs {
  /** Normalized master gain in `0..1.5` (`1.0` == `100%`). */
  volume: number;
  autoDuck: boolean;
  inputMode: VoiceInputMode;
  micDeviceId: string;
}

export interface PeerVoicePref {
  /** Normalized peer gain in `0..1.5` (`1.0` == `100%`). */
  volume: number;
  muted: boolean;
  /** Last access/update timestamp in Unix ms for LRU eviction. */
  t: number;
}

export function defaultVoicePrefs(): VoicePrefs {
  return {
    volume: 1.0,
    autoDuck: true,
    inputMode: "vad",
    micDeviceId: DEFAULT_MIC_ID,
  };
}

export function clampVoiceGain(value: unknown, fallback = 1.0): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(VOICE_MAX_GAIN, Math.max(0, value));
}

export function clampVoicePct(pct: unknown, fallback = 100): number {
  if (typeof pct !== "number" || !Number.isFinite(pct)) return fallback;
  return Math.min(VOICE_MAX_PCT, Math.max(0, Math.round(pct)));
}

export function pctToGain(pct: number): number {
  return clampVoiceGain(clampVoicePct(pct) / 100);
}

export function gainToPct(gain: number): number {
  return clampVoicePct(Math.round(clampVoiceGain(gain) * 100));
}

function defaultLocalStorage(): StorageLike | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function defaultSessionStorage(): StorageLike | null {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage : null;
  } catch {
    return null;
  }
}

function parseJsonObject(storage: StorageLike | null, key: string): Record<string, unknown> | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function writeJson(storage: StorageLike | null, key: string, value: unknown): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage refusal in private browsing or full quota.
  }
}

export function sanitizeVoicePrefs(raw: unknown): VoicePrefs {
  const def = defaultVoicePrefs();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return def;
  const obj = raw as Record<string, unknown>;
  const inputMode: VoiceInputMode = obj.inputMode === "ptt" || obj.inputMode === "vad" ? obj.inputMode : def.inputMode;
  const micDeviceId = typeof obj.micDeviceId === "string" && obj.micDeviceId.trim().length > 0
    ? obj.micDeviceId
    : def.micDeviceId;
  return {
    volume: clampVoiceGain(obj.volume, def.volume),
    autoDuck: typeof obj.autoDuck === "boolean" ? obj.autoDuck : def.autoDuck,
    inputMode,
    micDeviceId,
  };
}

export function readVoicePrefs(storage: StorageLike | null = defaultLocalStorage()): VoicePrefs {
  const parsed = parseJsonObject(storage, VOICE_PREFS_KEY);
  return parsed ? sanitizeVoicePrefs(parsed) : defaultVoicePrefs();
}

export function writeVoicePrefs(
  patch: Partial<VoicePrefs>,
  storage: StorageLike | null = defaultLocalStorage(),
): VoicePrefs {
  const current = readVoicePrefs(storage);
  const next = sanitizeVoicePrefs({ ...current, ...patch });
  writeJson(storage, VOICE_PREFS_KEY, next);
  return next;
}

function sanitizePeerEntry(raw: unknown): PeerVoicePref | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const t = typeof obj.t === "number" && Number.isFinite(obj.t) && obj.t >= 0 ? Math.floor(obj.t) : 0;
  return {
    volume: clampVoiceGain(obj.volume, 1.0),
    muted: typeof obj.muted === "boolean" ? obj.muted : false,
    t,
  };
}

function parsePeerMap(
  storage: StorageLike | null,
  key: string,
  acceptUserId: (id: number) => boolean,
): Record<number, PeerVoicePref> {
  const obj = parseJsonObject(storage, key);
  if (!obj) return {};
  const result: Record<number, PeerVoicePref> = {};
  for (const [k, rawVal] of Object.entries(obj)) {
    const id = Number(k);
    if (!Number.isInteger(id) || !acceptUserId(id)) continue;
    const entry = sanitizePeerEntry(rawVal);
    if (entry) result[id] = entry;
  }
  return result;
}

export function enforcePeerLruCap(
  map: Record<number, PeerVoicePref>,
  maxEntries = MAX_STORED_ACCOUNT_PEERS,
): Record<number, PeerVoicePref> {
  const entries = Object.entries(map);
  if (entries.length <= maxEntries) return { ...map };
  entries.sort((a, b) => a[1].t - b[1].t || Number(a[0]) - Number(b[0]));
  const kept = entries.slice(entries.length - maxEntries);
  const next: Record<number, PeerVoicePref> = {};
  for (const [id, pref] of kept) {
    next[Number(id)] = pref;
  }
  return next;
}

export function guestPeersStorageKey(roomId: string): string {
  return `${VOICE_GUEST_PEERS_PREFIX}${roomId}`;
}

export function readAccountPeerPrefs(
  local: StorageLike | null = defaultLocalStorage(),
): Record<number, PeerVoicePref> {
  return enforcePeerLruCap(parsePeerMap(local, VOICE_PEER_PREFS_KEY, (id) => id > 0));
}

export function readGuestPeerPrefs(
  roomId: string,
  session: StorageLike | null = defaultSessionStorage(),
): Record<number, PeerVoicePref> {
  if (!roomId) return {};
  return parsePeerMap(session, guestPeersStorageKey(roomId), (id) => id < 0);
}

/**
 * Reads saved per-peer volume/mute overrides across both account (`localStorage`, `user_id > 0`)
 * and room-scoped guest (`sessionStorage`, `user_id < 0`) stores.
 */
export function readPeerVoicePrefs(
  roomId: string,
  local: StorageLike | null = defaultLocalStorage(),
  session: StorageLike | null = defaultSessionStorage(),
): Record<number, PeerVoicePref> {
  return {
    ...readAccountPeerPrefs(local),
    ...readGuestPeerPrefs(roomId, session),
  };
}

export function writePeerVoicePref(
  userId: UserId,
  roomId: string,
  pref: { volume: number; muted: boolean },
  nowMs: number = Date.now(),
  local: StorageLike | null = defaultLocalStorage(),
  session: StorageLike | null = defaultSessionStorage(),
): PeerVoicePref {
  const entry: PeerVoicePref = {
    volume: clampVoiceGain(pref.volume, 1.0),
    muted: Boolean(pref.muted),
    t: Math.max(0, Math.floor(nowMs)),
  };
  if (userId > 0) {
    const map = readAccountPeerPrefs(local);
    map[userId] = entry;
    writeJson(local, VOICE_PEER_PREFS_KEY, enforcePeerLruCap(map, MAX_STORED_ACCOUNT_PEERS));
  } else if (userId < 0 && roomId) {
    const map = readGuestPeerPrefs(roomId, session);
    map[userId] = entry;
    writeJson(session, guestPeersStorageKey(roomId), enforcePeerLruCap(map, MAX_STORED_ACCOUNT_PEERS));
  }
  return entry;
}

export function resetPeerVoicePrefs(
  roomId: string,
  accountUserIds: readonly UserId[],
  local: StorageLike | null = defaultLocalStorage(),
  session: StorageLike | null = defaultSessionStorage(),
): void {
  if (accountUserIds.length > 0) {
    const map = readAccountPeerPrefs(local);
    let changed = false;
    for (const id of accountUserIds) {
      if (id > 0 && Object.hasOwn(map, id)) {
        delete map[id];
        changed = true;
      }
    }
    if (changed) {
      writeJson(local, VOICE_PEER_PREFS_KEY, map);
    }
  }
  if (roomId) {
    writeJson(session, guestPeersStorageKey(roomId), {});
  }
}
