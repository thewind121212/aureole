import { createContext, use, useEffect, useMemo, useState, type ReactNode } from "react";
import { useStore } from "zustand";
import { api, onAuthInterrupted, type UserResponse } from "@/api";
import { createAccountStore, type AccountStatus, type AccountStore } from "./accountStore";

export type { AccountStatus };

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

const CurrentUserContext = createContext<AccountStore | null>(null);

/** Who is signed in, for everything inside it. The rules live in accountStore. */
export function CurrentUserProvider({ children }: { children: ReactNode }) {
  const [account] = useState(() => createAccountStore({ me: (signal) => api.me(signal), onAuthInterrupted }));
  useEffect(() => account.start(), [account]);
  return <CurrentUserContext value={account}>{children}</CurrentUserContext>;
}

function useAccount(): AccountStore {
  const account = use(CurrentUserContext);
  if (!account) throw new Error("useCurrentUser needs a CurrentUserProvider above it");
  return account;
}

export function useCurrentUser(): CurrentUser {
  const account = useAccount();
  const state = useStore(account.store);
  return useMemo<CurrentUser>(
    () => ({
      status: state.status,
      user: state.user,
      // Cosmetic only: the server answers 403 forbidden to anyone else.
      isSuperAdmin: state.user?.role === "super_admin",
      error: state.error,
      setUser: account.setUser,
      reload: account.reload,
    }),
    [state, account],
  );
}
