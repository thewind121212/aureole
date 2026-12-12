import { createContext, use, useState, type ReactNode } from "react";
import type { ExploreStreamResponse, MovieSummary, ProgressResponse, TitleSummary } from "@/api";

// Created only inside the signed-in route tree. Nothing is persisted across accounts.
class SessionCache {
  library?: { movies: MovieSummary[]; titles: TitleSummary[]; revision?: number; until: number };
  progress?: { rows: ProgressResponse[]; until: number };
  stream?: { result: ExploreStreamResponse; until: number };

  invalidateLibrary() {
    this.library = undefined;
    this.progress = undefined;
  }
}

const Context = createContext<SessionCache | null>(null);

export function SessionCacheProvider({ children }: { children: ReactNode }) {
  const [cache] = useState(() => new SessionCache());
  return <Context value={cache}>{children}</Context>;
}

export function useSessionCache() {
  const cache = use(Context);
  if (!cache) throw new Error("Session cache requires a signed-in account");
  return cache;
}
