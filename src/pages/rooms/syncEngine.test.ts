import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ClockOffsetEstimator,
  computeLeadCompensatedTarget,
  projectTargetPosition,
  SEEK_COOLDOWN_MS,
  SEEK_IN_FLIGHT_TIMEOUT_MS,
  STEADY_CONFIRM_MS,
  STEADY_SEEK_COOLDOWN_MS,
  SyncController,
  type SyncDecision,
  type SyncPlaybackState,
} from "./syncEngine.ts";

function makeState(overrides: Partial<SyncPlaybackState> = {}): SyncPlaybackState {
  return {
    media_id: "movie-1",
    position_secs: 100,
    paused: false,
    playback_rate: 1,
    updated_at_ms: 10_000,
    seq: 1,
    ...overrides,
  };
}

describe("ClockOffsetEstimator (NTP lowest-RTT filter)", () => {
  it("picks the lowest-RTT sample and ignores a 900ms jitter spike", () => {
    const estimator = new ClockOffsetEstimator();
    // Clean sample: RTT = 20ms, true offset = +500ms (server is 500ms ahead of client)
    assert.equal(estimator.recordSample(1_000, 1_510, 1_020), true);
    assert.equal(estimator.offsetMs(), 500);
    assert.equal(estimator.rttMs(), 20);

    // Asymmetric 900ms jitter spike (response delayed by 880ms -> naive offset would be +60ms)
    assert.equal(estimator.recordSample(2_000, 2_510, 2_900), true);
    assert.equal(estimator.sampleCount(), 2);
    // Lowest-RTT sample (20ms) still dominates!
    assert.equal(estimator.offsetMs(), 500);
    assert.equal(estimator.rttMs(), 20);
    assert.equal(estimator.estimatedServerNow(3_000), 3_500);
  });

  it("rejects invalid samples (negative RTT, >10s RTT, non-finite)", () => {
    const estimator = new ClockOffsetEstimator();
    assert.equal(estimator.recordSample(1_000, 1_500, 999), false);
    assert.equal(estimator.recordSample(1_000, 1_500, 12_000), false);
    assert.equal(estimator.recordSample(Number.NaN, 1_500, 1_020), false);
    assert.equal(estimator.sampleCount(), 0);
    assert.equal(estimator.rttMs(), null);
  });

  it("evicts old samples beyond sliding window of 7", () => {
    const estimator = new ClockOffsetEstimator();
    // Oldest sample has 10ms RTT, offset +100
    estimator.recordSample(0, 105, 10);
    // Push 7 newer samples with 40ms RTT, offset +200
    for (let i = 1; i <= 7; i += 1) {
      estimator.recordSample(i * 1_000, i * 1_000 + 220, i * 1_000 + 40);
    }
    assert.equal(estimator.sampleCount(), 7);
    assert.equal(estimator.rttMs(), 40);
    assert.equal(estimator.offsetMs(), 200);
  });

  it("uses coarse seed until first real NTP sample arrives", () => {
    const estimator = new ClockOffsetEstimator();
    estimator.seedFromServerTime(5_500, 5_000);
    assert.equal(estimator.offsetMs(), 500);
    assert.equal(estimator.rttMs(), null);

    estimator.recordSample(6_000, 6_410, 6_020);
    assert.equal(estimator.offsetMs(), 400);
    assert.equal(estimator.rttMs(), 20);
  });
});

describe("projectTargetPosition", () => {
  it("stays stationary when paused regardless of elapsed time", () => {
    const state = makeState({ paused: true, position_secs: 42.5, updated_at_ms: 10_000 });
    assert.equal(projectTargetPosition(state, 50_000), 42.5);
  });

  it("projects forward accurately with positive and negative clock skew", () => {
    const state = makeState({ paused: false, position_secs: 100, updated_at_ms: 10_000, playback_rate: 1 });
    // Server 2.5s ahead of updated_at_ms
    assert.equal(projectTargetPosition(state, 12_500), 102.5);

    // Negative skew: serverNowMs earlier than updated_at_ms clamps elapsed to 0
    assert.equal(projectTargetPosition(state, 9_500), 100);

    // Non-1.0 playback rate
    const fast = makeState({ paused: false, position_secs: 100, updated_at_ms: 10_000, playback_rate: 1.5 });
    assert.equal(projectTargetPosition(fast, 12_000), 103);
  });
});

describe("computeLeadCompensatedTarget", () => {
  it("adds RTT/2 capped at 350ms and clamps to media duration", () => {
    assert.equal(computeLeadCompensatedTarget(100, 200), 100.1);
    assert.equal(computeLeadCompensatedTarget(100, 2_000), 100.35);
    assert.equal(computeLeadCompensatedTarget(100, 200, 100.05), 100.05);
    assert.equal(computeLeadCompensatedTarget(100, null), 100);
  });
});

