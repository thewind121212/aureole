import { useEffect, useMemo, useState } from "react";
import { api, type ExploreSeasonEpisodesResponse, type ProgressResponse } from "@/api";
import { useCurrentUser } from "@/app/CurrentUser";
import { useLanguage } from "@/app/Language";
import { useActivity } from "@/app/Activity";
import { downloadLabel, episodeCode, pendingEpisodes, seasonTransfer, type LibraryItem, type PendingEpisode, type ShowGroup } from "@/lib/library";
import { knownSeasons, rememberSeason, seriesKey, streamHistory } from "@/lib/series";
import { getCachedSeasonEpisodes, setCachedSeasonEpisodes } from "../explore/exploreCache";

export function useSeriesEpisodes(show: ShowGroup, progress: ReadonlyMap<string, ProgressResponse>, initial?: number | null) {
  const { user, can } = useCurrentUser();
  const vi = useLanguage().language === "vi";
  const streams = useMemo(() => streamHistory(user?.id), [user?.id]);
  const downloads = useActivity()?.downloads ?? [];
  const pending = pendingEpisodes(show, downloads);
  const allSeasons = [...new Set([...knownSeasons(show), ...pending.map(ep => ep.season)])].sort((a,b) => a-b);
  const [picked, setPicked] = useState<number | null>(null);
  const season = picked != null && allSeasons.includes(picked) ? picked : initial ?? show.preferredSeason ?? show.seasons[0] ?? 1;
  const transfer = seasonTransfer(downloads, show.title?.id, season);
  const transferring = new Set(pending.filter(ep => ep.season === season && ep.status.kind === "download")
    .map(ep => ep.episode));
  const local = show.episodes.filter(ep => ep.season === season);
  const known = show.title?.season_episodes?.[season] ?? [];
  const sources = show.title?.online_seasons;
  // The episodes not on the server come from Explore.
  const slug = can("explore") ? sources?.[season] : undefined;
  const [response, setResponse] = useState<ExploreSeasonEpisodesResponse | null>(null);
  const [failed, setFailed] = useState("");
  const [retry, setRetry] = useState(0);
  const cached = slug ? getCachedSeasonEpisodes(slug) : null;
  const result = slug && response?.slug === slug ? response : cached;
  const complete = known.length > 0 && known.every(n => local.some(ep => ep.episode === n));
  const covered = known.length > 0 && known.every(n => transferring.has(n) || local.some(ep => ep.episode === n));
  const loading = !!slug && !covered && !result && failed !== slug;
  useEffect(() => {
    if (!slug || !loading) return;
    const controller = new AbortController();
    api.exploreEpisodes(slug, season, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setCachedSeasonEpisodes(slug, data);
      setResponse(data);
    }).catch(() => { if (!controller.signal.aborted) setFailed(slug); });
    return () => controller.abort();
  }, [slug, season, loading, retry]);

  const byNumber = new Map(local.map(item => [item.episode, item]));
  const online = new Map<number, LibraryItem>();
  const unavailable = new Set(known);
  if (slug && result?.season_num === season) {
    for (const ep of result.episodes) {
      if (transferring.has(ep.number) || byNumber.has(ep.number) || ep.local_movie_id && local.some(item => item.id === ep.local_movie_id)) continue;
      if (!ep.downloadable) { unavailable.add(ep.number); continue; }
      const id = `explore:${slug}:${ep.index}`;
      const name = ep.name || ep.label || (vi ? "Tập " : "Episode ") + ep.number;
      online.set(ep.number, {
        id, name, kind: "episode", season, episode: ep.number, episodeCode: episodeCode(season, ep.number),
        show: show.name, title: show.title, year: show.title?.year ?? null, quality: null, sizeBytes: 0,
        source: { id, filename: "", size_bytes: 0, title: name },
        explore: { slug, index: ep.index, poster: show.title?.poster_url ?? "" },
        airDate: ep.air_date ?? null, runtimeMins: ep.runtime_mins ?? null,
        still: ep.still_url || show.title?.backdrop_url || null, overview: ep.overview ?? null,
      });
    }
  }
  const playable = [...local, ...online.values()].sort((a,b) => a.episode! - b.episode!);
  const waiting = new Map(pending.filter(ep => ep.season === season && !online.has(ep.episode)).map(ep => [ep.episode, ep]));
  if (!loading && failed !== slug) {
    for (const n of unavailable) {
      if (byNumber.has(n) || online.has(n) || waiting.has(n)) continue;
      const episode: PendingEpisode = {
        season, episode: n, name: (vi ? "Tập " : "Episode ") + n, overview: null, airDate: null,
        runtimeMins: null, still: null, status: { kind: "unavailable" },
      };
      waiting.set(n, episode);
    }
  }
  const rows = [
    ...playable.map(episode => ({ kind: "available" as const, number: episode.episode!, episode })),
    ...Array.from(waiting.values(), episode => ({ kind: "pending" as const, number: episode.episode, episode })),
  ].sort((a,b) => a.number - b.number);
  const merged = new Map([...streams, ...progress]);
  const choices = allSeasons.map(n => {
    const number = n === 0 ? (vi ? "Đặc biệt" : "Specials") : (vi ? "Mùa " : "Season ") + n;
    const active = seasonTransfer(downloads, show.title?.id, n);
    return { value: String(n), label: active ? number + " · " + downloadLabel(active, vi) : number };
  });
  return {
    downloadSlug: online.size ? slug : undefined,
    rows, choices, season, transfer, complete, progress: merged, loading, failed: !!slug && failed === slug && !covered,
    retry: () => { setFailed(""); setRetry(v => v+1); },
    select(value: string) {
      setPicked(Number(value));
      rememberSeason(user?.id, seriesKey(show), Number(value));
    },
  };
}
