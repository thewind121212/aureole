import assert from "node:assert/strict";
import { test } from "node:test";
import { canReportReady, canResumeAfterSeek, shouldSendHostHeartbeat, startDelayMs, updateStartupMs } from "./roomStart.ts";
import { ClockOffsetEstimator, SyncController } from "./syncEngine.ts";

const video = { paused: true, readyState: 3, currentTime: 70, playbackRate: 1, bufferedRanges: [[69, 71]] as const };

test("ready needs a paused, decoded frame at the target with forward buffer", () => {
  assert.equal(canReportReady(video, 70), true);
  assert.equal(canReportReady({ ...video, seeking: true }, 70), false);
  assert.equal(canReportReady({ ...video, paused: false }, 70), false);
  // Chrome leaves a paused 4K HEVC seek pending at HAVE_METADATA until play():
  // ready once the data is buffered half a second ahead of the playhead.
  assert.equal(canReportReady({ ...video, readyState: 2 }, 70), true);
  assert.equal(canReportReady({ ...video, readyState: 1 }, 70), true);
  assert.equal(canReportReady({ ...video, readyState: 1, bufferedRanges: [[69, 70.3]] }, 70), false);
  assert.equal(canReportReady({ ...video, readyState: 1, bufferedRanges: [[70.2, 75]] }, 70), false);
  assert.equal(canReportReady({ ...video, readyState: 0 }, 70), false);
  assert.equal(canReportReady(video, 71), false);
  assert.equal(canReportReady({ ...video, bufferedRanges: [[68, 70.04]] }, 70), false);
  assert.equal(canReportReady({ ...video, bufferedRanges: [[68, 70.12]] }, 70), true);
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

test("host heartbeat skips hidden tabs, recent foreground returns, lagged clocks and occluded slow decode", () => {
  const base = {
    hidden: false,
    sinceVisibleMs: 10_000,
    posSecs: 104,
    expectedSecs: 104,
    rate: 1,
    nowMs: 14_000,
    prev: { posSecs: 100, nowMs: 10_000 },
  };
  assert.equal(shouldSendHostHeartbeat(base), true);
  assert.equal(shouldSendHostHeartbeat({ ...base, hidden: true }), false);
  assert.equal(shouldSendHostHeartbeat({ ...base, sinceVisibleMs: 500 }), false);
  assert.equal(shouldSendHostHeartbeat({ ...base, posSecs: 102.9 }), false);
  // Another app on top throttled decode: only 3.0 s played over 4.0 s wall time (75% < 80%).
  assert.equal(shouldSendHostHeartbeat({ ...base, posSecs: 103.0, expectedSecs: 103.5 }), false);
  // First tick (no prev yet) is allowed when on time.
  assert.equal(shouldSendHostHeartbeat({ ...base, prev: null }), true);
});

test("canResumeAfterSeek wakes a paused 4K HEVC decoder sitting at readyState 2 (HAVE_CURRENT_DATA)", () => {
  assert.equal(canResumeAfterSeek({ paused: true, seeking: false, readyState: 2 }, false), true);
  assert.equal(canResumeAfterSeek({ paused: true, seeking: false, readyState: 3 }, false), true);
  assert.equal(canResumeAfterSeek({ paused: true, seeking: false, readyState: 1 }, false), false);
  assert.equal(canResumeAfterSeek({ paused: true, seeking: true, readyState: 2 }, false), false);
  assert.equal(canResumeAfterSeek({ paused: true, seeking: false, readyState: 2 }, true), false);
  assert.equal(canResumeAfterSeek({ paused: false, seeking: false, readyState: 2 }, false), false);
});
