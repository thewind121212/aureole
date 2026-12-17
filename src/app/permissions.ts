import type { MaxQuality, Permission, Permissions, UserResponse } from "@/api";

/** Every permission, in the order the admin page lists them. */
export const PERMISSIONS: readonly Permission[] = [
  "explore",
  "live_tv",
  "ai_search",
  "download",
  "holyarrs_request",
  "subtitle_translate",
  "subtitle_sync",
  "create_rooms",
  "room_guests",
  "friends",
  "see_watching",
  "refresh_library",
  "delete_media",
  "manage_rooms",
];

export const QUALITY_LIMITS: readonly MaxQuality[] = ["720p", "1080p", "original"];

/**
 * Whether `user` may use `permission`. Cosmetic: it decides what to show,
 * and the server refuses the rest with missing_permission.
 */
export function may(user: UserResponse | null | undefined, permission: Permission): boolean {
  if (!user) return false;
  if (user.role === "super_admin") return true;
  return user.permissions?.granted.includes(permission) ?? false;
}

/** The best picture `user` may stream. */
export function maxQualityOf(user: UserResponse | null | undefined): MaxQuality {
  if (user?.role === "super_admin") return "original";
  return user?.permissions?.max_quality ?? "1080p";
}

/** The tallest picture `max` allows. */
export function maxHeight(max: MaxQuality): number {
  if (max === "720p") return 720;
  if (max === "1080p") return 1080;
  return Number.POSITIVE_INFINITY;
}

/**
 * Whether the player offers quality preset `value` ("auto", "original" or a
 * ladder tier such as "1080p-8m") to an account limited to `max`. The
 * original file is offered only when it fits, as the server would otherwise
 * transcode it down anyway. `sourceHeight` is 0 while still unknown.
 */
export function offersQuality(value: string, max: MaxQuality, sourceHeight: number): boolean {
  const limit = maxHeight(max);
  if (limit === Number.POSITIVE_INFINITY || value === "auto") return true;
  if (value === "original") return sourceHeight > 0 && sourceHeight <= limit;
  const height = Number.parseInt(value, 10);
  return Number.isNaN(height) || height <= limit;
}

/**
 * A saved quality choice as an account limited to `max` keeps it: a ladder
 * tier past the limit becomes "auto", as the server would play it anyway.
 * "original" stays: it still plays the file as it is whenever that fits.
 */
export function qualityWithin<T extends string>(preset: T, max: MaxQuality): T | "auto" {
  if (preset === "auto" || preset === "original") return preset;
  return offersQuality(preset, max, 0) ? preset : "auto";
}

/**
 * Reads the server's x-permissions header: the picture limit, then the
 * granted names, separated by spaces. Null when it is not one.
 */
export function permissionsFromStamp(stamp: string): Permissions | null {
  const [max, ...granted] = stamp.trim().split(/\s+/);
  if (!QUALITY_LIMITS.includes(max as MaxQuality)) return null;
  return { max_quality: max as MaxQuality, granted: granted as Permission[] };
}

/** `permissions` with `permission` granted or taken away, in the admin page's order. */
export function withPermission(permissions: Permissions, permission: Permission, granted: boolean): Permissions {
  const set = new Set(permissions.granted);
  if (granted) set.add(permission);
  else set.delete(permission);
  return { ...permissions, granted: PERMISSIONS.filter((p) => set.has(p)) };
}

export function samePermissions(a: Permissions, b: Permissions): boolean {
  if (a.max_quality !== b.max_quality) return false;
  const granted = new Set(a.granted);
  return b.granted.length === granted.size && b.granted.every((p) => granted.has(p));
}
