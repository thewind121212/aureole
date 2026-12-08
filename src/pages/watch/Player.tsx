import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Minus, Plus, RotateCw, SkipForward } from "lucide-react";
import { Link } from "react-router";
import type { AudioTrackResponse } from "@/api";
import { paths } from "@/app/paths";
import { Button, ButtonLink } from "@/components/ui/Button";
import { cx } from "@/lib/cx";
import { headline, type LibraryItem } from "@/lib/library";
import { formatSubtitleOffset, Playback, type Phase, type SubtitleState } from "./playback";
import styles from "./Player.module.scss";

interface PlayerProps {
  item: LibraryItem;
  startSecs: number;
  savedAudioTrack: number | null;
  savedSubtitleTrack: number | null;
  /** The next episode of the show, offered near the end. */
  next: LibraryItem | null;
  backTo: string;
}

/** The top bar fades out after this long without the pointer moving, while playing. */
const CHROME_IDLE_MS = 3_000;
const NEXT_EPISODE_LEAD_SECS = 40;
const SUB_STEP_MS = 100;
const SUB_BIG_STEP_MS = 500;

const emptySubtitles: SubtitleState = {
  tracks: [],
  activeTrackId: null,
  offsetMs: 0,
  dirty: false,
  saving: false,
  notice: null,
};

