import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Arrivals, isUnread, MAX_REMEMBERED, parseStore, remember, type Notice } from "./notices.ts";

function notice(id: string, source: Notice["source"], extra: Partial<Notice> = {}): Notice {
  return { id, source, kind: "subtitles", title: id, to: "/", action: "View", clearable: true, ...extra };
}

describe("Arrivals", () => {
  it("never toasts what a source showed on its first answer", () => {
    const arrivals = new Arrivals();
    const old = [notice("subs:1", "activity"), notice("room:a", "rooms")];
    assert.deepEqual(arrivals.take(old, ["activity", "rooms"]), []);
    const next = [...old, notice("subs:2", "activity")];
    assert.deepEqual(arrivals.take(next, ["activity", "rooms"]).map((n) => n.id), ["subs:2"]);
    assert.deepEqual(arrivals.take(next, ["activity", "rooms"]), [], "each notice toasts once");
  });

  it("waits for a slow source's first answer before toasting from it", () => {
    const arrivals = new Arrivals();
    // Activity answered; the room poll has not yet.
    assert.deepEqual(arrivals.take([notice("subs:1", "activity")], ["activity"]), []);
    // Its first answer carries invites that were already waiting: no toast.
    const withRooms = [notice("subs:1", "activity"), notice("room:a", "rooms")];
    assert.deepEqual(arrivals.take(withRooms, ["activity", "rooms"]), []);
    // A later invite does toast.
    const later = [...withRooms, notice("room:b", "rooms")];
    assert.deepEqual(arrivals.take(later, ["activity", "rooms"]).map((n) => n.id), ["room:b"]);
  });

  it("toasts again for an id that left and came back only if it was never seen", () => {
    const arrivals = new Arrivals();
    arrivals.take([notice("room:a", "rooms")], ["rooms"]);
    arrivals.take([], ["rooms"]);
    assert.deepEqual(arrivals.take([notice("room:a", "rooms")], ["rooms"]), []);
  });
});

describe("isUnread", () => {
  it("counts a notice until it is seen or read at its source", () => {
    const store = { seen: [], cleared: [] };
    assert.equal(isUnread(notice("subs:1", "activity"), store, new Set()), true);
    assert.equal(isUnread(notice("subs:1", "activity"), store, new Set(["subs:1"])), false);
    assert.equal(isUnread(notice("picks:x", "picks", { read: true }), store, new Set()), false);
  });

  it("treats the server's finished jobs as old news on a first visit, but not invites", () => {
    assert.equal(isUnread(notice("subs:1", "activity"), null, new Set()), false);
    assert.equal(isUnread(notice("room:a", "rooms"), null, new Set()), true);
    assert.equal(isUnread(notice("picks:x", "picks"), null, new Set()), true);
  });
});

describe("store", () => {
  it("parses only well-formed saved state", () => {
    assert.equal(parseStore(null), null);
    assert.equal(parseStore("{oops"), null);
    assert.equal(parseStore('{"seen":[]}'), null);
    assert.deepEqual(parseStore('{"seen":["a",3],"cleared":["b"]}'), { seen: ["a"], cleared: ["b"] });
  });

  it("remembers new ids once and drops the oldest past the cap", () => {
    const list = ["a", "b"];
    assert.equal(remember(list, ["a"]), list, "nothing new keeps the same array");
    assert.deepEqual(remember(list, ["c", "c", "b"]), ["a", "b", "c"]);
    const full = Array.from({ length: MAX_REMEMBERED }, (_, i) => String(i));
    const next = remember(full, ["new"]);
    assert.equal(next.length, MAX_REMEMBERED);
    assert.equal(next[0], "1");
    assert.equal(next.at(-1), "new");
  });
});
