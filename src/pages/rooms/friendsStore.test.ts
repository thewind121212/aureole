import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FriendsOverview } from "@/api";
import { createFriendsStore } from "./friendsStore.ts";

interface Pending {
  signal: AbortSignal;
  resolve(value: FriendsOverview): void;
  reject(error: unknown): void;
}

function harness() {
  const asks: Pending[] = [];
  const friends = createFriendsStore((signal) => new Promise((resolve, reject) => asks.push({ signal, resolve, reject })));
  return {
    ...friends,
    asks,
    get state() {
      return friends.store.getState();
    },
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

function overview(code: string, friendIds: number[] = []): FriendsOverview {
  return {
    my_user_id: 1,
    my_friend_code: code,
    friends: friendIds.map((user_id) => ({ user_id }) as FriendsOverview["friends"][number]),
    incoming: [],
    outgoing: [],
  };
}

describe("friends store: loading", () => {
  it("loads when something starts showing friends, and starts empty", async () => {
    const h = harness();
    const initial = h.state;
    assert.deepEqual(initial, { overview: null, error: null, revision: 0 });
    h.retain();
    assert.equal(h.asks.length, 1);
    h.asks[0]!.resolve(overview("A"));
    await settle();
    assert.equal(h.state.overview?.my_friend_code, "A");
  });

  it("asks once when several things start showing friends together", () => {
    const h = harness();
    h.retain();
    h.retain();
    assert.equal(h.asks.length, 1);
  });

  it("loads again for each new viewer once the last load answered, showing the last answer meanwhile", async () => {
    const h = harness();
    h.retain();
    h.asks[0]!.resolve(overview("A"));
    await settle();
    h.retain();
    assert.equal(h.asks.length, 2);
    assert.equal(h.state.overview?.my_friend_code, "A");
  });

  it("keeps the last answer and reports the error when a load fails, and clears it on the next answer", async () => {
    const h = harness();
    h.retain();
    h.asks[0]!.resolve(overview("A"));
    await settle();
    h.refresh();
    h.asks[1]!.reject(new Error("offline"));
    await settle();
    assert.equal(h.state.error, "offline");
    assert.equal(h.state.overview?.my_friend_code, "A");
    h.refresh();
    h.asks[2]!.reject("plain text");
    await settle();
    assert.equal(h.state.error, "plain text");
    h.refresh();
    h.asks[3]!.resolve(overview("B"));
    await settle();
    assert.equal(h.state.error, null);
  });

  it("refresh cancels the load in flight and ignores its late answer", async () => {
    const h = harness();
    h.retain();
    h.refresh();
    assert.equal(h.asks[0]!.signal.aborted, true);
    h.asks[1]!.resolve(overview("new"));
    h.asks[0]!.resolve(overview("old"));
    await settle();
    assert.equal(h.state.overview?.my_friend_code, "new");
  });

  it("refresh loads even when nothing shows friends, as the old hook's refresh did", () => {
    const h = harness();
    h.refresh();
    assert.equal(h.asks.length, 1);
  });
});

describe("friends store: viewers leaving", () => {
  it("cancels the load when the last viewer leaves, and not before", async () => {
    const h = harness();
    const first = h.retain();
    const second = h.retain();
    first();
    assert.equal(h.asks[0]!.signal.aborted, false);
    second();
    assert.equal(h.asks[0]!.signal.aborted, true);
    h.asks[0]!.resolve(overview("late"));
    await settle();
    assert.equal(h.state.overview, null);
  });

  it("counts a viewer once even when it leaves twice", () => {
    const h = harness();
    const first = h.retain();
    h.retain();
    first();
    first();
    assert.equal(h.asks[0]!.signal.aborted, false);
  });

  it("loads afresh after strict mode mounts, unmounts and mounts again", async () => {
    const h = harness();
    h.retain()();
    h.retain();
    assert.equal(h.asks.length, 2);
    assert.equal(h.asks[0]!.signal.aborted, true);
    h.asks[1]!.resolve(overview("A"));
    await settle();
    assert.equal(h.state.overview?.my_friend_code, "A");
  });
});

describe("friends store: announced changes", () => {
  it("tells listeners and loads again while friends are shown", () => {
    const h = harness();
    h.retain();
    let heard = 0;
    const stop = h.onChange(() => {
      heard += 1;
    });
    h.changed();
    assert.equal(heard, 1);
    assert.equal(h.asks.length, 2);
    assert.equal(h.asks[0]!.signal.aborted, true);
    stop();
    h.changed();
    assert.equal(heard, 1);
  });

  it("only tells listeners when nothing shows friends; the next viewer loads anyway", () => {
    const h = harness();
    let heard = 0;
    h.onChange(() => {
      heard += 1;
    });
    h.changed();
    assert.equal(heard, 1);
    assert.equal(h.asks.length, 0);
  });

  it("does not tell change listeners about ordinary loads", async () => {
    const h = harness();
    let heard = 0;
    h.onChange(() => {
      heard += 1;
    });
    h.retain();
    h.asks[0]!.resolve(overview("A"));
    await settle();
    assert.equal(heard, 0);
  });
});

describe("friends store: accounts", () => {
  it("shares nothing between two stores, so a new account starts empty", async () => {
    const first = harness();
    first.retain();
    first.asks[0]!.resolve(overview("A", [2]));
    await settle();
    const second = harness();
    assert.equal(second.state.overview, null);
  });
});
