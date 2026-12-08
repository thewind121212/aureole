import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, onAuthInterrupted, type UserResponse } from "@/api";

export type AccountStatus = "loading" | "signed_out" | "unreachable" | "signed_in";

interface CurrentUser {
  status: AccountStatus;
  user: UserResponse | null;
  isSuperAdmin: boolean;
  /** Why the server could not be asked, when status is "unreachable". */
  error: Error | null;
  /** After signing in, choosing a password or signing out. */
  setUser: (user: UserResponse | null) => void;
  /** Asks the server again, after it was unreachable. */
  reload: () => void;
}

const CurrentUserContext = createContext<CurrentUser | null>(null);

type State =
  | { status: "loading" | "signed_out"; user: null; error: null }
  | { status: "unreachable"; user: null; error: Error }
  | { status: "signed_in"; user: UserResponse; error: null };

const loading: State = { status: "loading", user: null, error: null };
const signedOut: State = { status: "signed_out", user: null, error: null };

/**
 * Who is signed in, from GET /api/me. Any later call answered with
 * not_signed_in or password_change_required updates it too, so the route
 * guard sends the viewer to the right screen from wherever they are.
 */
export function CurrentUserProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(loading);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState(loading);
    api.me(controller.signal).then(
      (user) => setState({ status: "signed_in", user, error: null }),
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.code === "not_signed_in") setState(signedOut);
        else setState({ status: "unreachable", user: null, error: error instanceof Error ? error : new Error(String(error)) });
      },
    );
    return () => controller.abort();
  }, [attempt]);

  useEffect(
    () =>
      onAuthInterrupted((code) => {
        setState((current) => {
          if (code === "not_signed_in") return signedOut;
          if (current.status !== "signed_in" || current.user.must_change_password) return current;
          return { ...current, user: { ...current.user, must_change_password: true } };
        });
      }),
    [],
  );

  const setUser = useCallback((user: UserResponse | null) => {
    setState(user ? { status: "signed_in", user, error: null } : signedOut);
  }, []);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  const value = useMemo<CurrentUser>(
    () => ({
      status: state.status,
      user: state.user,
      // Cosmetic only: the server answers 403 forbidden to anyone else.
      isSuperAdmin: state.user?.role === "super_admin",
      error: state.error,
      setUser,
      reload,
    }),
    [state, setUser, reload],
  );
  return <CurrentUserContext value={value}>{children}</CurrentUserContext>;
}

export function useCurrentUser(): CurrentUser {
  const value = use(CurrentUserContext);
  if (!value) throw new Error("useCurrentUser needs a CurrentUserProvider above it");
  return value;
}
