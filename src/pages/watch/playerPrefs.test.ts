import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { installStorage, MemoryStorage } from "../../test/fakeDom.ts";
import * as legacy from "./__legacy__/playerPrefs.ts";
import * as current from "./playerPrefs.ts";
import type { PlayerPrefs, SubtitleStyle } from "./playerPrefs.ts";

// Every scenario runs on the old module and on the current one: the answers and the
// bytes left in storage must match. Equal bytes also mean a rollback to the old code
// reads what the new code saved exactly as before.

type Prefs = typeof legacy & { reloadPlayerPrefs?: () => void };
type Op = ["writePlayerPrefs", unknown] | ["writeSubtitleStyle", unknown];

const PREFS = "aureole.player.prefs";
const STYLE = "aureole.subtitle.style";

function run(prefs: Prefs, seed: Record<string, string>, ops: Op[], storageMode: "ok" | "writes refused" | "refused") {
  const storage = installStorage(new MemoryStorage(seed));
  storage.refuseReads = storageMode === "refused";
  storage.refuseWrites = storageMode !== "ok";
  prefs.reloadPlayerPrefs?.();
  const read = () => ({ player: prefs.readPlayerPrefs(), style: prefs.readSubtitleStyle() });
  const trace: Record<string, unknown>[] = [{ step: "start", ...read() }];
  for (const [name, value] of ops) {
    if (name === "writePlayerPrefs") prefs.writePlayerPrefs(value as PlayerPrefs);
    else prefs.writeSubtitleStyle(value as SubtitleStyle);
    storage.refuseReads = false;
    const stored = storage.snapshot();
    storage.refuseReads = storageMode === "refused";
    trace.push({ step: name, ...read(), stored });
  }
  return trace;
}

function both(seed: Record<string, string>, ops: Op[] = [], storageMode: "ok" | "writes refused" | "refused" = "ok") {
  const expected = run(legacy, seed, ops, storageMode);
  const actual = run(current, seed, ops, storageMode);
  assert.deepEqual(actual, expected);
  return actual;
}

const defaults: PlayerPrefs = { volume: 1, muted: false, rate: 1, quality: "auto" };

const prefSeeds: Record<string, string> = {
  valid: JSON.stringify({ volume: 0.4, muted: true, rate: 1.5, quality: "720p-4m" }),
  "quality only, as the room E2E seeds it": JSON.stringify({ quality: "original" }),
  "out of range": JSON.stringify({ volume: 1.5, muted: "yes", rate: 3, quality: "8k" }),
  "below range": JSON.stringify({ volume: -0.1, rate: 0.25 }),
  "range edges": JSON.stringify({ volume: 0, rate: 0.5 }),
  "range top edges": JSON.stringify({ volume: 1, rate: 2 }),
  "numbers as text": JSON.stringify({ volume: "0.5", rate: "1.25" }),
  "extra fields": JSON.stringify({ volume: 0.3, extra: true }),
  corrupted: "{volume:",
  "json null": "null",
  "json array": "[]",
  "json number": "0",
  "empty string": "",
};

const styleSeeds: Record<string, string> = {
  valid: JSON.stringify({ ...legacy.SUBTITLE_PRESETS.Classic, sizePct: 120, textOpacity: 80, backdropOpacity: 30 }),
  partial: JSON.stringify({ font: "serif" }),
  "too big": JSON.stringify({ sizePct: 300, textOpacity: 150, backdropOpacity: 150 }),
  "too small": JSON.stringify({ sizePct: 10, textOpacity: 50, backdropOpacity: -5 }),
  fractional: JSON.stringify({ sizePct: 99.6, textOpacity: 70.4, backdropOpacity: 0.5 }),
  "unknown values are kept": JSON.stringify({ font: "comic", extra: 1 }),
  "size as text": JSON.stringify({ sizePct: "big" }),
  corrupted: "{",
  "json null": "null",
};

const writes: Op[] = [
  ["writePlayerPrefs", { volume: 0.25, muted: true, rate: 1.75, quality: "1080p-8m" }],
  ["writePlayerPrefs", { volume: 7, muted: false, rate: 9, quality: "nope", extra: 1 }],
  ["writeSubtitleStyle", { ...legacy.DEFAULT_SUBTITLE_STYLE, sizePct: 140, font: "serif" }],
  ["writeSubtitleStyle", { sizePct: 500 }],
];

