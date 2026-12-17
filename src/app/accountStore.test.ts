import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { UserResponse } from "@/api";
import { ApiError, type AuthInterruption } from "../api/http.ts";
import { createAccountStore } from "./accountStore.ts";

// The rules below are the ones the old CurrentUserProvider followed; each test names one.

interface Pending {
  signal: AbortSignal;
  resolve(user: UserResponse): void;
  reject(error: unknown): void;
}

function harness() {
  const asks: Pending[] = [];
  const listeners = new Set<(code: AuthInterruption) => void>();
  const stamps = new Set<(stamp: string) => void>();
  const account = createAccountStore({
    me: (signal) => new Promise((resolve, reject) => asks.push({ signal, resolve, reject })),
    onAuthInterrupted: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onPermissionsSeen: (listener) => {
      stamps.add(listener);
      return () => stamps.delete(listener);
    },
  });
  return {
    ...account,
    asks,
    listening: () => listeners.size + stamps.size,
    interrupt: (code: AuthInterruption) => listeners.forEach((listener) => listener(code)),
    /** An answer from the server carrying `stamp` in x-permissions. */
    answer: (stamp: string) => stamps.forEach((listener) => listener(stamp)),
    /** A call, not a getter, so an assertion on one read does not narrow the next. */
    now: () => account.store.getState(),
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

function user(extra: Partial<UserResponse> = {}): UserResponse {
  return { id: 7, name: "anna", role: "user", must_change_password: false, ...extra } as UserResponse;
}

async function signedIn(extra: Partial<UserResponse> = {}) {
  const h = harness();
  const stop = h.start();
  h.asks[0]!.resolve(user(extra));
  await settle();
  return Object.assign(h, { stop });
}

describe("account: first answer", () => {
  it("is loading until /api/me answers, then signed in", async () => {
    const h = harness();
    assert.equal(h.now().status, "loading");
    h.start();
    assert.equal(h.asks.length, 1);
    h.asks[0]!.resolve(user());
    await settle();
    assert.equal(h.now().status, "signed_in");
    assert.equal(h.now().user?.name, "anna");
  });

  it("is signed out when the server says not_signed_in", async () => {
    const h = harness();
    h.start();
    h.asks[0]!.reject(new ApiError(401, "Sign in", "not_signed_in"));
    await settle();
    assert.deepEqual(h.now(), { status: "signed_out", user: null, error: null });
  });

  it("is unreachable on any other failure, keeping the error", async () => {
    for (const failure of [new ApiError(500, "boom", "internal"), new TypeError("Failed to fetch"), new ApiError(401, "no code")]) {
      const h = harness();
      h.start();
      h.asks[0]!.reject(failure);
      await settle();
      assert.equal(h.now().status, "unreachable");
      assert.equal(h.now().error, failure);
    }
  });

  it("wraps a failure that is not an Error", async () => {
    const h = harness();
    h.start();
    h.asks[0]!.reject("offline");
    await settle();
    assert.equal(h.now().error?.message, "offline");
  });
});

describe("account: asking again", () => {
  it("reload shows loading, drops the question in flight and asks again", async () => {
    const h = harness();
    h.start();
    h.asks[0]!.reject(new TypeError("Failed to fetch"));
    await settle();
    h.reload();
    assert.equal(h.now().status, "loading");
    h.reload();
    assert.equal(h.asks[1]!.signal.aborted, true);
    h.asks[1]!.reject(new TypeError("late"));
    h.asks[2]!.resolve(user());
    await settle();
    assert.equal(h.now().status, "signed_in");
  });

  it("stopping drops the question, stops listening and ignores late answers", async () => {
    const h = harness();
    const stop = h.start();
    stop();
    assert.equal(h.asks[0]!.signal.aborted, true);
    assert.equal(h.listening(), 0);
    h.asks[0]!.resolve(user());
    await settle();
    assert.equal(h.now().status, "loading");
    h.reload();
    assert.equal(h.asks.length, 1);
  });

  it("starting again, as React's strict mode does, asks once more and listens once", async () => {
    const h = harness();
    h.start()();
    h.start();
    assert.equal(h.asks.length, 2);
    assert.equal(h.listening(), 2, "one listener of each kind");
    h.asks[1]!.resolve(user());
    await settle();
    assert.equal(h.now().status, "signed_in");
  });
});

describe("account: interruptions from any call", () => {
  it("not_signed_in signs out from every state", async () => {
    const h = await signedIn();
    h.interrupt("not_signed_in");
    assert.equal(h.now().status, "signed_out");
    const loading = harness();
    loading.start();
    loading.interrupt("not_signed_in");
    assert.equal(loading.now().status, "signed_out");
  });

  it("password_change_required marks the signed-in user, once", async () => {
    const h = await signedIn();
    h.interrupt("password_change_required");
    assert.equal(h.now().user?.must_change_password, true);
    const marked = h.now();
    h.interrupt("password_change_required");
    assert.equal(h.now(), marked);
  });

  it("password_change_required changes nothing while not signed in", () => {
    const h = harness();
    h.start();
    const before = h.now();
    h.interrupt("password_change_required");
    assert.equal(h.now(), before);
  });

  it("a late /api/me answer after not_signed_in still signs in, as before", async () => {
    const h = harness();
    h.start();
    h.interrupt("not_signed_in");
    h.asks[0]!.resolve(user());
    await settle();
    assert.equal(h.now().status, "signed_in");
  });
});

describe("account: refresh", () => {
  it("missing_permission asks again and swaps the user without loading", async () => {
    const h = await signedIn();
    h.interrupt("missing_permission");
    assert.equal(h.now().status, "signed_in", "the app stays on screen");
    assert.equal(h.asks.length, 2);
    h.interrupt("missing_permission");
    assert.equal(h.asks.length, 2, "one question at a time");
    h.asks[1]!.resolve(user({ name: "fewer" }));
    await settle();
    assert.equal(h.now().user?.name, "fewer");
    h.refresh();
    assert.equal(h.asks.length, 3, "asks again once the last one answered");
  });

  it("keeps the account when the question fails", async () => {
    const h = await signedIn();
    const before = h.now();
    h.refresh();
    h.asks[1]!.reject(new Error("offline"));
    await settle();
    assert.equal(h.now(), before);
  });

  it("does nothing unless signed in and started", async () => {
    const h = harness();
    h.refresh();
    assert.equal(h.asks.length, 0);
    h.start();
    h.refresh();
    assert.equal(h.asks.length, 1, "only the first question, still loading");
  });

  it("a late answer after signing out is ignored", async () => {
    const h = await signedIn();
    h.refresh();
    h.interrupt("not_signed_in");
    h.asks[1]!.resolve(user());
    await settle();
    assert.equal(h.now().status, "signed_out");
  });

  it("stopping drops the refresh in flight", async () => {
    const h = await signedIn();
    h.refresh();
    h.stop();
    assert.equal(h.asks[1]!.signal.aborted, true);
  });
});

describe("account: what the server says the account may use", () => {
  const permissions = { granted: ["explore", "friends"], max_quality: "1080p" } as UserResponse["permissions"];

  it("asks again when an answer says something else, and swaps the user", async () => {
    const h = await signedIn({ permissions });
    h.answer("1080p explore friends");
    h.answer("1080p friends explore");
    assert.equal(h.asks.length, 1, "the same permissions in any order change nothing");
    h.answer("720p explore friends");
    assert.equal(h.asks.length, 2);
    h.answer("720p explore friends");
    assert.equal(h.asks.length, 2, "one question at a time");
    const lowered = { ...permissions, max_quality: "720p" } as UserResponse["permissions"];
    h.asks[1]!.resolve(user({ permissions: lowered }));
    await settle();
    assert.equal(h.now().user?.permissions.max_quality, "720p");
    h.answer("720p explore friends");
    assert.equal(h.asks.length, 2, "settled once the account matches");
  });

  it("ignores what it cannot read, and answers while not signed in", async () => {
    const h = await signedIn({ permissions });
    h.answer("");
    h.answer("4k explore");
    assert.equal(h.asks.length, 1);
    h.interrupt("not_signed_in");
    h.answer("720p");
    assert.equal(h.asks.length, 1);
  });

});

describe("account: setUser", () => {
  it("signs in with the given user and signs out with null", async () => {
    const h = await signedIn();
    h.setUser(user({ name: "ben", must_change_password: true }));
    assert.equal(h.now().user?.name, "ben");
    assert.equal(h.now().user?.must_change_password, true);
    h.setUser(null);
    assert.deepEqual(h.now(), { status: "signed_out", user: null, error: null });
  });
});
