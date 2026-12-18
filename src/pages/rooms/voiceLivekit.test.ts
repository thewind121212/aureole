import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { VoiceParticipantState } from "../../api/types.ts";
import {
  classifyMicError,
  decideVoiceResume,
  decideWsReadyAction,
  nextPendingIntentOnJoinSend,
  nextPendingIntentOnLeaveSend,
  nextPendingIntentOnStateSend,
  parseParticipantIdentity,
  type PendingVoiceIntent,
  type WireVoiceState,
} from "./voiceLivekit.ts";

describe("voiceLivekit identity parsing", () => {
  it("parses valid member and negative guest identities", () => {
    assert.equal(parseParticipantIdentity("u:1"), 1);
    assert.equal(parseParticipantIdentity("u:42"), 42);
    assert.equal(parseParticipantIdentity("u:-7"), -7);
    assert.equal(parseParticipantIdentity("u:0"), 0);
  });

  it("rejects malformed identities strictly", () => {
    assert.equal(parseParticipantIdentity(""), null);
    assert.equal(parseParticipantIdentity("42"), null);
    assert.equal(parseParticipantIdentity("u:"), null);
    assert.equal(parseParticipantIdentity("u:abc"), null);
    assert.equal(parseParticipantIdentity("u:1.5"), null);
    assert.equal(parseParticipantIdentity("u: 4"), null);
    assert.equal(parseParticipantIdentity("u:9007199254740993123"), null);
  });
});

describe("voiceLivekit mic failure classification", () => {
  it("identifies insecure HTTP LAN contexts before missing mediaDevices", () => {
    assert.equal(
      classifyMicError(null, { isSecureContext: false, hasMediaDevices: false }),
      "insecure",
    );
    assert.equal(classifyMicError({ name: "SecurityError" }, { isSecureContext: true }), "insecure");
  });

  it("classifies denied, not found, and hardware failures accurately", () => {
    assert.equal(classifyMicError({ name: "NotAllowedError" }, { isSecureContext: true }), "denied");
    assert.equal(classifyMicError({ name: "NotFoundError" }, { isSecureContext: true }), "not_found");
    assert.equal(classifyMicError(null, { isSecureContext: true, hasMediaDevices: false }), "not_found");
    assert.equal(classifyMicError({ name: "NotReadableError" }, { isSecureContext: true }), "failed");
  });
});

describe("voiceLivekit resume decision logic", () => {
  const baseResume: VoiceParticipantState = {
    joined: true,
    muted: false,
    deafened: false,
    listen_only: false,
    host_muted: false,
  };

  it("tries publishing mic after F5 when user was speaking in VAD mode", () => {
    const decision = decideVoiceResume({
      resume: baseResume,
      serverCanPublish: true,
      isHost: false,
      isGuest: false,
      allowGuestMic: true,
      inputMode: "vad",
    });
    assert.deepEqual(decision, {
      canPublish: true,
      hostMuted: false,
      listenOnly: false,
      deafened: false,
      startMuted: false,
      tryEnableMic: true,
      selfMuted: false,
    });
  });

  it("keeps host_muted account user muted WITHOUT trapping in listenOnly across refresh", () => {
    const hostMutedVad = decideVoiceResume({
      resume: { ...baseResume, muted: false, host_muted: true },
      serverCanPublish: false,
      isHost: false,
      isGuest: false,
      allowGuestMic: true,
      inputMode: "vad",
    });
    assert.equal(hostMutedVad.hostMuted, true);
    assert.equal(hostMutedVad.canPublish, false);
    assert.equal(hostMutedVad.startMuted, true);
    assert.equal(hostMutedVad.tryEnableMic, false);
    assert.equal(hostMutedVad.selfMuted, true);
    assert.equal(hostMutedVad.listenOnly, false);

    const hostMutedPtt = decideVoiceResume({
      resume: { ...baseResume, muted: true, host_muted: true },
      serverCanPublish: false,
      isHost: false,
      isGuest: false,
      allowGuestMic: true,
      inputMode: "ptt",
    });
    assert.equal(hostMutedPtt.hostMuted, true);
    assert.equal(hostMutedPtt.listenOnly, false);
    assert.equal(hostMutedPtt.selfMuted, true);
  });

  it("enforces guest listen-only and preserves device listen_only", () => {
    const mutedResume = decideVoiceResume({
      resume: { ...baseResume, muted: true },
      serverCanPublish: true,
      isHost: false,
      isGuest: false,
      allowGuestMic: true,
      inputMode: "vad",
    });
    assert.equal(mutedResume.startMuted, true);
    assert.equal(mutedResume.tryEnableMic, false);
    assert.equal(mutedResume.selfMuted, true);
    assert.equal(mutedResume.listenOnly, false);

    const guestBlocked = decideVoiceResume({
      resume: baseResume,
      serverCanPublish: true,
      isHost: false,
      isGuest: true,
      allowGuestMic: false,
      inputMode: "vad",
    });
    assert.equal(guestBlocked.canPublish, false);
    assert.equal(guestBlocked.listenOnly, true);
    assert.equal(guestBlocked.tryEnableMic, false);
  });

  it("never opens hot mic on refresh in PTT mode, while allowing immediate Space PTT", () => {
    const ptt = decideVoiceResume({
      resume: { ...baseResume, muted: true },
      serverCanPublish: true,
      isHost: false,
      isGuest: false,
      allowGuestMic: true,
      inputMode: "ptt",
    });
    assert.equal(ptt.startMuted, true);
    assert.equal(ptt.tryEnableMic, false);
    assert.equal(ptt.selfMuted, false);
    assert.equal(ptt.listenOnly, false);
  });
});