describe("player preferences", () => {
  it("falls back to full volume, unmuted, normal speed and Auto", () => {
    assert.deepEqual(both({})[0]!.player, defaults);
  });

  it("keeps each saved field that is valid and drops each one that is not", () => {
    assert.deepEqual(both({ [PREFS]: prefSeeds.valid! })[0]!.player, { volume: 0.4, muted: true, rate: 1.5, quality: "720p-4m" });
    assert.deepEqual(both({ [PREFS]: prefSeeds["quality only, as the room E2E seeds it"]! })[0]!.player, { ...defaults, quality: "original" });
    assert.deepEqual(both({ [PREFS]: prefSeeds["out of range"]! })[0]!.player, defaults);
    assert.deepEqual(both({ [PREFS]: prefSeeds["range edges"]! })[0]!.player, { ...defaults, volume: 0, rate: 0.5 });
    assert.deepEqual(both({ [PREFS]: prefSeeds["numbers as text"]! })[0]!.player, defaults);
  });

  it("drops fields it does not know when reading", () => {
    assert.deepEqual(both({ [PREFS]: prefSeeds["extra fields"]! })[0]!.player, { ...defaults, volume: 0.3 });
  });

  it("falls back on anything that is not a saved object", () => {
    for (const name of ["corrupted", "json null", "json array", "json number", "empty string"]) {
      assert.deepEqual(both({ [PREFS]: prefSeeds[name]! })[0]!.player, defaults, name);
    }
  });

  it("stores exactly what it is given, and reads it back cleaned", () => {
    const trace = both({}, [writes[1]!]);
    assert.equal(trace[1]!.stored && (trace[1]!.stored as Record<string, string>)[PREFS],
      JSON.stringify({ volume: 7, muted: false, rate: 9, quality: "nope", extra: 1 }));
    assert.deepEqual(trace[1]!.player, defaults);
  });

  it("keeps the old value when storage refuses the write, so Settings can tell", () => {
    const trace = both({ [PREFS]: prefSeeds.valid! }, [writes[0]!], "writes refused");
    assert.deepEqual(trace[1]!.player, trace[0]!.player);
  });

  it("hands out a new object each time, so changing one never changes the next read", () => {
    installStorage(new MemoryStorage({ [PREFS]: prefSeeds.valid! }));
    current.reloadPlayerPrefs();
    const first = current.readPlayerPrefs();
    first.volume = 0.99;
    assert.equal(current.readPlayerPrefs().volume, 0.4);
  });
});

describe("subtitle style", () => {
  it("falls back to the Cinema preset", () => {
    assert.deepEqual(both({})[0]!.style, legacy.SUBTITLE_PRESETS.Cinema);
  });

  it("merges a partial style over the default and clamps the three numbers", () => {
    assert.deepEqual(both({ [STYLE]: styleSeeds.partial! })[0]!.style, { ...legacy.DEFAULT_SUBTITLE_STYLE, font: "serif" });
    const big = both({ [STYLE]: styleSeeds["too big"]! })[0]!.style as SubtitleStyle;
    assert.deepEqual([big.sizePct, big.textOpacity, big.backdropOpacity], [175, 100, 100]);
    const small = both({ [STYLE]: styleSeeds["too small"]! })[0]!.style as SubtitleStyle;
    assert.deepEqual([small.sizePct, small.textOpacity, small.backdropOpacity], [75, 70, 0]);
    const fractional = both({ [STYLE]: styleSeeds.fractional! })[0]!.style as SubtitleStyle;
    assert.deepEqual([fractional.sizePct, fractional.textOpacity, fractional.backdropOpacity], [100, 70, 1]);
  });

  it("keeps values and fields it does not check", () => {
    assert.deepEqual(both({ [STYLE]: styleSeeds["unknown values are kept"]! })[0]!.style, {
      ...legacy.DEFAULT_SUBTITLE_STYLE, font: "comic", extra: 1,
    });
  });

  it("hands out a new object each time, so changing one never changes the default", () => {
    installStorage(new MemoryStorage());
    current.reloadPlayerPrefs();
    const style = current.readSubtitleStyle();
    style.sizePct = 160;
    assert.equal(current.readSubtitleStyle().sizePct, 100);
    assert.equal(current.DEFAULT_SUBTITLE_STYLE.sizePct, 100);
  });
});

describe("player preferences and subtitle style match the old module", () => {
  it("for every saved value, kind of storage and write", () => {
    for (const prefs of [undefined, ...Object.values(prefSeeds)]) {
      for (const style of [undefined, ...Object.values(styleSeeds)]) {
        const seed: Record<string, string> = {};
        if (prefs !== undefined) seed[PREFS] = prefs;
        if (style !== undefined) seed[STYLE] = style;
        for (const storageMode of ["ok", "writes refused", "refused"] as const) both(seed, writes, storageMode);
      }
    }
  });
});

describe("subtitle language when reloading a movie", () => {
  const track = (track_id: number, language: string, label: string) => ({
    track_id, language, label, offset_ms: 0, is_default: false, is_forced: false, is_text: true, vtt_url: null,
  });
  const vi = track(1, "vi", "VI — Vietnamese (AI)");
  const en = track(1, "eng", "ENG — External");
  it("keeps the Vietnamese translation when adding another track renumbers it", () => {
    installStorage(new MemoryStorage());
    current.rememberSubtitleChoice("movie", null, vi);
    const tracks = [en, track(2, "vi", "VI — External"), { ...vi, track_id: 3 }];
    assert.equal(current.resolveInitialSubtitleTrack(tracks, "movie", null, 1, "eng"), 3);
  });
  it("does not switch languages when the remembered track disappears", () => {
    installStorage(new MemoryStorage());
    current.rememberSubtitleChoice("movie", null, vi);
    assert.equal(current.resolveInitialSubtitleTrack([en], "movie", null, 1, "eng"), null);
  });
  it("keeps a subsequent choice of Off over previously saved progress", () => {
    installStorage(new MemoryStorage());
    current.rememberSubtitleChoice("movie", null, vi);
    current.rememberSubtitleChoice("movie", null, null);
    assert.equal(current.resolveInitialSubtitleTrack([vi], "movie", null, 1, "vi"), null);
  });
});
