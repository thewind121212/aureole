import { createStore, type StoreApi } from "zustand/vanilla";
import type { UserResponse } from "@/api";
import { ApiError, type AuthInterruption } from "../api/http.ts";

export type AccountStatus = "loading" | "signed_out" | "unreachable" | "signed_in";

export type AccountState =
  | { status: "loading" | "signed_out"; user: null; error: null }
  | { status: "unreachable"; user: null; error: Error }
  | { status: "signed_in"; user: UserResponse; error: null };

const loading: AccountState = { status: "loading", user: null, error: null };
const signedOut: AccountState = { status: "signed_out", user: null, error: null };

/** What the store needs from the server, so tests can stand in for it. */
export interface AccountDeps {
  me(signal: AbortSignal): Promise<UserResponse>;
  onAuthInterrupted(listener: (code: AuthInterruption) => void): () => void;
}

export interface AccountStore {
  store: StoreApi<AccountState>;
  /** Ask GET /api/me and follow auth interruptions until the returned function is called. */
  start(): () => void;
  /** After signing in, choosing a password or signing out. */
  setUser(user: UserResponse | null): void;
  /** Ask the server again, after it was unreachable. Does nothing once stopped. */
  reload(): void;
}

/**
 * Who is signed in, from GET /api/me. Any later call answered with
 * not_signed_in or password_change_required updates it too, so the route
 * guard sends the viewer to the right screen from wherever they are.
 */
export function createAccountStore(deps: AccountDeps): AccountStore {
  const store = createStore<AccountState>()(() => loading);
  let asking: AbortController | null = null;
  let running = false;

  function ask() {
    asking?.abort();
    const controller = new AbortController();
    asking = controller;
    store.setState(loading, true);
    deps.me(controller.signal).then(
      (user) => {
        if (!controller.signal.aborted) store.setState({ status: "signed_in", user, error: null }, true);
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.code === "not_signed_in") store.setState(signedOut, true);
        else store.setState({ status: "unreachable", user: null, error: error instanceof Error ? error : new Error(String(error)) }, true);
      },
    );
  }

  function interrupted(code: AuthInterruption) {
    if (code === "not_signed_in") return store.setState(signedOut, true);
    const current = store.getState();
    if (current.status !== "signed_in" || current.user.must_change_password) return;
    store.setState({ ...current, user: { ...current.user, must_change_password: true } }, true);
  }

  function start() {
    running = true;
    const stopListening = deps.onAuthInterrupted(interrupted);
    ask();
    return () => {
      running = false;
      asking?.abort();
      asking = null;
      stopListening();
    };
  }

  return {
    store,
    start,
    setUser: (user) => store.setState(user ? { status: "signed_in", user, error: null } : signedOut, true),
    reload: () => {
      if (running) ask();
    },
  };
}
