import { useLanguage } from "@/app/Language";
import { useEffect, useMemo, useState } from "react";
import { api, type ExploreNewItem, type ExploreWhatsNewResponse } from "@/api";
import type { MediaCardData } from "@/components/media/cardModels";
import { ExploreCard as MediaCard } from "./AvailableCard";
import { MediaRail } from "@/components/media/MediaRail";
import { plural } from "@/lib/format";
import { exploreToMediaCard } from "./exploreCard";
import { ExploreRailSkeleton } from "./ExploreSkeletons";

const LAST_VISIT_KEY = "aureole.explore.lastVisit";
const VISIT_BASELINE_KEY = "aureole.explore.visitBaseline";

/**
 * When this browser last opened Explore before the current session (Unix seconds, 0 if
 * never). Read once per session, so going to a title and back keeps the same count;
 * the session's start is then saved as the next visit.
 */
function previousVisit(): number {
  try {
    const kept = sessionStorage.getItem(VISIT_BASELINE_KEY);
    if (kept !== null) return Number(kept) || 0;
    const last = Number(localStorage.getItem(LAST_VISIT_KEY)) || 0;
    sessionStorage.setItem(VISIT_BASELINE_KEY, String(last));
    localStorage.setItem(LAST_VISIT_KEY, String(Math.floor(Date.now() / 1000)));
    return last;
  } catch {
    return 0;
  }
}

function ago(unixSecs: number): string {
  const secs = Math.max(0, Math.floor(Date.now() / 1000) - unixSecs);
  if (secs < 3600) return `${Math.max(1, Math.floor(secs / 60))}m ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`;
  return `${Math.floor(secs / 86400)}d ago`;
}

function newTitleCard(item: ExploreNewItem, lastVisit: number): MediaCardData {
  const card = exploreToMediaCard(item);
  card.meta = [item.year > 0 ? String(item.year) : "", `Added ${ago(item.new_at)}`].filter(Boolean);
  if (item.new_at > lastVisit) {
    card.fresh = { label: "New", detail: `new since your last visit, added ${ago(item.new_at)}` };
  }
  return card;
}

export function WhatsNewRails() {
  const { language } = useLanguage();
  const [data, setData] = useState<ExploreWhatsNewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastVisit] = useState(previousVisit);

  useEffect(() => {
    const controller = new AbortController();
    api
      .exploreWhatsNew(controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setData(res);
        setLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const arrivedSinceVisit = useMemo(
    () => data?.new_titles.filter((item) => item.new_at > lastVisit).length ?? 0,
    [data, lastVisit],
  );

  if (loading && !data) return <ExploreRailSkeleton withSubtitle count={6} />;
  if (!data?.new_titles.length) return null;

  const days = data.since_days;
  const titlesSubtitle =
    language === "vi"
      ? lastVisit === 0
        ? `Phim mới trong ${days} ngày qua`
        : `${arrivedSinceVisit} phim mới từ lần truy cập trước`
      : lastVisit === 0
        ? `Arrived in the last ${plural(days, "day")}, newest first`
        : arrivedSinceVisit > 0
          ? `${plural(arrivedSinceVisit, "title")} arrived since your last visit`
          : "Nothing arrived since your last visit";

  return (
    <MediaRail
      shape="poster-lg"
      eyebrow="What's new"
      title="New this week"
      subtitle={titlesSubtitle}
      total={data.new_titles.length}
    >
      {data.new_titles.map((item) => (
        <MediaCard key={item.slug} data={newTitleCard(item, lastVisit)} size="lg" />
      ))}
    </MediaRail>
  );
}
