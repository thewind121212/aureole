import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MemoryStorage } from "../../test/fakeDom.ts";
import {
  DEFAULT_MIC_ID,
  MAX_STORED_ACCOUNT_PEERS,
  VOICE_GUEST_PEERS_PREFIX,
  VOICE_PEER_PREFS_KEY,
  VOICE_PREFS_KEY,
  gainToPct,
  pctToGain,
  readAccountPeerPrefs,
  readGuestPeerPrefs,
  readPeerVoicePrefs,
  readVoicePrefs,
  resetPeerVoicePrefs,
  writePeerVoicePref,
  writeVoicePrefs,
} from "./voicePrefs.ts";

describe("voicePrefs global prefs", () => {
  it("returns defaults and clamps/validates corrupt values", () => {
    const local = new MemoryStorage({
      [VOICE_PREFS_KEY]: JSON.stringify({
        volume: 9.5,
        autoDuck: "yes",
        inputMode: "broken",
        micDeviceId: "   ",
      }),
    });
    assert.deepEqual(readVoicePrefs(local), {
      volume: 1.5,
      autoDuck: true,
      inputMode: "vad",
      micDeviceId: DEFAULT_MIC_ID,
    });

    const neg = new MemoryStorage({
      [VOICE_PREFS_KEY]: JSON.stringify({ volume: -0.4, autoDuck: false, inputMode: "ptt", micDeviceId: "mic-usb" }),
    });
    assert.deepEqual(readVoicePrefs(neg), {
      volume: 0,
      autoDuck: false,
      inputMode: "ptt",
      micDeviceId: "mic-usb",
    });

    assert.equal(pctToGain(150), 1.5);
    assert.equal(pctToGain(220), 1.5);
    assert.equal(pctToGain(-10), 0);
    assert.equal(gainToPct(1.35), 135);
  });

  it("tolerates throwing storage in private browsing mode", () => {
    const broken = new MemoryStorage();
    broken.refuseReads = true;
    broken.refuseWrites = true;

    assert.deepEqual(readVoicePrefs(broken), {
      volume: 1.0,
      autoDuck: true,
      inputMode: "vad",
      micDeviceId: DEFAULT_MIC_ID,
    });
    const written = writeVoicePrefs({ volume: 0.75, inputMode: "ptt" }, broken);
    assert.equal(written.volume, 0.75);
    assert.equal(written.inputMode, "ptt");
  });
});

describe("voicePrefs hybrid peer storage & LRU", () => {
  it("stores account peers in localStorage (LRU capped at 100) and guest peers scoped per room in sessionStorage", () => {
    const local = new MemoryStorage();
    const session = new MemoryStorage();

    // Seed 100 account peers at t = 1..100
    for (let id = 1; id <= MAX_STORED_ACCOUNT_PEERS; id += 1) {
      writePeerVoicePref(id, "roomA", { volume: 0.8, muted: false }, id, local, session);
    }
    assert.equal(Object.keys(readAccountPeerPrefs(local)).length, 100);

    // Writing a 101st account peer evicts the oldest timestamp (id=1, t=1).
    writePeerVoicePref(999, "roomA", { volume: 1.4, muted: true }, 500, local, session);
    const afterLru = readAccountPeerPrefs(local);
    assert.equal(Object.keys(afterLru).length, 100);
    assert.equal(afterLru[1], undefined);
    assert.deepEqual(afterLru[999], { volume: 1.4, muted: true, t: 500 });

    // Negative guest IDs go strictly to sessionStorage scoped by roomId and never enter localStorage.
    writePeerVoicePref(-1, "roomA", { volume: 0.5, muted: true }, 600, local, session);
    writePeerVoicePref(-1, "roomB", { volume: 1.2, muted: false }, 601, local, session);

    assert.equal(readAccountPeerPrefs(local)[-1], undefined);
    assert.deepEqual(readGuestPeerPrefs("roomA", session)[-1], { volume: 0.5, muted: true, t: 600 });
    assert.deepEqual(readGuestPeerPrefs("roomB", session)[-1], { volume: 1.2, muted: false, t: 601 });
    assert.ok(session.snapshot()[`${VOICE_GUEST_PEERS_PREFIX}roomA`]);
    assert.ok(session.snapshot()[`${VOICE_GUEST_PEERS_PREFIX}roomB`]);
    assert.equal(local.snapshot()[`${VOICE_GUEST_PEERS_PREFIX}roomA`], undefined);

    // Combined view for roomA merges account + roomA guest only.
    const combinedA = readPeerVoicePrefs("roomA", local, session);
    assert.equal(combinedA[999]?.volume, 1.4);
    assert.equal(combinedA[-1]?.volume, 0.5);
  });

  it("ignores wrong-sign IDs placed directly in storage and supports reset", () => {
    const local = new MemoryStorage({
      [VOICE_PEER_PREFS_KEY]: JSON.stringify({
        "-5": { volume: 0.3, muted: true, t: 10 },
        "7": { volume: 5.0, muted: false, t: 20 },
      }),
    });
    const session = new MemoryStorage({
      [`${VOICE_GUEST_PEERS_PREFIX}roomX`]: JSON.stringify({
        "7": { volume: 0.2, muted: true, t: 10 },
        "-3": { volume: -2, muted: true, t: 25 },
      }),
    });

    const accounts = readAccountPeerPrefs(local);
    assert.equal(accounts[-5], undefined);
    assert.deepEqual(accounts[7], { volume: 1.5, muted: false, t: 20 });

    const guests = readGuestPeerPrefs("roomX", session);
    assert.equal(guests[7], undefined);
    assert.deepEqual(guests[-3], { volume: 0, muted: true, t: 25 });

    resetPeerVoicePrefs("roomX", [7, -3], local, session);
    assert.equal(readAccountPeerPrefs(local)[7], undefined);
    assert.deepEqual(readGuestPeerPrefs("roomX", session), {});
  });
});