export function Player({ item, startSecs, savedAudioTrack, savedSubtitleTrack, next, backTo }: PlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const playbackRef = useRef<Playback | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "starting" });
  const [audioTracks, setAudioTracks] = useState<AudioTrackResponse[]>([]);
  const [audioTrack, setAudioTrack] = useState<number | null>(null);
  const [subtitles, setSubtitles] = useState<SubtitleState>(emptySubtitles);
  const [buffering, setBuffering] = useState(false);
  const [paused, setPaused] = useState(true);
  const [nearEnd, setNearEnd] = useState(false);
  const [chromeAwake, setChromeAwake] = useState(true);
  const idleTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const playback = new Playback(
      video,
      { movieId: item.id, startSecs, audioTrack: savedAudioTrack, subtitleTrack: savedSubtitleTrack },
      {
        onPhase: setPhase,
        onSession: (session) => {
          setAudioTracks(session.audio_tracks);
          setAudioTrack(session.audio_track);
        },
        onSubtitles: setSubtitles,
      },
    );
    playbackRef.current = playback;
    playback.start();
    video.focus({ preventScroll: true });
    return () => {
      playback.dispose();
      playbackRef.current = null;
    };
    // The saved choices only matter for the first start; the key on <Player> renews it per file.
  }, [item.id]);

  const wake = useCallback(() => {
    setChromeAwake(true);
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => setChromeAwake(false), CHROME_IDLE_MS);
  }, []);
  useEffect(() => () => window.clearTimeout(idleTimer.current), []);

  const onTimeUpdate = () => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration)) return;
    const close = video.duration - video.currentTime <= NEXT_EPISODE_LEAD_SECS;
    if (close !== nearEnd) setNearEnd(close);
  };

  const title = headline(item);
  const subtitle = item.kind === "episode" ? `${item.episodeCode} · ${item.name}` : item.year ? String(item.year) : null;
  const showChrome = chromeAwake || paused || phase.kind !== "playing" || subtitles.dirty;

  return (
    <div className={cx(styles.player, !showChrome && styles.idle)} onPointerMove={wake} onPointerDown={wake}>
      <video
        ref={videoRef}
        className={styles.video}
        controls
        playsInline
        preload="auto"
        poster={item.still ?? item.title?.backdrop_url ?? undefined}
        onWaiting={() => setBuffering(true)}
        onPlaying={() => setBuffering(false)}
        onCanPlay={() => setBuffering(false)}
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
        onEnded={() => setNearEnd(true)}
        onTimeUpdate={onTimeUpdate}
      />

      <header className={styles.top}>
        <Link to={backTo} className={styles.back} aria-label="Back">
          <ArrowLeft aria-hidden />
        </Link>
        <div className={styles.heading}>
          <h1 className={styles.title}>{title}</h1>
          {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
        </div>

        <div className={styles.controls}>
          {audioTracks.length > 1 && (
            <label className={styles.selectWrap}>
              <span className="visually-hidden">Audio track</span>
              <select
                value={audioTrack ?? ""}
                onChange={(event) => {
                  wake();
                  void playbackRef.current?.switchAudio(Number(event.target.value));
                }}
              >
                {audioTracks.map((track) => (
                  <option key={track.track_id} value={track.track_id}>
                    {track.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          {subtitles.tracks.length > 0 && (
            <label className={styles.selectWrap}>
              <span className="visually-hidden">Subtitles</span>
              <select
                value={subtitles.activeTrackId ?? ""}
                onChange={(event) => {
                  wake();
                  const value = event.target.value;
                  playbackRef.current?.selectSubtitleTrack(value === "" ? null : Number(value));
                }}
              >
                <option value="">CC: Off</option>
                {subtitles.tracks.map((track) => (
                  <option key={track.track_id} value={track.track_id}>
                    CC: {track.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          {subtitles.activeTrackId !== null && (
            <div className={styles.subSync} role="group" aria-label="Subtitle timing">
              <button
                type="button"
                className={styles.syncButton}
                aria-label="Subtitles earlier"
                title="Earlier 0.1s (Shift-click: 0.5s)"
                onClick={(event) => {
                  wake();
                  playbackRef.current?.nudgeSubtitleOffset(-(event.shiftKey ? SUB_BIG_STEP_MS : SUB_STEP_MS));
                }}
              >
                <Minus aria-hidden />
              </button>
              <button
                type="button"
                className={cx(styles.syncOffset, subtitles.dirty && styles.syncDirty)}
                title="Subtitle timing, saved for everyone. Click to reset to 0.0s."
                onClick={() => {
                  wake();
                  playbackRef.current?.setSubtitleOffset(0);
                }}
              >
                {formatSubtitleOffset(subtitles.offsetMs)}
              </button>
              <button
                type="button"
                className={styles.syncButton}
                aria-label="Subtitles later"
                title="Later 0.1s (Shift-click: 0.5s)"
                onClick={(event) => {
                  wake();
                  playbackRef.current?.nudgeSubtitleOffset(event.shiftKey ? SUB_BIG_STEP_MS : SUB_STEP_MS);
                }}
              >
                <Plus aria-hidden />
              </button>
            </div>
          )}
        </div>
      </header>

      {subtitles.notice && (
        <div className={styles.toast} role="status" aria-live="polite">
          {subtitles.notice}
        </div>
      )}

      {(phase.kind === "starting" || (buffering && phase.kind === "playing")) && (
        <div className={styles.spinner} role="status">
          <span aria-hidden className={styles.ring} />
          <span className="visually-hidden">{phase.kind === "starting" ? "Starting the stream" : "Loading"}</span>
        </div>
      )}

      {(phase.kind === "busy" || phase.kind === "failed") && (
        <div className={styles.overlay}>
          <div className={styles.card} role="alert">
            <p className={styles.cardTitle}>
              {phase.kind === "busy" ? "The server is busy, try again in a moment." : "Playback stopped."}
            </p>
            <p className={styles.cardText}>
              {phase.kind === "busy"
                ? "Every stream slot is in use by someone else watching right now."
                : phase.message}
            </p>
            <div className={styles.cardActions}>
              <Button icon={RotateCw} onClick={() => playbackRef.current?.retry()}>
                Try again
              </Button>
              <ButtonLink to={backTo} variant="secondary">
                Back
              </ButtonLink>
            </div>
          </div>
        </div>
      )}

      {next && nearEnd && phase.kind === "playing" && (
        <aside className={styles.next} aria-label="Next episode">
          <p className={styles.nextLabel}>Next episode</p>
          <p className={styles.nextName}>
            {next.episodeCode} · {next.name}
          </p>
          <ButtonLink to={paths.watch(next.id)} replace size="sm" trailingIcon={SkipForward}>
            Play next
          </ButtonLink>
        </aside>
      )}
    </div>
  );
}
