import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { installMatchMedia, installStorage, MemoryStorage } from "../../test/fakeDom.ts";
import * as legacy from "./__legacy__/trailerPrefs.ts";
import * as current from "./trailerPrefs.ts";

// Every scenario runs on the old module and on the current one. Each must give the pinned
// answers, and the two must agree step by step, so the store changes nothing a caller sees.

type Prefs = typeof legacy & { reloadTrailerPrefs?: () => void };
type Op =
  | ["saveTrailerVolume", number]
  | ["saveTrailerMuted", boolean]
  | ["saveTrailerAutoplay", boolean];

const AUTOPLAY = "aureole.trailer.autoplay";
const VOLUME = "aureole.trailer.volume";
const MUTED = "aureole.trailer.muted";

interface Setup {
  seed?: Record<string, string>;
  reducedMotion?: boolean;
  /** "refused" also refuses reads, like storage blocked outright. */
  storage?: "ok" | "writes refused" | "refused";
}

function run(prefs: Prefs, setup: Setup, ops: Op[] = []) {
  const storage = installStorage(new MemoryStorage(setup.seed));
  installMatchMedia(setup.reducedMotion ?? false);
  storage.refuseReads = setup.storage === "refused";
  storage.refuseWrites = setup.storage === "refused" || setup.storage === "writes refused";
  prefs.reloadTrailerPrefs?.();
  let notified = 0;
  const stop = prefs.subscribeTrailerPrefs(() => {
    notified += 1;
  });
  const read = () => ({
    autoplay: prefs.autoplayTrailers(),
    volume: prefs.trailerVolume(),
    muted: prefs.trailerMuted(),
    notified,
  });
  const trace: Record<string, unknown>[] = [{ step: "start", ...read() }];
  for (const [name, value] of ops) {
    const result = name === "saveTrailerVolume"
      ? prefs.saveTrailerVolume(value)
      : name === "saveTrailerMuted"
        ? prefs.saveTrailerMuted(value)
        : prefs.saveTrailerAutoplay(value);
    storage.refuseReads = false;
    const stored = storage.snapshot();
    storage.refuseReads = setup.storage === "refused";
    trace.push({ step: `${name}(${value})`, result, ...read(), stored });
  }
  stop();
  return trace;
}

/** Runs on both modules, checks they agree, and returns the current module's trace. */
function both(setup: Setup, ops: Op[] = []) {
  const expected = run(legacy, setup, ops);
  const actual = run(current, setup, ops);
  assert.deepEqual(actual, expected);
  return actual;
}

const seeds: Record<string, Record<string, string>> = {
  empty: {},
  saved: { [AUTOPLAY]: "on", [VOLUME]: "0.35", [MUTED]: "off" },
  off: { [AUTOPLAY]: "off", [MUTED]: "on" },
  junk: { [AUTOPLAY]: "yes", [VOLUME]: "abc", [MUTED]: "1" },
  "volume above 1": { [VOLUME]: "1.5" },
  "negative volume": { [VOLUME]: "-0.1" },
  "volume zero": { [VOLUME]: "0" },
  "volume empty string": { [VOLUME]: "" },
};

const allOps: Op[] = [
  ["saveTrailerVolume", 0.456],
  ["saveTrailerVolume", 1.7],
  ["saveTrailerVolume", -1],
  ["saveTrailerVolume", Number.NaN],
  ["saveTrailerMuted", false],
  ["saveTrailerMuted", true],
  ["saveTrailerAutoplay", false],
  ["saveTrailerAutoplay", true],
];

