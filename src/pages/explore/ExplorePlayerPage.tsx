import { useEffect, useRef, useState } from "react";
import Hls, { Events } from "hls.js";
import { ArrowLeft, ChevronLeft, ChevronRight, RotateCw } from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router";
import { api, type ExploreStreamResponse } from "@/api";
import { paths } from "@/app/paths";
import { Notice } from "@/components/feedback/Notice";
import { Button, ButtonLink } from "@/components/ui/Button";
import styles from "./ExplorePlayerPage.module.scss";

const M3U8 = "application/vnd.apple.mpegurl";

/** Plays an Explore movie or episode straight from the source in the browser, without downloading it. */
export function ExplorePlayerPage() {
  const { slug = "" } = useParams();
  const [searchParams] = useSearchParams();
  const episodeIndex = Math.max(0, Math.floor(Number(searchParams.get("ep")) || 0));

  const [stream, setStream] = useState<ExploreStreamResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setStream(null);
    setError(null);
    api
      .exploreStream(slug, episodeIndex, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setStream(res);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("This title has no stream to play right now.");
      });
    return () => controller.abort();
  }, [slug, episodeIndex, retryTick]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !stream) return;
    if (Hls.isSupported()) {
      const hls = new Hls({ maxBufferLength: 30 });
      hls.on(Events.ERROR, (_event, data) => {
        if (data.fatal) setError("The stream stopped loading. Try again in a moment.");
      });
      hls.loadSource(stream.url);
      hls.attachMedia(video);
      void video.play().catch(() => undefined);
      return () => hls.destroy();
    }
    if (video.canPlayType(M3U8)) {
      video.src = stream.url;
      void video.play().catch(() => undefined);
      return () => {
        video.removeAttribute("src");
        video.load();
      };
    }
    setError("This browser cannot play the stream.");
    return undefined;
  }, [stream]);

  const isSeries = (stream?.episode_count ?? 0) > 1;
  const hasPrev = isSeries && episodeIndex > 0;
  const hasNext = isSeries && stream !== null && episodeIndex < stream.episode_count - 1;

  return (
    <div className={styles.page}>
      <div className={styles.topBar}>
        <Link to={paths.exploreRadio(slug)} className={styles.back}>
          <ArrowLeft aria-hidden /> Back to details
        </Link>
        {stream && (
          <div className={styles.titleBlock}>
            <h1 className={styles.title}>{stream.name}</h1>
            {isSeries && <span className={styles.episode}>{stream.episode_label}</span>}
          </div>
        )}
      </div>

      {error ? (
        <Notice
          kind="error"
          title="Can't play this"
          action={
            <Button variant="secondary" icon={RotateCw} onClick={() => setRetryTick((n) => n + 1)}>
              Try again
            </Button>
          }
        >
          {error}
        </Notice>
      ) : (
        <div className={styles.stage}>
          <video
            ref={videoRef}
            className={styles.video}
            controls
            playsInline
            poster={stream?.backdrop || undefined}
          />
        </div>
      )}

      {isSeries && (
        <div className={styles.episodeNav}>
          {hasPrev ? (
            <ButtonLink to={paths.explorePlay(slug, episodeIndex - 1)} variant="secondary" icon={ChevronLeft}>
              Previous episode
            </ButtonLink>
          ) : (
            <span />
          )}
          <span className={styles.position}>
            {episodeIndex + 1} / {stream?.episode_count}
          </span>
          {hasNext ? (
            <ButtonLink to={paths.explorePlay(slug, episodeIndex + 1)} variant="rose" trailingIcon={ChevronRight}>
              Next episode
            </ButtonLink>
          ) : (
            <span />
          )}
        </div>
      )}

      {stream && (
        <p className={styles.note}>
          Streaming from the source ({stream.server_name}). Nothing is saved to your server, and where you
          stopped is not remembered.
        </p>
      )}
    </div>
  );
}