describe("SyncController drift tiers & hysteresis", () => {
  it("does nothing inside <0.25s micro-drift deadzone", () => {
    const estimator = new ClockOffsetEstimator();
    estimator.recordSample(10_000, 10_010, 10_020); // offset 0, rtt 20ms
    const ctrl = new SyncController();
    ctrl.reset(makeState({ position_secs: 100, updated_at_ms: 10_000 }));

    const decision = ctrl.evaluateDrift(
      { currentTime: 99.82, paused: false, readyState: 4, playbackRate: 1, duration: 3600 },
      10_000,
      estimator,
    );
    assert.equal(decision.action, "none");
  });

  it("nudges rate to 1.05/0.95 for 0.6s drift, 1.12/0.88 for 1.8s unbuffered drift, and restores 1.0 at <0.08s", () => {
    const estimator = new ClockOffsetEstimator();
    estimator.recordSample(10_000, 10_010, 10_020); // offset 0
    const ctrl = new SyncController();
    ctrl.reset(makeState({ position_secs: 100, updated_at_ms: 10_000 }));

    // Behind by 0.6s -> 1.05x
    const behindGentle = ctrl.evaluateDrift(
      { currentTime: 99.4, paused: false, readyState: 4, playbackRate: 1, duration: 3600 },
      10_000,
      estimator,
    );
    assert.equal(behindGentle.action, "rate");
    assert.equal(behindGentle.playbackRate, 1.05);
    assert.equal(ctrl.getIsRateAdjusting(), true);

    // Still at 0.15s drift (between 0.08s hysteresis and 0.25s deadzone) -> keeps catching up!
    const hysteresisHold = ctrl.evaluateDrift(
      { currentTime: 99.85, paused: false, readyState: 4, playbackRate: 1.05, duration: 3600 },
      10_000,
      estimator,
    );
    assert.equal(hysteresisHold.action, "none");
    assert.equal(ctrl.getIsRateAdjusting(), true);

    // Caught up to 0.05s (< 0.08s) -> restores 1.0x!
    const restored = ctrl.evaluateDrift(
      { currentTime: 99.95, paused: false, readyState: 4, playbackRate: 1.05, duration: 3600 },
      10_000,
      estimator,
    );
    assert.equal(restored.action, "rate");
    assert.equal(restored.playbackRate, 1);
    assert.equal(ctrl.getIsRateAdjusting(), false);

    // Ahead by 0.6s -> 0.95x
    const aheadGentle = ctrl.evaluateDrift(
      { currentTime: 100.6, paused: false, readyState: 4, playbackRate: 1, duration: 3600 },
      10_000,
      estimator,
    );
    assert.equal(aheadGentle.action, "rate");
    assert.equal(aheadGentle.playbackRate, 0.95);

    // Behind by 1.8s (unbuffered) -> 1.12x
    const behindFast = ctrl.evaluateDrift(
      { currentTime: 98.2, paused: false, readyState: 4, playbackRate: 0.95, duration: 3600 },
      10_000,
      estimator,
    );
    assert.equal(behindFast.action, "rate");
    assert.equal(behindFast.playbackRate, 1.12);

    // Ahead by 1.8s (unbuffered) -> 0.88x
    const aheadFast = ctrl.evaluateDrift(
      { currentTime: 101.8, paused: false, readyState: 4, playbackRate: 1.12, duration: 3600 },
      10_000,
      estimator,
    );
    assert.equal(aheadFast.action, "rate");
    assert.equal(aheadFast.playbackRate, 0.88);
  });

  it("snaps immediately inside MSE buffer for >1.0s drift when target is already buffered with headroom", () => {
    const estimator = new ClockOffsetEstimator();
    estimator.recordSample(10_000, 10_010, 10_020); // offset 0, rtt 20ms -> lead 0.01s
    const ctrl = new SyncController();
    ctrl.reset(makeState({ position_secs: 100, updated_at_ms: 10_000 }));

    // 1.6s behind, and [95..110] is already in MSE RAM -> instant seek instead of 14s rate crawl!
    const snap = ctrl.evaluateDrift(
      {
        currentTime: 98.4,
        paused: false,
        readyState: 4,
        playbackRate: 1,
        duration: 3600,
        bufferedRanges: [[95, 110]],
      },
      10_000,
      estimator,
    );
    assert.equal(snap.action, "seek");
    assert.equal(snap.reason, "buffered_drift_seek");
    assert.ok(Math.abs((snap.targetSecs ?? 0) - 100.01) < 0.01);
  });

  it("smoothly slows down instead of seeking backwards when guest is 1.0s..2.5s ahead in buffer", () => {
    const estimator = new ClockOffsetEstimator();
    estimator.recordSample(10_000, 10_010, 10_020);
    const ctrl = new SyncController();
    ctrl.reset(makeState({ position_secs: 100, updated_at_ms: 10_000 }));

    // 1.6s ahead while [95..110] is buffered: must NOT seek backwards and replay the segment.
    const decision = ctrl.evaluateDrift(
      {
        currentTime: 101.6,
        paused: false,
        readyState: 4,
        playbackRate: 1,
        duration: 3600,
        bufferedRanges: [[95, 110]],
      },
      10_000,
      estimator,
    );
    assert.equal(decision.action, "rate");
    assert.equal(decision.reason, "drift_rate");
    assert.ok((decision.playbackRate ?? 1) < 1);
  });

  it("hard-seeks with RTT lead compensation for >2.5s drift and enforces 2500ms seek cooldown", () => {
    const estimator = new ClockOffsetEstimator();
    // RTT = 200ms -> lead = +0.1s, offset = 0
    estimator.recordSample(10_000, 10_100, 10_200);
    const ctrl = new SyncController();
    ctrl.reset(makeState({ position_secs: 100, updated_at_ms: 10_000 }));

    // Drift = +5s -> hard seek to 100 + 0.1 = 100.1
    const firstSeek = ctrl.evaluateDrift(
      { currentTime: 95, paused: false, readyState: 4, playbackRate: 1, duration: 3600 },
      10_000,
      estimator,
    );
    assert.equal(firstSeek.action, "seek");
    assert.ok(Math.abs((firstSeek.targetSecs ?? 0) - 100.1) < 0.001);

    // 1000ms later, still far behind while HLS loads -> blocked by seek cooldown
    const blocked = ctrl.evaluateDrift(
      { currentTime: 95, paused: false, readyState: 4, playbackRate: 1, duration: 3600 },
      11_000,
      estimator,
    );
    assert.equal(blocked.action, "none");
    assert.equal(blocked.reason, "seek_cooldown");

    // After SEEK_COOLDOWN_MS (2500ms) -> allowed again
    const secondSeek = ctrl.evaluateDrift(
      { currentTime: 95, paused: false, readyState: 4, playbackRate: 1, duration: 3600 },
      10_000 + SEEK_COOLDOWN_MS,
      estimator,
    );
    assert.equal(secondSeek.action, "seek");
  });

  it("never triggers drift seeks or rate nudges while buffering (readyState < 3), but still pauses when room is paused", () => {
    const estimator = new ClockOffsetEstimator();
    estimator.recordSample(10_000, 10_010, 10_020);
    const ctrl = new SyncController();
    ctrl.reset(makeState({ position_secs: 120, updated_at_ms: 10_000, paused: false }));

    // Buffering 20s behind while playing -> DO NOT seek!
    const buffering = ctrl.evaluateDrift(
      { currentTime: 100, paused: false, readyState: 2, playbackRate: 1, duration: 3600 },
      10_000,
      estimator,
    );
    assert.equal(buffering.action, "none");
    assert.equal(buffering.reason, "buffering");

    // Room pauses while client is still buffering -> MUST pause!
    const pauseDecision = ctrl.onServerSync(
      makeState({ position_secs: 120, updated_at_ms: 10_500, paused: true, seq: 2 }),
      "pause",
      10_500,
      estimator,
      { currentTime: 100, paused: false, readyState: 2, playbackRate: 1, duration: 3600 },
    );
    assert.equal(pauseDecision.action, "pause");
    assert.equal(pauseDecision.paused, true);
  });

  it("rejects stale seq and resets cleanly on reconnect snapshot", () => {
    const estimator = new ClockOffsetEstimator();
    const ctrl = new SyncController();
    ctrl.reset(makeState({ seq: 5, position_secs: 50, updated_at_ms: 10_000 }));

    const stale = ctrl.onServerSync(
      makeState({ seq: 4, position_secs: 10, updated_at_ms: 10_000, paused: true }),
      "pause",
      10_100,
      estimator,
    );
    assert.equal(stale.action, "none");
    assert.equal(stale.reason, "stale_seq");
    assert.equal(ctrl.getLastAppliedSeq(), 5);

    // Reconnect snapshot with lower seq resets baseline cleanly
    ctrl.reset(makeState({ seq: 2, position_secs: 20, updated_at_ms: 20_000 }));
    assert.equal(ctrl.getLastAppliedSeq(), 2);
    const fresh = ctrl.onServerSync(
      makeState({ seq: 3, position_secs: 30, updated_at_ms: 21_000, paused: true }),
      "pause",
      21_000,
      estimator,
    );
    assert.equal(fresh.action, "pause");
    assert.equal(ctrl.getLastAppliedSeq(), 3);
  });

  it("suppresses local emit echo immediately after a remote action and resumes after window", () => {
    const ctrl = new SyncController();
    assert.equal(ctrl.shouldSuppressLocalEmit(10_000), false);
    ctrl.markRemoteAction(10_000, 700);
    assert.equal(ctrl.shouldSuppressLocalEmit(10_000), true);
    assert.equal(ctrl.shouldSuppressLocalEmit(10_699), true);
    assert.equal(ctrl.shouldSuppressLocalEmit(10_700), false);
  });

  it("applies explicit remote seek immediately even inside drift seek cooldown", () => {
    const estimator = new ClockOffsetEstimator();
    estimator.recordSample(10_000, 10_010, 10_020);
    const ctrl = new SyncController();
    ctrl.reset(makeState({ seq: 1, position_secs: 100, updated_at_ms: 10_000 }));

    // Trigger a drift seek at t=10_000
    const first = ctrl.evaluateDrift(
      { currentTime: 90, paused: false, readyState: 4, playbackRate: 1, duration: 3600 },
      10_000,
      estimator,
    );
    assert.equal(first.action, "seek");

    // 500ms later, host explicitly seeks to 300s -> must apply immediately!
    const remoteSeek = ctrl.onServerSync(
      makeState({ seq: 2, position_secs: 300, updated_at_ms: 10_500, paused: false }),
      "seek",
      10_500,
      estimator,
      { currentTime: 100, paused: false, readyState: 4, playbackRate: 1, duration: 3600 },
    );
    assert.equal(remoteSeek.action, "seek");
    assert.ok(Math.abs((remoteSeek.targetSecs ?? 0) - 300.01) < 0.01);
  });

  it("resumes paused client into playing room with needsSeek when drift > 2.5s", () => {
    const estimator = new ClockOffsetEstimator();
    estimator.recordSample(10_000, 10_050, 10_100); // rtt=100ms, offset=0
    const ctrl = new SyncController();
    ctrl.reset(makeState({ seq: 1, position_secs: 200, updated_at_ms: 10_000, paused: false }));

    const playWithSeek = ctrl.evaluateDrift(
      { currentTime: 180, paused: true, readyState: 4, playbackRate: 1, duration: 3600 },
      10_000,
      estimator,
    );
    assert.equal(playWithSeek.action, "play");
    assert.equal(playWithSeek.needsSeek, true);
    assert.ok(Math.abs((playWithSeek.targetSecs ?? 0) - 200.05) < 0.01);
  });

  it("prevents seek-loop death spirals during slow 4s remux seeks and starts cooldown AFTER completion", () => {
    const estimator = new ClockOffsetEstimator();
    estimator.recordSample(10_000, 10_010, 10_020); // offset = 0, rtt = 20ms
    const ctrl = new SyncController();
    ctrl.reset(makeState({ seq: 1, position_secs: 100, updated_at_ms: 10_000, paused: false }));

    // t=10_000: client is 10s behind -> triggers initial hard seek
    const first = ctrl.evaluateDrift(
      { currentTime: 90, paused: false, readyState: 4, playbackRate: 1, duration: 3600 },
      10_000,
      estimator,
    );
    assert.equal(first.action, "seek");
    ctrl.markSeekStart(10_000);
    assert.equal(ctrl.isSeekInFlight(10_000), true);

    // t+1s, t+2s, t+3s, t+4s while FFmpeg remux is still starting -> NEVER fires overlapping hard seeks!
    for (const dt of [1_000, 2_000, 3_000, 4_000]) {
      const duringSeek = ctrl.evaluateDrift(
        { currentTime: 90, paused: false, readyState: 4, playbackRate: 1, duration: 3600 },
        10_000 + dt,
        estimator,
      );
      assert.equal(duringSeek.action, "none", `expected no overlapping seek at t+${dt}ms`);
      assert.equal(duringSeek.reason, "seeking");
    }

    // t+4s: slow remux finishes; cooldown starts NOW (at 14_000), NOT at 10_000!
    ctrl.markSeekComplete(14_000);
    assert.equal(ctrl.isSeekInFlight(14_000), false);

    // t=15_000 (1s after completion, 5s after start) -> still protected by 2.5s post-completion cooldown!
    const after1s = ctrl.evaluateDrift(
      { currentTime: 100, paused: false, readyState: 4, playbackRate: 1, duration: 3600 },
      15_000,
      estimator,
    );
    assert.equal(after1s.action, "none");
    assert.equal(after1s.reason, "seek_cooldown");

    // t=16_499 (2499ms after completion) -> still in cooldown
    const justBefore = ctrl.evaluateDrift(
      { currentTime: 100, paused: false, readyState: 4, playbackRate: 1, duration: 3600 },
      14_000 + SEEK_COOLDOWN_MS - 1,
      estimator,
    );
    assert.equal(justBefore.action, "none");
    assert.equal(justBefore.reason, "seek_cooldown");

    // t=16_500 (2500ms after completion) -> cooldown expired; may seek if still >2.5s behind
    const afterCooldown = ctrl.evaluateDrift(
      { currentTime: 100, paused: false, readyState: 4, playbackRate: 1, duration: 3600 },
      14_000 + SEEK_COOLDOWN_MS,
      estimator,
    );
    assert.equal(afterCooldown.action, "seek");
  });

  it("auto-clears stuck seekInFlight via 12s safety valve so sync never wedges permanently", () => {
    const estimator = new ClockOffsetEstimator();
    estimator.recordSample(10_000, 10_010, 10_020);
    const ctrl = new SyncController();
    ctrl.reset(makeState({ seq: 1, position_secs: 100, updated_at_ms: 10_000, paused: false }));

    ctrl.markSeekStart(10_000);
    // At exactly 12_000ms elapsed -> still treated as in-flight
    const atBoundary = ctrl.evaluateDrift(
      { currentTime: 80, paused: false, readyState: 4, playbackRate: 1, duration: 3600 },
      10_000 + SEEK_IN_FLIGHT_TIMEOUT_MS,
      estimator,
    );
    assert.equal(atBoundary.action, "none");
    assert.equal(atBoundary.reason, "seeking");

    // At 12_001ms elapsed -> safety valve clears seekInFlight and allows recovery seek!
    const recovered = ctrl.evaluateDrift(
      { currentTime: 80, paused: false, readyState: 4, playbackRate: 1, duration: 3600 },
      10_000 + SEEK_IN_FLIGHT_TIMEOUT_MS + 1,
      estimator,
    );
    assert.equal(recovered.action, "seek");
    assert.equal(ctrl.isSeekInFlight(), false);
  });

  it("leaves the host alone for small drift but makes it catch up after a big stall, while still enforcing pause/play", () => {
    const estimator = new ClockOffsetEstimator();
    estimator.recordSample(10_000, 10_010, 10_020);
    const ctrl = new SyncController();
    ctrl.reset(makeState({ seq: 1, position_secs: 100, updated_at_ms: 10_000, paused: false }));

    // Host stalled locally and is 8s behind the room clock: it catches up instead of
    // dragging everyone back with its next heartbeat.
    const hostBigDrift = ctrl.evaluateDrift(
      { currentTime: 92, paused: false, readyState: 4, playbackRate: 1, duration: 3600 },
      10_000,
      estimator,
      "drift",
      { isHost: true },
    );
    assert.equal(hostBigDrift.action, "seek");
    assert.equal(ctrl.isHostCatchingUp(), true);
    ctrl.reset(makeState({ seq: 1, position_secs: 100, updated_at_ms: 10_000, paused: false }));

    // Host is 1.2s behind -> MUST NOT rate-nudge!
    const hostSmallDrift = ctrl.evaluateDrift(
      { currentTime: 98.8, paused: false, readyState: 4, playbackRate: 1, duration: 3600 },
      10_000,
      estimator,
      "drift",
      { isHost: true },
    );
    assert.equal(hostSmallDrift.action, "none");

    // Host was previously a guest with 1.04x rate before transfer_host -> restores 1.0x cleanly
    const hostRateRestore = ctrl.evaluateDrift(
      { currentTime: 98.8, paused: false, readyState: 4, playbackRate: 1.04, duration: 3600 },
      10_000,
      estimator,
      "drift",
      { isHost: true },
    );
    assert.equal(hostRateRestore.action, "rate");
    assert.equal(hostRateRestore.playbackRate, 1);

    // Room paused by guest with control while host is still playing -> host MUST pause!
    ctrl.acceptAuthoritative(makeState({ seq: 2, position_secs: 105, updated_at_ms: 15_000, paused: true }));
    const hostPause = ctrl.evaluateDrift(
      { currentTime: 105, paused: false, readyState: 4, playbackRate: 1, duration: 3600 },
      15_000,
      estimator,
      "drift",
      { isHost: true },
    );
    assert.equal(hostPause.action, "pause");
  });

  it("still pauses a seeking or buffering client immediately when the room pauses", () => {
    const estimator = new ClockOffsetEstimator();
    estimator.recordSample(10_000, 10_010, 10_020);
    const ctrl = new SyncController();
    ctrl.reset(makeState({ seq: 1, position_secs: 100, updated_at_ms: 10_000, paused: false }));

    // Client has an active seek in flight and video is playing
    ctrl.markSeekStart(10_000);
    const pauseDuringSeek = ctrl.onServerSync(
      makeState({ seq: 2, position_secs: 101, updated_at_ms: 11_000, paused: true }),
      "pause",
      11_000,
      estimator,
      { currentTime: 95, paused: false, readyState: 2, playbackRate: 1, duration: 3600, seeking: true },
    );
    assert.equal(pauseDuringSeek.action, "pause");
    assert.equal(pauseDuringSeek.paused, true);

    // Once video is paused while still seeking, do not trigger another seek on top
    const holdWhilePausedSeeking = ctrl.evaluateDrift(
      { currentTime: 95, paused: true, readyState: 2, playbackRate: 1, duration: 3600, seeking: true },
      11_200,
      estimator,
    );
    assert.equal(holdWhilePausedSeeking.action, "none");
    assert.equal(holdWhilePausedSeeking.reason, "seeking");
  });

  it("un-wedges a paused seeking video when the room is playing instead of freezing forever", () => {
    const estimator = new ClockOffsetEstimator();
    estimator.recordSample(10_000, 10_010, 10_020);
    const ctrl = new SyncController();
    ctrl.reset(makeState({ seq: 2, position_secs: 4386.84, updated_at_ms: 10_000, paused: false }));

    const unwedge = ctrl.evaluateDrift(
      {
        currentTime: 4386.84,
        paused: true,
        readyState: 1,
        playbackRate: 1,
        duration: 5600,
        seeking: true,
      },
      11_000,
      estimator,
      "drift",
      { isHost: true },
    );
    assert.equal(unwedge.action, "play");
    assert.equal(unwedge.needsSeek, false);
  });
});