describe("voiceLivekit WS pending voice intent & reconnect reconciliation", () => {
  const unmutedState: WireVoiceState = { muted: false, deafened: false, listen_only: false };
  const mutedState: WireVoiceState = { muted: true, deafened: false, listen_only: false };
  const resumeSnapshot: VoiceParticipantState = {
    joined: true,
    muted: false,
    deafened: false,
    listen_only: false,
    host_muted: false,
  };

  it("suppresses snapshot auto-rejoin and flushes leave when user left while WS was down", () => {
    let pending: PendingVoiceIntent = nextPendingIntentOnJoinSend(null, unmutedState, false);
    pending = nextPendingIntentOnLeaveSend(false);
    assert.deepEqual(pending, { type: "leave" });

    // Even if a state change slipped in afterwards, pending leave remains sticky.
    pending = nextPendingIntentOnStateSend(pending, mutedState, false);
    assert.deepEqual(pending, { type: "leave" });

    const action = decideWsReadyAction({
      pending,
      joinState: "idle",
      selfVoiceResume: resumeSnapshot,
      currentWireState: mutedState,
    });
    assert.deepEqual(action, { action: "send_leave" });
  });

  it("preserves pending join intent with latest mute state when edited offline", () => {
    let pending = nextPendingIntentOnJoinSend(null, unmutedState, false);
    pending = nextPendingIntentOnStateSend(pending, mutedState, false);
    assert.deepEqual(pending, { type: "join", state: mutedState });

    const action = decideWsReadyAction({
      pending,
      joinState: "joined",
      selfVoiceResume: null,
      currentWireState: mutedState,
    });
    assert.deepEqual(action, { action: "send_join", wireState: mutedState });
  });

  it("re-sends voice.join when WS reconnects while LiveKit is already joined", () => {
    const action = decideWsReadyAction({
      pending: null,
      joinState: "joined",
      selfVoiceResume: resumeSnapshot,
      currentWireState: mutedState,
    });
    assert.deepEqual(action, { action: "send_join", wireState: mutedState });
  });

  it("flushes pending state updates when WS opens cleanly", () => {
    const pending = nextPendingIntentOnStateSend(null, mutedState, false);
    const action = decideWsReadyAction({
      pending,
      joinState: "joined",
      selfVoiceResume: null,
      currentWireState: mutedState,
    });
    assert.deepEqual(action, { action: "send_state", wireState: mutedState });
  });

  it("starts resume only when idle with no pending leave", () => {
    const action = decideWsReadyAction({
      pending: null,
      joinState: "idle",
      selfVoiceResume: resumeSnapshot,
      currentWireState: mutedState,
    });
    assert.deepEqual(action, { action: "start_resume" });
  });
});
