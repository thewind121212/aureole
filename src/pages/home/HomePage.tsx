import { useMemo, useState } from "react";
import { RotateCw } from "lucide-react";
import { useActivity } from "@/app/Activity";
import { useCurrentUser } from "@/app/CurrentUser";
import { showCard } from "@/components/media/cardModels";
import { ContinueCard } from "@/components/media/ContinueCard";
import { DownloadingPosterCard } from "@/components/media/DownloadingPosterCard";
import { MediaCard } from "@/components/media/MediaCard";
import { MediaRail } from "@/components/media/MediaRail";
import { RailSkeleton } from "@/components/media/RailSkeleton";
import { Notice } from "@/components/feedback/Notice";
import { Button } from "@/components/ui/Button";
import { useSearchLibrary } from "@/pages/search/SearchLibrary";
import { cx } from "@/lib/cx";
import { groupDownloads } from "@/lib/library";
import { pickFeatured } from "./featured";
import { FeatureBanner } from "./sections/FeatureBanner";
import { ChapterScanBanner } from "./sections/ChapterScanBanner";
import { Hero } from "./sections/Hero";
import { LibraryBrowser } from "./sections/LibraryBrowser";
import styles from "./HomePage.module.scss";

export function HomePage() {
  const { status, error, reload, library, forgetProgress } = useSearchLibrary();
  const { isSuperAdmin } = useCurrentUser();
  const activity = useActivity();
  const downloads = activity?.downloads;
  const chapterScan = activity?.chapter_scan;
  const downloadGroups = useMemo(() => groupDownloads(downloads ?? []), [downloads]);
  const pendingMovieDownloads = useMemo(
    () => downloadGroups.filter((g) => g.kind === "movie" && !g.inLibrary),
    [downloadGroups],
  );
  const pendingShowDownloads = useMemo(
    () => downloadGroups.filter((g) => g.kind === "show" && !g.inLibrary),
    [downloadGroups],
  );
  const [forgetting, setForgetting] = useState<string | null>(null);
  const [forgetFailed, setForgetFailed] = useState<string | null>(null);

  const handleForget = async (movieId: string) => {
    setForgetting(movieId);
    setForgetFailed(null);
    try {
      await forgetProgress(movieId);
    } catch (cause) {
      setForgetFailed(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setForgetting(null);
    }
  };

  const featured = library ? pickFeatured(library.items, library.continueEntries) : null;

  return (
    <>
      <Hero
        featured={featured}
        loading={status === "loading"}
      />

      <div className={cx("container", styles.sections)}>
        {error && (
          <Notice
            kind="error"
            title="The library could not be loaded."
            action={
              <Button variant="secondary" icon={RotateCw} onClick={reload}>
                Try again
              </Button>
            }
          >
            {error.message}
          </Notice>
        )}

        {status === "loading" && (
          <>
            <RailSkeleton shape="wide" count={4} />
            <RailSkeleton />
            <RailSkeleton />
          </>
        )}

        {library && (
          <>
            {library.continueEntries.length > 0 && (
              <div>
                <MediaRail
                  title="Continue watching"
                  subtitle="Pick up right where you stopped."
                  total={library.continueEntries.length}
                  shape="wide"
                >
                  {library.continueEntries.map((entry) => (
                    <ContinueCard
                      key={entry.item.id}
                      entry={entry}
                      busy={forgetting === entry.item.id}
                      onForget={handleForget}
                    />
                  ))}
                </MediaRail>
                {forgetFailed && (
                  <Notice kind="error" title="That card could not be removed." className={styles.inlineNotice}>
                    {forgetFailed}
                  </Notice>
                )}
              </div>
            )}

            <ChapterScanBanner scan={chapterScan} />

            <LibraryBrowser
              items={library.items}
              progressById={library.progressById}
              downloadingMovies={pendingMovieDownloads}
            />

            {(library.shows.length > 0 || pendingShowDownloads.length > 0) && (
              <MediaRail
                title="TV Shows"
                subtitle="Every show on your server."
                total={library.shows.length + pendingShowDownloads.length}
              >
                {library.shows.map((show) => (
                  <MediaCard key={show.key} data={showCard(show, library.progressById)} size="lg" />
                ))}
                {pendingShowDownloads.map((group) => (
                  <DownloadingPosterCard key={`dl-${group.titleId}`} group={group} />
                ))}
              </MediaRail>
            )}

            <FeatureBanner items={library.items} isSuperAdmin={isSuperAdmin} />
          </>
        )}
      </div>
    </>
  );
}