describe("movie-night journeys", () => {
  const estimator = () => {
    const e = new ClockOffsetEstimator();
    e.recordSample(10_000, 10_010, 10_020);
    return e;
  };
  const video = (overrides: Partial<import("./syncEngine.ts").VideoSnapshot> = {}) => ({
    currentTime: 100,
    paused: false,
    readyState: 4,
    playbackRate: 1,
    duration: 1_400,
    ...overrides,
  });

  it("never restarts a finished title, for host or guest (#1)", () => {
    const est = estimator();
    for (const isHost of [false, true]) {
      const ctrl = new SyncController();
      // The room clock says 1401s (just past the end); the video has ended.
      ctrl.reset(makeState({ position_secs: 1_391, updated_at_ms: 0, paused: false }));
      const decision = ctrl.evaluateDrift(
        video({ currentTime: 1_400, paused: true, ended: true }),
        10_000,
        est,
        "drift",
        { isHost },
      );
      assert.notEqual(decision.action, "play", `isHost=${isHost} must not play() an ended video`);
      assert.equal(decision.action, "none");
      assert.equal(decision.reason, "ended");
    }
  });

  it("jumps an ended video back into the title when the room seeks back (#1)", () => {
    const ctrl = new SyncController();
    ctrl.reset(makeState({ position_secs: 600, updated_at_ms: 10_000, paused: false }));
    const decision = ctrl.evaluateDrift(
      video({ currentTime: 1_400, paused: true, ended: true }),
      10_000,
      estimator(),
    );
    assert.equal(decision.action, "play");
    assert.equal(decision.needsSeek, true);
    assert.ok(Math.abs((decision.targetSecs ?? 0) - 600) < 1);
  });

  it("stops projecting the room clock at the title's reported length (#1)", () => {
    const state = makeState({ position_secs: 1_390, updated_at_ms: 0, paused: false, duration_secs: 1_400 });
    assert.equal(projectTargetPosition(state, 60_000), 1_400);
    assert.equal(projectTargetPosition({ ...state, duration_secs: null }, 60_000), 1_450);
  });

  it("makes a host back from the background catch up before its heartbeats count again (#3, #11)", () => {
    const est = estimator();
    const ctrl = new SyncController();
    ctrl.reset(makeState({ position_secs: 100, updated_at_ms: 10_000, paused: false }));

    // Back from the lock screen: the host's video sat paused at 40s for a minute.
    const back = ctrl.evaluateDrift(
      video({ currentTime: 40, paused: true }),
      70_000,
      est,
      "drift",
      { isHost: true },
    );
    assert.equal(back.action, "play");
    assert.equal(back.needsSeek, true, "the host must seek to the room, not resume at its stale spot");
    assert.equal(ctrl.isHostCatchingUp(), true);

    // Still 1.3s behind: keeps following (no heartbeat yet).
    ctrl.markSeekComplete(70_500);
    ctrl.evaluateDrift(video({ currentTime: 158.7 }), 70_000, est, "drift", { isHost: true });
    assert.equal(ctrl.isHostCatchingUp(), true);

    // Within 1s and playing: the host is the clock again.
    const synced = ctrl.evaluateDrift(video({ currentTime: 159.6 }), 70_000, est, "drift", { isHost: true });
    assert.equal(ctrl.isHostCatchingUp(), false);
    assert.equal(synced.action, "none");
  });

  it("stops a catching-up host when the room pauses (#11)", () => {
    const ctrl = new SyncController();
    ctrl.reset(makeState({ position_secs: 100, updated_at_ms: 10_000, paused: false }));
    ctrl.evaluateDrift(video({ currentTime: 90 }), 10_000, estimator(), "drift", { isHost: true });
    assert.equal(ctrl.isHostCatchingUp(), true);
    ctrl.acceptAuthoritative(makeState({ seq: 2, position_secs: 100, updated_at_ms: 11_000, paused: true }));
    ctrl.evaluateDrift(video({ currentTime: 100, paused: true }), 11_000, estimator(), "drift", { isHost: true });
    assert.equal(ctrl.isHostCatchingUp(), false);
  });
});


