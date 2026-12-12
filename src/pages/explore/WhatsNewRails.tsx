import { useEffect, useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import { api, type ExploreNewItem, type ExploreWhatsNewResponse } from "@/api";
import type { MediaCardData } from "@/components/media/cardModels";
import { ExploreCard as MediaCard } from "./AvailableCard";
import { MediaRail } from "@/components/media/MediaRail";
import { plural } from "@/lib/format";
import { exploreToMediaCard } from "./exploreCard";
import { ExploreRailSkeleton } from "./ExploreSkeletons";
import styles from "./ExplorePage.module.scss";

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

/** The episode a listing has reached: "Tập 18" → 18, "Hoàn Tất (24/26)" → 24. */
function episodeReached(text: string): number | null {
  const match = text.match(/\d+/);
  return match ? Number(match[0]) : null;
}

function newTitleCard(item: ExploreNewItem, lastVisit: number): MediaCardData {
  const card = exploreToMediaCard(item);
  card.meta = [item.year > 0 ? String(item.year) : "", `Added ${ago(item.new_at)}`].filter(Boolean);
  if (item.new_at > lastVisit) {
    card.fresh = { label: "New", detail: `new since your last visit, added ${ago(item.new_at)}` };
  }
  return card;
}

function newEpisodeCard(item: ExploreNewItem): MediaCardData {
  const card = exploreToMediaCard(item);
  const episode = episodeReached(item.episode_current);
  card.meta = [episode ? `Episode ${episode}` : item.episode_current, ago(item.new_at)].filter(Boolean);
  card.fresh = {
    label: episode ? `EP ${episode}` : "New ep",
    detail: `new episode ${ago(item.new_at)}`,
  };
  return card;
}

/** Explore's "What's new": titles that arrived this week, and shows that added episodes. */
export function WhatsNewRails() {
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
  if (!data) return null;

  const days = data.since_days;
  if (data.new_titles.length === 0 && data.new_episodes.length === 0) {
    return (
      <section className={styles.section} aria-label="What's new">
        <div className={styles.sectionHead}>
          <div className={styles.sectionTitleGroup}>
            <h2 className={styles.sectionTitle}>
              <Sparkles className={styles.sparkleIcon} aria-hidden />
              What&apos;s new
            </h2>
            <p className={styles.tasteLine}>
              Nothing new in the last {plural(days, "day")} yet. Explore checks for new titles and
              episodes every hour.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const titlesSubtitle =
    lastVisit === 0
      ? `Arrived in the last ${plural(days, "day")}, newest first`
      : arrivedSinceVisit > 0
        ? `${plural(arrivedSinceVisit, "title")} arrived since your last visit`
        : "Nothing arrived since your last visit";

  return (
    <>
      {data.new_titles.length > 0 && (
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
      )}
      {data.new_episodes.length > 0 && (
        <MediaRail
          shape="poster-lg"
          eyebrow={data.new_titles.length === 0 ? "What's new" : undefined}
          title="New episodes"
          subtitle="Shows that added episodes this week, latest first"
          total={data.new_episodes.length}
        >
          {data.new_episodes.map((item) => (
            <MediaCard key={item.slug} data={newEpisodeCard(item)} size="lg" />
          ))}
        </MediaRail>
      )}
    </>
  );
}
