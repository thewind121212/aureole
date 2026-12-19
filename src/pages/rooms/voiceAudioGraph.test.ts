import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AUTO_DUCK_FACTOR,
  AUTO_DUCK_RELEASE_MS,
  computeDuckedVolume,
  initialAutoDuckState,
  SILENT_VOICE,
  stepAutoDuck,
  stepVoiceActivity,
  VOICE_POLL_MS,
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

describe("who is talking, from the incoming voice", () => {
  const hear = (levels: number[], from = SILENT_VOICE) => {
    const seen: boolean[] = [];
    let state = from;
    for (const level of levels) {
      state = stepVoiceActivity(state, level);
      seen.push(state.speaking);
    }
    return { state, seen };
  };
  const times = (count: number, level: number) => Array.from({ length: count }, () => level);

  it("notices a quiet voice within 150 ms", () => {
    const { seen } = hear([...times(60, -100), ...times(3, -40)]);
    assert.equal(seen.slice(0, 60).includes(true), false);
    const readings = seen.slice(60).indexOf(true) + 1;
    assert.ok(readings > 0 && readings * VOICE_POLL_MS <= 150);
  });

  it("bridges short gaps between words, then stops", () => {
    const talking = hear([...times(60, -100), ...times(5, -30)]).state;
    assert.equal(hear(times(5, -100), talking).state.speaking, true);
    assert.equal(hear(times(8, -100), talking).state.speaking, false);
  });

  it("ignores a single click and faint background sound", () => {
    assert.equal(hear([...times(60, -100), -15, ...times(10, -100)]).seen.includes(true), false);
    assert.equal(hear(times(100, -50)).seen.includes(true), false);
  });

  it("stops treating a steady hum as a voice, but still hears speech over it", () => {
    const hum = hear(times(80, -40)).state;
    assert.equal(hum.speaking, false);
    assert.equal(hear(times(3, -25), hum).state.speaking, true);
  });

  it("keeps hearing someone who talks without a break", () => {
    const speech = Array.from({ length: 400 }, (_, i) => -30 + 8 * Math.sin(i / 2));
    assert.equal(hear(speech).seen.slice(2).includes(false), false);
  });
});
