import assert from "node:assert/strict";
import { test } from "node:test";
import { isRemuxTimeBuffered, startGapNudgeTarget } from "./bufferBounds.ts";

test("isRemuxTimeBuffered rejects unbuffered edges so seek-back never wedges in void", () => {
  const ranges = [[4288.24, 4298.17]] as const;
  // Strictly inside buffer with headroom: safe local seek.
  assert.equal(isRemuxTimeBuffered(ranges, 4290.0), true);
  // Slightly BEFORE buffered.start(0) (e.g. -0.15 s): must return false so FFmpeg restarts!
  assert.equal(isRemuxTimeBuffered(ranges, 4288.10), false);
  // Slightly AFTER buffered.end(0) (e.g. +0.10 s): must return false!
  assert.equal(isRemuxTimeBuffered(ranges, 4298.27), false);
  // At the very end of the buffer with < 0.25 s left (mid-movie): must return false!
  assert.equal(isRemuxTimeBuffered(ranges, 4298.10, 5600), false);
  // Near true end of the movie: allowed.
  assert.equal(isRemuxTimeBuffered(ranges, 5599.9, 5600), false);
  assert.equal(isRemuxTimeBuffered([[5590, 5600]], 5599.9, 5600), true);
});

test("startGapNudgeTarget nudges past an audio-before-video gap on mid-movie seeks (sn !== 0)", () => {
  // Mid-movie seek (sn = 1072, Despicable Me 4 at 4288s): video starts at 4288.242, playhead at 4288.14.
  const midMovie = startGapNudgeTarget([[4288.242, 4298.17]], 4288.14, 1072);
  assert.ok(midMovie !== null && Math.abs(midMovie - 4288.252) < 0.005);

  // Start-of-movie seek (sn = 0): still nudges over initial gap.
  const atStart = startGapNudgeTarget([[0.5, 8.0]], 0, 0);
  assert.ok(atStart !== null && Math.abs(atStart - 0.51) < 0.005);

  // Far gap (> 15 s away): never nudges blindly.
  assert.equal(startGapNudgeTarget([[4320, 4330]], 4288, 1072), null);
  // Already inside buffer: no nudge.
  assert.equal(startGapNudgeTarget([[4288.242, 4298.17]], 4289.2, 1072), null);
});
