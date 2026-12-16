const pad = (n: number) => String(n).padStart(2, "0");

/** 7920 -> "2:12:00", 724 -> "12:04" */
export function formatClock(totalSecs: number): string {
  const secs = Math.max(0, Math.floor(totalSecs));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** 5450 -> "1h 30m", 300 -> "5m" */
export function formatDuration(totalSecs: number): string {
  const mins = Math.max(1, Math.round(totalSecs / 60));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

const units = ["B", "KB", "MB", "GB", "TB"] as const;

/** 22977116774 -> "21.4 GB" */
export function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 100 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

const shortDateFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const fullDateFormat = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" });

/** Calendar days from today (local time) until an ISO `YYYY-MM-DD` date; negative if already past. */
export function daysUntil(isoDate: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return null;
  const target = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

/** Relative release label for upcoming episodes: "Today", "In 1 day", "In 2 days", "In 1 week", ... */
export function formatReleaseCountdown(isoDate: string): string | null {
  const days = daysUntil(isoDate);
  if (days === null || days < 0) return null;
  if (days === 0) return "Releases today";
  if (days === 1) return "In 1 day";
  if (days < 7) return `In ${days} days`;
  if (days < 14) return "In 1 week";
  if (days < 28) return `In ${Math.round(days / 7)} weeks`;
  if (days < 60) return "In 1 month";
  return `In ${Math.round(days / 30)} months`;
}

/** Short release date label ("Dec 16" or "Jan 6, 2027" if another year). */
export function formatReleaseDate(isoDate: string, vi = false): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(date.getTime())) return null;
  if (vi) return date.toLocaleDateString("vi-VN");
  return date.getFullYear() === new Date().getFullYear() ? shortDateFormat.format(date) : fullDateFormat.format(date);
}
