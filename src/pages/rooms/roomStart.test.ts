import assert from "node:assert/strict";
import { test } from "node:test";
import { canReportReady, startDelayMs, updateStartupMs } from "./roomStart.ts";
import { ClockOffsetEstimator, SyncController } from "./syncEngine.ts";

const video = { paused: true, readyState: 3, currentTime: 70, playbackRate: 1, bufferedRanges: [[69, 71]] as const };

test("ready needs a paused, decoded frame at the target with forward buffer", () => {
  assert.equal(canReportReady(video, 70), true);
  assert.equal(canReportReady({ ...video, seeking: true }, 70), false);
  assert.equal(canReportReady({ ...video, paused: false }, 70), false);
  assert.equal(canReportReady({ ...video, readyState: 2 }, 70), false);
  assert.equal(canReportReady(video, 71), false);
  assert.equal(canReportReady({ ...video, bufferedRanges: [[68, 70.04]] }, 70), false);
  assert.equal(canReportReady({ ...video, bufferedRanges: [[68, 70.04]], duration: 70.04 }, 70), true);
});

test("a scheduled play uses device startup once and late arrivals start immediately", () => {
  assert.equal(startDelayMs(1200, 1000, 40), 160);
  assert.equal(startDelayMs(1200, 1300, 40), 0);
  assert.equal(updateStartupMs(40, 80), 50);
  assert.equal(updateStartupMs(40, 1000), 40);
  assert.equal(updateStartupMs(40, -5), 40);
});

test("drift recovery cannot restart a video before its scheduled start", () => {
  const sync = new SyncController();
  const clock = new ClockOffsetEstimator();
  sync.acceptAuthoritative({ media_id: "a", position_secs: 70, paused: false, playback_rate: 1, updated_at_ms: 2000, start_at_ms: 2000, seq: 2 });
  assert.equal(sync.evaluateDrift(video, 1900, clock, "drift").action, "none");
  assert.equal(sync.evaluateDrift(video, 2000, clock, "drift").action, "play");
});
