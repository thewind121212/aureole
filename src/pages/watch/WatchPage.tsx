import { RotateCw } from "lucide-react";
import { useParams, useSearchParams } from "react-router";
import { paths } from "@/app/paths";
import { FullPageLoader } from "@/components/feedback/FullPageLoader";
import { Notice } from "@/components/feedback/Notice";
import { Button, ButtonLink } from "@/components/ui/Button";
import { useLibrary } from "@/hooks/useLibrary";
import { episodeAfter, episodeBefore, showKey } from "@/lib/library";
import { Player } from "./Player";
import styles from "./WatchPage.module.scss";

export function WatchPage() {
  const { movieId = "" } = useParams();
  const [params] = useSearchParams();
  const { status, error, reload, library } = useLibrary();

  if (status === "loading") return <FullPageLoader label="Opening the player" />;
  const item = library?.items.find((candidate) => candidate.id === movieId);
  if (error || !library || !item) {
    return (
      <div className={styles.message}>
        <Notice
          kind={error ? "error" : "empty"}
          title={error ? "The player could not open." : "This file is not on the server any more."}
          action={
            error ? (
              <Button variant="secondary" icon={RotateCw} onClick={reload}>
                Try again
              </Button>
            ) : (
              <ButtonLink to={paths.home} variant="secondary">
                Back to the library
              </ButtonLink>
            )
          }
        >
          {error?.message ?? "It may have been moved or renamed."}
        </Notice>
      </div>
    );
  }

  const saved = library.progressById.get(item.id);
  const fromStart = params.get("from") === "start";
  const key = showKey(item);
  const show = key ? (library.shows.find((s) => s.key === key) ?? null) : null;
  return (
    <Player
      // A new file is a new player: its own session, progress and tracks.
      key={item.id}
      item={item}
      show={show}
      progressById={library.progressById}
      startSecs={fromStart || !saved || saved.finished ? 0 : saved.resume_secs}
      savedAudioTrack={saved?.audio_track ?? null}
      savedSubtitleTrack={saved?.subtitle_track ?? null}
      prev={episodeBefore(library.items, item)}
      next={episodeAfter(library.items, item)}
      backTo={key ? paths.show(key) : item.kind === "movie" ? paths.movie(item.id) : paths.home}
    />
  );
}
