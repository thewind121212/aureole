import { useState } from "react";
import { RotateCw } from "lucide-react";
import { useActivity } from "@/app/Activity";
import { useCurrentUser } from "@/app/CurrentUser";
import { showCard } from "@/components/media/cardModels";
import { ContinueCard } from "@/components/media/ContinueCard";
import { ExploreCard as MediaCard } from "../explore/AvailableCard";
import { favorites } from "@/components/media/Favorite";
import { useLanguage } from "@/app/Language";
import { MediaRail } from "@/components/media/MediaRail";
import { RailSkeleton } from "@/components/media/RailSkeleton";
import { Notice } from "@/components/feedback/Notice";
import { Button } from "@/components/ui/Button";
import { useSearchLibrary } from "@/pages/search/SearchLibrary";
import { pickFeatured } from "./featured";
import { FeatureBanner } from "./sections/FeatureBanner";
import { ChapterScanBanner } from "./sections/ChapterScanBanner";
import { ExplorePage } from "../explore/ExplorePage";
import styles from "./HomePage.module.scss";

export function HomePage() {
  const { status, error, reload, library, forgetProgress } = useSearchLibrary();
  const { isSuperAdmin, user } = useCurrentUser();
  const vi = useLanguage().language === "vi";
  const [saved] = useState(() => favorites(user?.id));
  const activity = useActivity();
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
    <ExplorePage
      featured={featured}
      libraryLoading={status === "loading"}
      beforeRecommendations={
        <>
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

          {status === "loading" && <RailSkeleton shape="wide" count={4} />}
          {library && library.continueEntries.length > 0 && (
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
          {saved.length > 0 && (
            <MediaRail title={vi ? "Yêu thích" : "Favorites"} total={saved.length}>
              {saved.map(({ key, card }) => <MediaCard key={key} data={card} size="lg" />)}
            </MediaRail>
          )}
          <ChapterScanBanner scan={activity?.chapter_scan} />
        </>
      }
      afterRecommended={
        library && (
          <>
            {library.shows.length > 0 && (
              <MediaRail title="TV Shows" subtitle="Every show on your server." total={library.shows.length}>
                {library.shows.map((show) => (
                  <MediaCard key={show.key} data={showCard(show, library.progressById)} size="lg" />
                ))}
              </MediaRail>
            )}
            <FeatureBanner items={library.items} isSuperAdmin={isSuperAdmin} />
          </>
        )
      }
    />
  );
}
