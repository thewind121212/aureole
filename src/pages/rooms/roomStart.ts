import type { VideoSnapshot } from "./syncEngine";

export function canReportReady(video: VideoSnapshot, target: number): boolean {
  if (!video.paused || video.seeking || video.readyState < 3 || Math.abs(video.currentTime - target) > 0.25) {
    return false;
  }
  const until = Math.min(video.currentTime + 0.25, video.duration ?? Infinity);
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
