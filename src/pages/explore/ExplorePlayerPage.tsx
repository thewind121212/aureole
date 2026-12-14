import { useLanguage, displayTitle, type Language } from "@/app/Language";
import { useSessionCache } from "@/app/SessionCache";
import { useEffect, useMemo, useState } from "react";
import { RotateCw } from "lucide-react";
import { useParams, useSearchParams } from "react-router";
import { api, type ExploreStreamResponse, type ExploreSeasonEpisodesResponse } from "@/api";
import { paths } from "@/app/paths";
import { useCurrentUser } from "@/app/CurrentUser";
import { Notice } from "@/components/feedback/Notice";
import { Button, ButtonLink } from "@/components/ui/Button";
import { episodeCode, type LibraryItem, type ShowGroup } from "@/lib/library";
import { cx } from "@/lib/cx";
import { WatchSurface } from "../watch/WatchSurface";
import { readStreamProgress } from "../watch/streamPlayback";
import styles from "../watch/WatchPage.module.scss";
import { getCachedRadio } from "./exploreCache";

// The stream response determines which episodes exist. Library IDs from the
// catalog must never redirect a streaming session to a downloaded file.
function streamItems(
  language: Language,
  slug: string,
  stream: ExploreStreamResponse,
  season: ExploreSeasonEpisodesResponse | null,
) {
  const seed = getCachedRadio(slug)?.seed;
  const displayName = seed ? displayTitle(seed, language) : stream.name;
  const series = stream.episode_count > 1 || stream.kind === "show";
  const number = season?.season_num ?? 1;
  const metadata = new Map(season?.episodes.map((ep) => [ep.index, ep]));
  const items = Array.from({ length: Math.max(1, stream.episode_count) }, (_, index): LibraryItem => {
    const ep = metadata.get(index);
    const id = "explore:" + slug + ":" + index;
    const label = index === stream.episode_index ? stream.episode_label : ep?.label;
    const name = series ? ep?.name || label || "Episode " + (index + 1) : displayName;
    const episode = ep?.number ?? index + 1;
    return {
      id,
      explore: { slug, index, count: stream.episode_count, poster: stream.poster, imdb: seed?.imdb_id, rating: seed?.rating, original: seed?.origin_name },
      name,
      kind: series ? "episode" : "movie",
      show: series ? displayName : null,
      season: series ? number : null,
      episode: series ? episode : null,
      episodeCode: series ? episodeCode(number, episode) : null,
      year: seed?.year ?? null,
      quality: null,
      sizeBytes: 0,
      source: { id, title: name, filename: "", size_bytes: 0 },
      title: null,
      still: ep?.still_url || stream.backdrop || null,
      overview: ep?.overview ?? seed?.overview ?? null,
      airDate: ep?.air_date || null,
      runtimeMins: ep?.runtime_mins ?? null,
    };
  });
  const show: ShowGroup | null = series
    ? {
        key: "explore:" + slug,
        name: displayName,
        title: null,
        episodes: items,
        seasons: [number],
        quality: null,
        sizeBytes: 0,
      }
    : null;
  return { items, show };
}

export function ExplorePlayerPage() {
  const { language } = useLanguage();
  const { slug = "" } = useParams();
  const [params] = useSearchParams();
  const requested = Number(params.get("ep"));
  const index = Number.isSafeInteger(requested) && requested >= 0 ? requested : 0;
  const { user } = useCurrentUser();
  const cache = useSessionCache();
  const [stream, setStream] = useState<ExploreStreamResponse | null>(null);
  const [season, setSeason] = useState<ExploreSeasonEpisodesResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setFailed(false);
    const prepared = cache.stream;
    if (
      !retry &&
      prepared &&
      prepared.until > Date.now() &&
      prepared.result.slug === slug &&
      prepared.result.episode_index === index
    ) {
      setStream(prepared.result);
      return;
    }
    api
      .exploreStream(slug, index, signal)
      .then((result) => {
        if (!signal.aborted) setStream(result);
      })
      .catch(() => {
        if (!signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [slug, index, retry, cache]);
  const series = stream && (stream.episode_count > 1 || stream.kind === "show");
  useEffect(() => {
    if (!series) return;
    const controller = new AbortController();
    api
      .exploreEpisodes(slug, undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setSeason(data);
      })
      .catch(() => {
        /* The stream still supplies episode numbers. */
      });
    return () => controller.abort();
  }, [slug, series]);
  const model = useMemo(() => {
    if (!stream) return null;
    const { items, show } = streamItems(language, slug, stream, season);
    const progressById = readStreamProgress(items, user?.id);
    return { items, show, progressById };
  }, [language, slug, stream, season, user?.id]);
  const current = stream?.episode_index ?? 0;
  const item = model?.items[current];
  if (failed)
    return (
      <div className={cx("container", styles.message)}>
        <Notice
          kind="error"
          title="This stream is unavailable."
          action={
            <Button
              icon={RotateCw}
              onClick={() => {
                setFailed(false);
                setStream(null);
                setRetry((n) => n + 1);
              }}
            >
              Try again
            </Button>
          }
        >
          <ButtonLink to={paths.exploreRadio(slug)}>Back to details</ButtonLink>
        </Notice>
      </div>
    );
  if (!model || !item || !stream)
    return (
      <div className={styles.stage}>
        <div className={cx(styles.frame, styles.frameLoading)} role="status">
          <span className="visually-hidden">Opening the stream</span>
        </div>
      </div>
    );
  return (
    <WatchSurface
      item={item}
      show={model.show}
      streamUrl={stream.url}
      progressById={model.progressById}
      startSecs={model.progressById.get(item.id)?.resume_secs ?? 0}
      savedAudioTrack={null}
      savedSubtitleTrack={null}
      prev={model.items[current - 1] ?? null}
      next={model.items[current + 1] ?? null}
      backTo={paths.exploreRadio(slug)}
    />
  );
}
