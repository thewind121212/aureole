import { normalizeSearch as normalize } from "@/lib/search";
import { createContext, use, useMemo } from "react";
import { Outlet } from "react-router";
import type { ExploreTitle, ExploreKind } from "@/api";
import { useLanguage } from "@/app/Language";
import { useActivity } from "@/app/Activity";
import { paths } from "@/app/paths";
import { useLibrary } from "@/hooks/useLibrary";
import { itemCard, showCard, type MediaCardData } from "@/components/media/cardModels";
import { downloadLabel, groupDownloads, downloadGroupProgress, type DownloadGroup } from "@/lib/library";

export const KIND_CHOICES: readonly { value: ExploreKind; label: string }[] = [
  { value: "all", label: "All" },
  { value: "movie", label: "Movies" },
  { value: "show", label: "TV Shows" },
  { value: "anime", label: "Anime" },
  { value: "animation", label: "Animation" },
];

type Entry = {
  card: MediaCardData;
  kind: string;
  year?: number | null;
  title?: import("@/api").TitleSummary | null;
  tmdb?: string | null;
  slug?: string;
  words: string;
  group?: DownloadGroup;
};
function useIndex() {
  const result = useLibrary();
  const { library } = result;
  const activity = useActivity();
  const local = useMemo(() => {
    const entries: Entry[] = [];
    if (library) {
      for (const m of library.movies)
        entries.push({
          card: itemCard(m, library.progressById.get(m.id)),
          kind: "movie",
          year: m.year,
          title: m.title,
          tmdb: m.title?.tmdb_id,
          words: normalize([m.name, m.title?.source_name, m.title?.name_vi, m.source.filename].join(" ")),
        });
      for (const s of library.shows)
        entries.push({
          card: showCard(s, library.progressById),
          kind: "show",
          year: s.title?.year ?? s.episodes[0]?.year,
          title: s.title,
          tmdb: s.title?.tmdb_id,
          words: normalize(
            [
              s.name,
              s.title?.source_name,
              s.title?.name_vi,
              ...s.episodes.map((e) => e.source.filename + " " + e.name + " " + e.episodeCode),
            ].join("\n"),
          ),
        });
    }
    return entries;
  }, [library]);
  const vi = useLanguage().language === "vi";
  const transfers = useMemo(() => {
    const entries: Entry[] = [];
    const queue = activity?.explore_downloads;
    function add(
      name: string,
      kind: string,
      year: number | null,
      progress: number,
      group?: DownloadGroup,
      slug?: string,
    ) {
      const label = (progress > 0 && progress < .01 ? "<1" : Math.floor(progress * 100)) + "%";
      const tmdb = group?.lead.tmdb_id;
      const detail = group ? downloadLabel({ ...group.lead, progress }, vi) : (vi ? "Đang tải " : "Downloading ") + label;
      const target = slug ?? (tmdb && tmdb !== "0" ? "ha-" + kind + "-" + tmdb : undefined);
      entries.push({
        kind,
        year,
        group,
        tmdb,
        slug,
        words: normalize(name),
        card: {
          id: slug ?? String(group?.titleId),
          title: name,
          to: target ? paths.exploreRadio(target) : paths.status,
          meta: year ? [String(year)] : [],
          quality: null,
          kindLabel: kind === "movie" ? "Movie" : "Series",
          actionLabel: "View download",
          art: { seed: name, title: name, src: group?.poster },
          downloading: { label, detail },
          progress: progress * 100,
          progressLabel: detail,
        },
      });
    }
    for (const g of groupDownloads(activity?.downloads ?? []))
      add(g.name, g.kind, g.lead.year, downloadGroupProgress(g), g);
    if (queue)
      for (const j of [queue.active, ...queue.queued])
        if (j && !entries.some((e) => e.slug === j.slug)) add(j.title, j.kind, j.year, j.progress, undefined, j.slug);
    return entries;
  }, [activity?.downloads, activity?.explore_downloads, vi]);
  const { pending, cards } = useMemo(() => {
    const cards = new Map<string, MediaCardData>();
    const byId = new Map(transfers.map(t => [t.group?.titleId, t]));
    const bySlug = new Map(transfers.map(t => [t.slug, t]));
    const covered = new Set<Entry>();
    for (const entry of local) {
      const title = entry.title;
      const match = title && (byId.get(title.id) ?? Object.values(title.online_seasons ?? {})
        .map(slug => bySlug.get(slug)).find(Boolean));
      if (match) covered.add(match);
      cards.set(entry.card.to, match ? { ...entry.card, downloading: match.card.downloading,
        progress: match.card.progress, progressLabel: match.card.progressLabel } : entry.card);
    }
    return { pending: transfers.filter(t => !covered.has(t)), cards };
  }, [local, transfers]);
  const lookup = useMemo(() => {
    const ids = new Map<string, Entry>(),
      names = new Map<string, Entry>(),
      slugs = new Map<string, Entry>();
    for (const e of [...pending, ...local]) {
      if (e.tmdb && e.tmdb !== "0") ids.set(e.kind + ":" + e.tmdb, e);
      if (e.slug) slugs.set(e.slug, e);
      for (const name of [e.card.title, e.title?.source_name, e.title?.name_vi]) {
        if (name) names.set([e.kind, e.year, normalize(name)].join(":"), e);
      }
    }
    return (t: ExploreTitle) => {
      const slug = slugs.get(t.slug);
      const kind = t.kind;
      const byId = ids.get(kind + ":" + t.tmdb_id);
      if (byId) return byId;
      for (const title of [t.name, t.origin_name]) {
        if (!title || !t.year) continue;
        const hit = names.get([kind, t.year, normalize(title)].join(":"));
        if (hit && (!hit.tmdb || !t.tmdb_id || t.tmdb_id === "0" || hit.tmdb === t.tmdb_id)) return hit;
      }
      return slug;
    };
  }, [local, pending]);
  return { ...result, local, pending, lookup, cards };
}
const Context = createContext<ReturnType<typeof useIndex> | null>(null);
export function SearchLibrary() {
  return (
    <Context value={useIndex()}>
      <Outlet />
    </Context>
  );
}
export function useSearchLibrary() {
  const index = use(Context);
  if (!index) throw new Error("SearchLibrary provider missing");
  return index;
}
