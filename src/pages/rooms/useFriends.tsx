import { createContext, use, useEffect, useState, type ReactNode } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { api } from "@/api";
import { useCurrentUser } from "@/app/CurrentUser";
import { createFriendsStore, type FriendsState, type FriendsStore } from "./friendsStore";

const FriendsContext = createContext<FriendsStore | null>(null);

// Outside a provider, as for a room's guest, there are no friends to show.
const nobody = createStore<FriendsState>()(() => ({ overview: null, error: null, revision: 0 }));
const noop = () => undefined;
const noChanges = () => noop;

/**
 * Shares one friends list with everything inside it. It sits under
 * RequireAccount's per-account key, so an account never sees the last one's friends.
 */
export function FriendsProvider({ children }: { children: ReactNode }) {
  const [friends] = useState(() => createFriendsStore((signal) => api.listFriends(signal)));
  return <FriendsContext value={friends}>{children}</FriendsContext>;
}

/** The account's friends while `enabled`, else nothing. Loads again whenever something starts showing them. */
export function useFriends(wanted = true) {
  const { can } = useCurrentUser();
  // Friends stay unasked for an account that may not have any.
  const enabled = wanted && can("friends");
  const friends = use(FriendsContext);
  const store = friends?.store ?? nobody;
  const overview = useStore(store, (state) => state.overview);
  const error = useStore(store, (state) => state.error);
  useEffect(() => (enabled ? friends?.retain() : undefined), [enabled, friends]);
  return {
    overview: enabled ? overview : null,
    error: enabled ? error : null,
    refresh: friends?.refresh ?? noop,
  };
}

/** Call after a friend request is sent, answered or a friend removed: friends lists and the bell look again. */
export function useAnnounceFriendsChanged(): () => void {
  return use(FriendsContext)?.changed ?? noop;
}

/** Subscribes a listener to announced changes; returns how to stop. Stable, for effects. */
export function useOnFriendsChanged(): (listener: () => void) => () => void {
  return use(FriendsContext)?.onChange ?? noChanges;
}
