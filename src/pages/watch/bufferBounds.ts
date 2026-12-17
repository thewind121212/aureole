export type TimeRange = readonly [number, number];

/**
 * Whether `time` is strictly inside one of `ranges` with safe headroom so a
 * Remux seek can snap locally without risking an unbuffered-void freeze.
 */
export function isRemuxTimeBuffered(
  ranges: ReadonlyArray<TimeRange>,
  time: number,
  duration?: number,
): boolean {
  const hasDuration = duration !== undefined && Number.isFinite(duration) && duration > 0;
  for (const [start, end] of ranges) {
    const atMovieEnd = hasDuration && end >= duration - 0.1;
    const minStart = start + 0.05;
    const maxEnd = atMovieEnd ? end : end - 0.25;
    if (time >= minStart && time <= maxEnd) {
      return true;
    }
  }
  return false;
}

/**
 * Returns the nudged video timestamp if `currentTime` sits in a small start gap
 * before the first buffered video frame (both at `sn === 0` and after mid-movie
 * seeks where audio starts slightly before the first video keyframe), or `null`.
 */
export function startGapNudgeTarget(
  ranges: ReadonlyArray<TimeRange>,
  currentTime: number,
  _fragSn: number,
): number | null {
  if (ranges.length === 0) return null;
  const firstStart = ranges[0]![0];
  const gap = firstStart - currentTime;
  if (gap > 0.02 && gap < 15) {
    return firstStart + 0.01;
  }
  return null;
}
