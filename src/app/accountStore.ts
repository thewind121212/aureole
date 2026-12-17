import { createStore, type StoreApi } from "zustand/vanilla";
import type { UserResponse } from "@/api";
import { ApiError, type AuthInterruption } from "../api/http.ts";
import { permissionsFromStamp, samePermissions } from "./permissions.ts";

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
  /** What the server says the account may use, with each of its answers. */
  onPermissionsSeen(listener: (stamp: string) => void): () => void;
}

export interface AccountStore {
  store: StoreApi<AccountState>;
  /** Ask GET /api/me and follow auth interruptions until the returned function is called. */
  start(): () => void;
  /** After signing in, choosing a password or signing out. */
  setUser(user: UserResponse | null): void;
  /** Ask the server again, after it was unreachable. Does nothing once stopped. */
  reload(): void;
  /**
   * Ask again without leaving the app, so a change to what the account may
   * use shows. Only while signed in, and one question at a time. It happens
   * by itself when an answer says the account may use something else.
   */
  refresh(): void;
}

/**
 * Who is signed in, from GET /api/me. Any later call answered with
 * not_signed_in or password_change_required updates it too, so the route
 * guard sends the viewer to the right screen from wherever they are.
 */
export function createAccountStore(deps: AccountDeps): AccountStore {
  const store = createStore<AccountState>()(() => loading);
  let asking: AbortController | null = null;
  let refreshing: AbortController | null = null;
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

  function refresh() {
    if (!running || refreshing || store.getState().status !== "signed_in") return;
    const controller = new AbortController();
    refreshing = controller;
    deps.me(controller.signal).then(
      (user) => {
        if (!controller.signal.aborted && store.getState().status === "signed_in") {
          store.setState({ status: "signed_in", user, error: null }, true);
        }
      },
      // A sign-out arrives as its own interruption; anything else keeps the
      // account as it was until the next question.
      () => {},
    ).finally(() => {
      if (refreshing === controller) refreshing = null;
    });
  }
  function seen(stamp: string) {
    const current = store.getState();
    if (current.status !== "signed_in" || !current.user.permissions) return;
    const told = permissionsFromStamp(stamp);
    if (told && !samePermissions(told, current.user.permissions)) refresh();
  }

  function interrupted(code: AuthInterruption) {
    if (code === "missing_permission") return refresh();
    if (code === "not_signed_in") return store.setState(signedOut, true);
    const current = store.getState();
    if (current.status !== "signed_in" || current.user.must_change_password) return;
    store.setState({ ...current, user: { ...current.user, must_change_password: true } }, true);
  }

  function start() {
    running = true;
    const stopListening = deps.onAuthInterrupted(interrupted);
    const stopSeeing = deps.onPermissionsSeen(seen);
    ask();
    return () => {
      running = false;
      asking?.abort();
      asking = null;
      refreshing?.abort();
      refreshing = null;
      stopListening();
      stopSeeing();
    };
  }

  return {
    store,
    start,
    setUser: (user) => store.setState(user ? { status: "signed_in", user, error: null } : signedOut, true),
    reload: () => {
      if (running) ask();
    },
    refresh,
  };
}