describe("trailer preferences: reading", () => {
  it("falls back when nothing is saved: autoplay unless reduced motion, 70% volume, muted", () => {
    assert.deepEqual(both({ seed: {} })[0], { step: "start", autoplay: true, volume: 0.7, muted: true, notified: 0 });
    assert.equal(both({ seed: {}, reducedMotion: true })[0]!.autoplay, false);
  });

  it("reads saved values", () => {
    assert.deepEqual(both({ seed: seeds.saved })[0], { step: "start", autoplay: true, volume: 0.35, muted: false, notified: 0 });
    assert.deepEqual(both({ seed: seeds.off })[0], { step: "start", autoplay: false, volume: 0.7, muted: true, notified: 0 });
  });

  it("ignores values it does not understand", () => {
    assert.deepEqual(both({ seed: seeds.junk })[0], { step: "start", autoplay: true, volume: 0.7, muted: true, notified: 0 });
    assert.equal(both({ seed: seeds["volume above 1"] })[0]!.volume, 0.7);
    assert.equal(both({ seed: seeds["negative volume"] })[0]!.volume, 0.7);
  });

  it("reads a zero volume, and an empty string as zero", () => {
    assert.equal(both({ seed: seeds["volume zero"] })[0]!.volume, 0);
    assert.equal(both({ seed: seeds["volume empty string"] })[0]!.volume, 0);
  });

  it("uses the fallbacks when storage is blocked", () => {
    assert.deepEqual(both({ seed: seeds.saved, storage: "refused" })[0], {
      step: "start", autoplay: true, volume: 0.7, muted: true, notified: 0,
    });
  });

  it("asks about reduced motion each time, not once", () => {
    for (const prefs of [legacy, current] as Prefs[]) {
      installStorage(new MemoryStorage());
      installMatchMedia(false);
      prefs.reloadTrailerPrefs?.();
      assert.equal(prefs.autoplayTrailers(), true);
      installMatchMedia(true);
      assert.equal(prefs.autoplayTrailers(), false);
    }
  });

  it("agrees with the old module for every seed, with and without reduced motion", () => {
    for (const seed of Object.values(seeds)) {
      for (const reducedMotion of [false, true]) {
        for (const storage of ["ok", "refused"] as const) both({ seed, reducedMotion, storage });
      }
    }
  });
});

describe("trailer preferences: saving", () => {
  it("rounds the volume to hundredths and keeps it within 0..1", () => {
    const trace = both({ seed: {} }, allOps.slice(0, 3));
    assert.deepEqual(trace.map((t) => [t.step, t.volume]), [
      ["start", 0.7],
      ["saveTrailerVolume(0.456)", 0.46],
      ["saveTrailerVolume(1.7)", 1],
      ["saveTrailerVolume(-1)", 0],
    ]);
    assert.deepEqual(trace[1]!.stored, { [VOLUME]: "0.46" });
  });

  it("stores NaN as text but reads it back as the 70% fallback", () => {
    const trace = both({ seed: {} }, [["saveTrailerVolume", Number.NaN]]);
    assert.deepEqual(trace[1]!.stored, { [VOLUME]: "NaN" });
    assert.equal(trace[1]!.volume, 0.7);
  });

  it("tells listeners about volume and mute saves, but not autoplay saves", () => {
    const trace = both({ seed: {} }, [
      ["saveTrailerVolume", 0.5],
      ["saveTrailerMuted", false],
      ["saveTrailerAutoplay", false],
    ]);
    assert.deepEqual(trace.map((t) => t.notified), [0, 1, 2, 2]);
    assert.deepEqual(trace[3]!.stored, { [AUTOPLAY]: "off", [MUTED]: "off", [VOLUME]: "0.5" });
  });

  it("reports a refused save, keeps the old value, and still tells listeners", () => {
    const trace = both({ seed: seeds.saved, storage: "writes refused" }, [
      ["saveTrailerVolume", 0.9],
      ["saveTrailerMuted", true],
      ["saveTrailerAutoplay", false],
    ]);
    assert.deepEqual(trace.map((t) => [t.result, t.volume, t.muted, t.autoplay, t.notified]), [
      [undefined, 0.35, false, true, 0],
      [false, 0.35, false, true, 1],
      [false, 0.35, false, true, 2],
      [false, 0.35, false, true, 2],
    ]);
  });

  it("agrees with the old module for every seed and every kind of storage", () => {
    for (const seed of Object.values(seeds)) {
      for (const storage of ["ok", "writes refused", "refused"] as const) both({ seed, storage }, allOps);
    }
  });

  it("stops telling a listener once it unsubscribes", () => {
    for (const prefs of [legacy, current] as Prefs[]) {
      installStorage(new MemoryStorage());
      prefs.reloadTrailerPrefs?.();
      let calls = 0;
      const stop = prefs.subscribeTrailerPrefs(() => {
        calls += 1;
      });
      prefs.saveTrailerMuted(false);
      stop();
      prefs.saveTrailerMuted(true);
      assert.equal(calls, 1);
    }
  });
});
