import type { VideoSnapshot } from "./syncEngine";

export interface HostHeartbeatSample {
  hidden: boolean;
  sinceVisibleMs: number;
  posSecs: number;
  expectedSecs: number;
  rate: number;
  nowMs: number;
  prev?: { posSecs: number; nowMs: number } | null;
}

/**
 * Decides whether a host tab is healthy enough to anchor the room clock.
 * Rejects hidden tabs, tabs that just returned to foreground, players already
 * > 0.9 s off the room clock, and occluded windows whose video decoded slower
 * than 80% of real time since the previous tick.
 */
export function shouldSendHostHeartbeat(sample: HostHeartbeatSample): boolean {
  if (sample.hidden || sample.sinceVisibleMs < 2_000) return false;
  if (!Number.isFinite(sample.posSecs) || !Number.isFinite(sample.expectedSecs)) return false;
  if (Math.abs(sample.posSecs - sample.expectedSecs) > 0.9) return false;
  if (sample.prev) {
    const dtSecs = (sample.nowMs - sample.prev.nowMs) / 1000;
    const rate = sample.rate > 0 ? sample.rate : 1;
    if (dtSecs >= 1.5) {
      const advanced = sample.posSecs - sample.prev.posSecs;
      if (advanced < dtSecs * rate * 0.8) return false;
    }
  }
  return true;
}

export function canResumeAfterSeek(
  video: Pick<VideoSnapshot, "paused" | "seeking" | "readyState">,
  remuxSeeking: boolean,
): boolean {
  return video.paused && !video.seeking && !remuxSeeking && video.readyState >= 2;
}

/** Buffered ahead of the playhead before a viewer whose browser has not decoded the frame counts as ready. */
const AHEAD_UNDECODED_SECS = 0.5;

/**
 * Ready means the data for the target is in this browser: paused on the target with
 * enough buffered ahead. `seeking` must be our own remux restart only, never `video.seeking`.
 * Chrome does not decode 4K HEVC while paused: a seek made then stays pending (seeking,
 * HAVE_METADATA) with the data buffered, until play() completes it, so neither can be required.
 */
export function canReportReady(video: VideoSnapshot, target: number): boolean {
  if (!video.paused || video.seeking || video.readyState < 1 || Math.abs(video.currentTime - target) > 0.25) {
    return false;
  }
  const ahead = video.readyState >= 3 ? 0.1 : AHEAD_UNDECODED_SECS;
  const until = Math.min(video.currentTime + ahead, video.duration ?? Infinity);
  return video.bufferedRanges?.some(([start, end]) => start <= video.currentTime + 0.01 && end >= until - 0.01) ?? false;
}

export function startDelayMs(startAt: number, serverNow: number, startup: number): number {
  return Math.max(0, startAt - serverNow - startup);
}

export function updateStartupMs(previous: number, sample: number): number {
  if (!Number.isFinite(sample) || sample < 0 || sample > 400) return previous;
  return Math.round(0.75 * previous + 0.25 * Math.min(200, sample));
}

// Compare two timestamps from the performance clock. Ignore a still frame
// already queued by the seek and abandon samples interrupted by buffering.
export function measureStartup(video: HTMLVideoElement, record: (ms: number) => void): () => void {
  if (!video.requestVideoFrameCallback || document.hidden || video.seeking || video.readyState < 3) return () => {};
  const initial = video.currentTime;
  const before = performance.now();
  const cancel = () => {
    video.cancelVideoFrameCallback(frame);
    window.clearTimeout(timeout);
    for (const event of ["pause", "waiting", "seeking"]) video.removeEventListener(event, cancel);
    document.removeEventListener("visibilitychange", cancel);
  };
  const sample: VideoFrameRequestCallback = (_, metadata) => {
    if (metadata.mediaTime <= initial + 0.001) {
      frame = video.requestVideoFrameCallback(sample);
      return;
    }
    cancel();
    if (!video.paused && !video.seeking && !document.hidden) record(metadata.expectedDisplayTime - before);
  };
  let frame = video.requestVideoFrameCallback(sample);
  const timeout = window.setTimeout(cancel, 450);
  for (const event of ["pause", "waiting", "seeking"]) video.addEventListener(event, cancel);
  document.addEventListener("visibilitychange", cancel);
  return cancel;
}
