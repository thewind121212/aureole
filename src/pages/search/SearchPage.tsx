import { useCurrentUser } from "@/app/CurrentUser";
import { FilmResults } from "./FilmResults";
import { Local, useLanguage } from "@/app/Language";
import { ExploreGridSkeleton } from "../explore/ExploreSkeletons";
import { useLocation, useSearchParams } from "react-router";
import { Notice } from "@/components/feedback/Notice";
import { ExploreCard as MediaCard } from "../explore/AvailableCard";
import { MediaRail } from "@/components/media/MediaRail";
import { Button } from "@/components/ui/Button";
import { ChoiceGroup } from "@/components/ui/ChoiceGroup";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { cx } from "@/lib/cx";
import { exploreToMediaCard } from "../explore/exploreCard";
import styles from "../explore/ExplorePage.module.scss";
import { GlobalSearch } from "./GlobalSearch";
import { KIND_CHOICES } from "./SearchLibrary";
import { useResults } from "./useResults";
import type { ExploreKind } from "@/api";

export function SearchPage() {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const { user, can } = useCurrentUser();
  const vi = useLanguage().language === "vi";
  const taste = params.get("mode") === "taste" && can("ai_search");
  const prompt = location.state?.owner === user?.id ? location.state?.prompt : "";
  const q = taste ? (typeof prompt === "string" ? prompt.trim() : "") : params.get("q")?.trim() ?? "";
  const kind = KIND_CHOICES.find((k) => k.value === params.get("kind"))?.value ?? "all";
  return (
    <div className={cx("container", styles.page)}>
      <GlobalSearch key={JSON.stringify([taste, q])} initial={q} taste={taste} />
      {taste ? (
        <FilmResults key={location.key} prompt={q} />
      ) : (
        <>
          <h1 className={q ? styles.title : "visually-hidden"}>
            {q ? (vi ? `Kết quả cho “${q}”` : `Results for “${q}”`) : <Local text="Search" />}
          </h1>
          {q && (
            <>
              <ChoiceGroup choices={KIND_CHOICES} value={kind} label="Format" onChange={(kind) => setParams({ q, kind })} />
              <Results key={location.key} q={q} kind={kind} />
            </>
          )}
        </>
      )}
    </div>
  );
}
function Results({ q, kind }: { q: string; kind: ExploreKind }) {
  const { owned, downloads, more, loading, error, libraryError, loadMore, hasMore, retry } = useResults(q, kind);
  return (
    <>
      {libraryError && <Notice title="Your library could not be loaded." />}
      {owned.length > 0 && (
        <MediaRail title="In your library" total={owned.length} shape="poster-lg">
          {owned.map(({ card }) => (
            <MediaCard key={card.to} data={{ ...card, actionLabel: "Details" }} size="lg" />
          ))}
        </MediaRail>
      )}
      {downloads.length > 0 && (
        <MediaRail title="Downloading" total={downloads.length} shape="poster-lg">
          {downloads.map(({ card }) => <MediaCard key={card.id} data={card} size="lg" />)}
        </MediaRail>
      )}
      {more.length > 0 && (
        <section className={styles.section}>
          <SectionHeader title="More from Explore" />
          <ul className={styles.grid}>
            {more.map((t) => (
              <li key={t.slug}>
                <MediaCard data={exploreToMediaCard(t)} size="lg" />
              </li>
            ))}
          </ul>
        </section>
      )}
      {loading ? (
        more.length ? (
          <p role="status">Searching…</p>
        ) : (
          <ExploreGridSkeleton label="Searching titles" />
        )
      ) : error ? (
        <Notice title="Explore could not be loaded." action={<Button onClick={retry}><Local text="Try again"/></Button>} />
      ) : hasMore ? (
        <Button variant="secondary" onClick={loadMore}>
          Load more
        </Button>
      ) : (
        !libraryError &&
        !owned.length &&
        !downloads.length &&
        !more.length && <Notice title="No matches found.">Try another title or format.</Notice>
      )}
    </>
  );
}
