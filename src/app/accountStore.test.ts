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
  const account = createAccountStore({
    me: (signal) => new Promise((resolve, reject) => asks.push({ signal, resolve, reject })),
    onAuthInterrupted: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
  return {
    ...account,
    asks,
    listening: () => listeners.size,
    interrupt: (code: AuthInterruption) => listeners.forEach((listener) => listener(code)),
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
  h.start();
  h.asks[0]!.resolve(user(extra));
  await settle();
  return h;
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
    assert.equal(h.listening(), 1);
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
