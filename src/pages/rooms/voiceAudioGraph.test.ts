import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AUTO_DUCK_FACTOR,
  AUTO_DUCK_RELEASE_MS,
  computeDuckedVolume,
  initialAutoDuckState,
  stepAutoDuck,
} from "./voiceAudioGraph.ts";

describe("voiceAudioGraph auto-duck state machine", () => {
  it("ducks immediately when remote speaker becomes active and holds 650ms after silence", () => {
    let state = initialAutoDuckState();

    // Idle while silent.
    let step = stepAutoDuck(state, { enabled: true, anyoneSpeaking: false, nowMs: 1_000 });
    assert.equal(step.state.active, false);
    assert.equal(step.scheduleReleaseInMs, null);

    // Someone speaks -> ducks immediately.
    step = stepAutoDuck(step.state, { enabled: true, anyoneSpeaking: true, nowMs: 1_200 });
    state = step.state;
    assert.equal(state.active, true);
    assert.equal(state.silenceSinceMs, null);
    assert.equal(step.scheduleReleaseInMs, null);

    // Speech pauses -> stays active and schedules 650ms release check.
    step = stepAutoDuck(state, { enabled: true, anyoneSpeaking: false, nowMs: 2_000 });
    state = step.state;
    assert.equal(state.active, true);
    assert.equal(state.silenceSinceMs, 2_000);
    assert.equal(step.scheduleReleaseInMs, AUTO_DUCK_RELEASE_MS);

    // At +400ms still silent -> remains ducked with 250ms remaining.
    step = stepAutoDuck(state, { enabled: true, anyoneSpeaking: false, nowMs: 2_400 });
    state = step.state;
    assert.equal(state.active, true);
    assert.equal(step.scheduleReleaseInMs, 250);

    // Another utterance at +500ms cancels the pending release hold.
    step = stepAutoDuck(state, { enabled: true, anyoneSpeaking: true, nowMs: 2_500 });
    state = step.state;
    assert.equal(state.active, true);
    assert.equal(state.silenceSinceMs, null);
    assert.equal(step.scheduleReleaseInMs, null);

    // Silence begins anew at 3_000ms and releases after >= 650ms.
    step = stepAutoDuck(state, { enabled: true, anyoneSpeaking: false, nowMs: 3_000 });
    state = step.state;
    assert.equal(state.active, true);
    assert.equal(step.scheduleReleaseInMs, 650);

    step = stepAutoDuck(state, { enabled: true, anyoneSpeaking: false, nowMs: 3_649 });
    assert.equal(step.state.active, true);
    assert.equal(step.scheduleReleaseInMs, 1);

    step = stepAutoDuck(state, { enabled: true, anyoneSpeaking: false, nowMs: 3_650 });
    assert.equal(step.state.active, false);
    assert.equal(step.state.silenceSinceMs, null);
    assert.equal(step.scheduleReleaseInMs, null);
  });

  it("releases immediately when auto-duck is disabled or on iOS", () => {
    const speaking = stepAutoDuck(initialAutoDuckState(), {
      enabled: true,
      anyoneSpeaking: true,
      nowMs: 500,
    }).state;
    assert.equal(speaking.active, true);

    const disabled = stepAutoDuck(speaking, {
      enabled: false,
      anyoneSpeaking: true,
      nowMs: 510,
    });
    assert.equal(disabled.state.active, false);
    assert.equal(disabled.scheduleReleaseInMs, null);
  });

  it("scales original video volume cleanly by 0.35 without overflowing 0..1", () => {
    assert.equal(computeDuckedVolume(1.0), AUTO_DUCK_FACTOR);
    assert.equal(computeDuckedVolume(0.8), 0.28);
    assert.equal(computeDuckedVolume(0), 0);
    assert.equal(computeDuckedVolume(2.0), AUTO_DUCK_FACTOR);
  });
});