describe("steady sync (iPhone Safari: never touch the speed)", () => {
  const playing = (currentTime: number, playbackRate = 1) => ({
    currentTime,
    paused: false,
    readyState: 4,
    playbackRate,
    duration: 3600,
    bufferedRanges: [[90, 130]] as Array<[number, number]>,
  });

  it("leaves sub-second drift alone and jumps once a 1.8s drift has lasted 1.5s", () => {
    const estimator = new ClockOffsetEstimator();
    estimator.recordSample(10_000, 10_010, 10_020); // offset 0, rtt 20ms -> lead 0.01s
    const ctrl = new SyncController({ steady: true });
    ctrl.reset(makeState({ position_secs: 100, updated_at_ms: 10_000 }));

    // 0.6s behind: the default controller would play at 1.05x. Steady leaves it.
    assert.equal(ctrl.evaluateDrift(playing(99.4), 10_000, estimator).action, "none");

    // 1.8s behind (1.12x by default, a buffered snap too): steady waits for it to last.
    const t0 = 20_000;
    const at = (ms: number) => playing(100 + (ms - 10_000) / 1000 - 1.8);
    const early = ctrl.evaluateDrift(at(t0), t0, estimator);
    assert.equal(early.action, "none");
    assert.equal(early.reason, "drift_confirming");
    assert.equal(ctrl.evaluateDrift(at(t0 + 1_000), t0 + 1_000, estimator).action, "none");
    const jump = ctrl.evaluateDrift(at(t0 + STEADY_CONFIRM_MS), t0 + STEADY_CONFIRM_MS, estimator);
    assert.equal(jump.action, "seek");
    assert.equal(jump.reason, "steady_drift_seek");
    assert.equal(jump.playbackRate, 1);
    assert.ok(Math.abs((jump.targetSecs ?? 0) - (100 + (t0 + STEADY_CONFIRM_MS - 10_000) / 1000 + 0.01)) < 0.001);
  });

  it("puts a leftover catch-up speed back to the room's and never sets another", () => {
    const estimator = new ClockOffsetEstimator();
    estimator.recordSample(10_000, 10_010, 10_020);
    const ctrl = new SyncController({ steady: true });
    ctrl.reset(makeState({ position_secs: 100, updated_at_ms: 10_000 }));
    const restore = ctrl.evaluateDrift(playing(98.2, 1.12), 10_000, estimator);
    assert.equal(restore.action, "rate");
    assert.equal(restore.playbackRate, 1);
    for (const drift of [0.3, 0.6, 0.9, 1.2, 1.8, 2.4, -0.6, -1.8, 5]) {
      const d = ctrl.evaluateDrift(playing(100 - drift), 10_000, estimator);
      assert.notEqual(d.action, "rate", `drift ${drift}s must not change the speed`);
    }
  });

  it("ignores a reading that crosses the tolerance for under 1.5s", () => {
    const estimator = new ClockOffsetEstimator();
    estimator.recordSample(10_000, 10_010, 10_020);
    const ctrl = new SyncController({ steady: true });
    ctrl.reset(makeState({ position_secs: 100, updated_at_ms: 10_000 }));
    const pos = (ms: number, off: number) => playing(100 + (ms - 10_000) / 1000 - off);
    for (let ms = 10_000; ms < 20_000; ms += 500) {
      // Every third reading spikes to 1.1s behind, the others sit at 0.2s.
      const off = (ms / 500) % 3 === 0 ? 1.1 : 0.2;
      const d = ctrl.evaluateDrift(pos(ms, off), ms, estimator);
      assert.equal(d.action, "none", `spike at ${ms}ms must not jump`);
    }
  });

  it("jumps at most once per 8s, counted from when the last jump landed, and aims ahead by its lag", () => {
    const estimator = new ClockOffsetEstimator();
    estimator.recordSample(10_000, 10_010, 10_020);
    const ctrl = new SyncController({ steady: true });
    ctrl.reset(makeState({ position_secs: 100, updated_at_ms: 10_000 }));
    const behind = (ms: number, off: number) => playing(100 + (ms - 10_000) / 1000 - off);

    ctrl.evaluateDrift(behind(10_000, 2), 10_000, estimator);
    const first = ctrl.evaluateDrift(behind(11_500, 2), 11_500, estimator);
    assert.equal(first.action, "seek");
    ctrl.markSeekStart(11_500);
    ctrl.markSeekComplete(12_100); // this phone's jump took 0.6s

    // Landed 0.9s behind (it played on while decoding): still past tolerance, but cooling down.
    for (let ms = 12_500; ms < 12_100 + STEADY_SEEK_COOLDOWN_MS; ms += 500) {
      assert.equal(ctrl.evaluateDrift(behind(ms, 0.9), ms, estimator).action, "none", `${ms}ms`);
    }
    const second = ctrl.evaluateDrift(behind(20_100, 0.9), 20_100, estimator);
    assert.equal(second.action, "seek");
    // Aims 0.6s (the measured lag) + 0.01s (RTT lead) past the room's position.
    assert.ok(Math.abs((second.targetSecs ?? 0) - (100 + 10.1 + 0.61)) < 0.001, String(second.targetSecs));
  });

  it("still follows a host's seek right away", () => {
    const estimator = new ClockOffsetEstimator();
    estimator.recordSample(10_000, 10_010, 10_020);
    const ctrl = new SyncController({ steady: true });
    ctrl.reset(makeState({ position_secs: 100, updated_at_ms: 10_000, seq: 1 }));
    const d = ctrl.onServerSync(
      makeState({ position_secs: 600, updated_at_ms: 10_000, seq: 2 }),
      "seek",
      10_000,
      estimator,
      playing(100),
    );
    assert.equal(d.action, "seek");
    assert.ok(Math.abs((d.targetSecs ?? 0) - 600.01) < 0.001);
  });

  /**
   * Ten minutes on a phone: readings jitter by up to ±0.35s, the phone's clock runs 0.3% slow,
   * a jump takes 0.5s during which it does not advance, and it plays at whatever speed it is told.
   */
  function simulatePhone(ctrl: SyncController) {
    const estimator = new ClockOffsetEstimator();
    estimator.recordSample(10_000, 10_010, 10_020);
    ctrl.reset(makeState({ position_secs: 100, updated_at_ms: 10_000 }));
    let seed = 7;
    const noise = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return (seed / 2_147_483_648 - 0.5) * 0.7;
    };
    let pos = 100;
    let rate = 1;
    let seekingUntil = -1;
    let seekTarget = 0;
    let rateChanges = 0;
    let seeks = 0;
    let worst = 0;
    for (let ms = 10_000; ms <= 610_000; ms += 500) {
      if (seekingUntil >= 0 && ms >= seekingUntil) {
        pos = seekTarget;
        seekingUntil = -1;
        ctrl.markSeekComplete(ms);
      } else if (seekingUntil < 0) {
        pos += 0.5 * 0.997 * rate;
      }
      const room = 100 + (ms - 10_000) / 1000;
      if (ms > 70_000) worst = Math.max(worst, Math.abs(room - pos));
      if (seekingUntil >= 0) continue;
      const d: SyncDecision = ctrl.evaluateDrift(
        { currentTime: pos + noise(), paused: false, readyState: 4, playbackRate: rate, duration: 3600, bufferedRanges: [[pos - 10, pos + 15]] },
        ms,
        estimator,
      );
      if (d.playbackRate !== undefined && Math.abs(d.playbackRate - rate) > 0.001) {
        rate = d.playbackRate;
        rateChanges += 1;
      }
      if (d.action === "seek" && d.targetSecs !== undefined) {
        seeks += 1;
        seekTarget = d.targetSecs;
        seekingUntil = ms + 500;
        ctrl.markSeekStart(ms);
      }
    }
    return { rateChanges, seeks, worst };
  }

  it("keeps a jittery, slow-clocked phone in sync for 10 minutes without one speed change", () => {
    const steady = simulatePhone(new SyncController({ steady: true }));
    assert.equal(steady.rateChanges, 0);
    assert.ok(steady.seeks >= 1 && steady.seeks <= 4, `seeks: ${steady.seeks}`);
    assert.ok(steady.worst < 1.2, `worst drift after the first minute: ${steady.worst.toFixed(2)}s`);

    // The default controller, on the same phone, keeps switching speed: what stuttered.
    const nudging = simulatePhone(new SyncController());
    assert.ok(nudging.rateChanges > 40, `default speed changes: ${nudging.rateChanges}`);
  });
});
