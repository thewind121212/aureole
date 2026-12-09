import type { LiveChannel, LiveProgramme } from "@/api";

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** 1700000000 -> "05:13", in the viewer's own time zone. */
export function timeOfDay(unixSecs: number): string {
  return timeFormat.format(new Date(unixSecs * 1000));
}

/** "20:00 – 21:00" */
export function timeRange(programme: LiveProgramme): string {
  return `${timeOfDay(programme.start)} – ${timeOfDay(programme.stop)}`;
}

/** How far through the programme `now` is, from 0 to 1. */
export function programmeProgress(programme: LiveProgramme, now: number): number {
  const length = programme.stop - programme.start;
  if (length <= 0) return 0;
  return Math.min(1, Math.max(0, (now - programme.start) / length));
}

/** "12 min left", "1 h 5 min left" */
export function timeLeft(programme: LiveProgramme, now: number): string {
  const mins = Math.max(1, Math.ceil((programme.stop - now) / 60));
  if (mins < 60) return `${mins} min left`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h} h left` : `${h} h ${m} min left`;
}

/** What is on at `now`, given the guide's now and next when it was loaded. */
export function onAirAt(channel: LiveChannel, now: number): { now: LiveProgramme | null; next: LiveProgramme | null } {
  const { now: current, next } = channel;
  if (current && now < current.stop) return { now: current, next };
  // The loaded "now" has ended; the loaded "next" may be on by now.
  if (next && next.start <= now && now < next.stop) return { now: next, next: null };
  return { now: null, next: next && next.start > now ? next : null };
}

export interface ChannelGroup {
  name: string;
  count: number;
}

/** Groups in the order the channel list first names them. */
export function channelGroups(channels: readonly LiveChannel[]): ChannelGroup[] {
  const counts = new Map<string, number>();
  for (const channel of channels) {
    const name = channel.group || "Other";
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].map(([name, count]) => ({ name, count }));
}

export function groupOf(channel: LiveChannel): string {
  return channel.group || "Other";
}

/** Lower case without Vietnamese marks, so "thoi su" finds "Thời sự". */
export function foldText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase();
}

/** Matches the channel's number, name, group or what is on now. */
export function matchesSearch(channel: LiveChannel, query: string): boolean {
  const wanted = foldText(query.trim());
  if (!wanted) return true;
  if (/^\d+$/.test(wanted)) return String(channel.number).startsWith(wanted);
  const haystack = foldText([channel.name, channel.group, channel.now?.title ?? ""].join(" "));
  return wanted.split(/\s+/).every((word) => haystack.includes(word));
}

/** The channel `step` places away in the list, wrapping around the ends. */
export function channelAfter(channels: readonly LiveChannel[], id: string, step: number): LiveChannel | null {
  if (channels.length === 0) return null;
  const index = channels.findIndex((channel) => channel.id === id);
  if (index < 0) return channels[0] ?? null;
  const target = (index + step + channels.length * Math.abs(step)) % channels.length;
  return channels[target] ?? null;
}

const LAST_CHANNEL_KEY = "aureole.live.last";

export function rememberChannel(id: string): void {
  try {
    localStorage.setItem(LAST_CHANNEL_KEY, id);
  } catch {
    // Private mode or a full store: the Live TV page just shows no shortcut.
  }
}

export function lastChannel(): string | null {
  try {
    return localStorage.getItem(LAST_CHANNEL_KEY);
  } catch {
    return null;
  }
}
