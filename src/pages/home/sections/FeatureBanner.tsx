import { useId, type CSSProperties } from "react";
import { ArrowRight } from "lucide-react";
import { useCurrentUser } from "@/app/CurrentUser";
import { paths } from "@/app/paths";
import { PosterArt } from "@/components/media/PosterArt";
import { ButtonLink } from "@/components/ui/Button";
import { headline, posterOf, type LibraryItem } from "@/lib/library";
import styles from "./FeatureBanner.module.scss";

interface FeatureBannerProps {
  items: readonly LibraryItem[];
}

const FAN_SIZE = 5;

export function FeatureBanner({ items }: FeatureBannerProps) {
  const titleId = useId();
  const { can } = useCurrentUser();
  // One card per movie or show, the ones with a real poster first.
  const byTitle = new Map<string, string | null>();
  for (const item of items) {
    const title = headline(item);
    if (!byTitle.get(title)) byTitle.set(title, posterOf(item));
  }
  const showcase = [...byTitle]
    .sort(([, a], [, b]) => Number(b !== null) - Number(a !== null))
    .slice(0, FAN_SIZE);
  const middle = (showcase.length - 1) / 2;

  return (
    <section className={styles.banner} aria-labelledby={titleId}>
      <div className={styles.copy}>
        <p className={styles.eyebrow}>How Aureole works</p>
        <h2 id={titleId} className={styles.title}>
          Less buffering.
          <br />
          <span>More watching.</span>
        </h2>
        <p className={styles.text}>
          Aureole streams straight from your own server. It picks the best quality your connection can hold, and
          remembers where everyone in the house stopped.
        </p>
        <div className={styles.actions}>
          {can("explore") ? (
            <ButtonLink variant="light" size="sm" trailingIcon={ArrowRight} to={paths.allMovie}>
              All Movie
            </ButtonLink>
          ) : (
            <ButtonLink variant="light" size="sm" trailingIcon={ArrowRight} to={paths.movies}>
              Movies
            </ButtonLink>
          )}
        </div>
      </div>

      <div aria-hidden className={styles.fan}>
        {showcase.map(([title, poster], index) => {
          const offset = index - middle;
          const style = { "--offset": offset, "--distance": Math.abs(offset) } as CSSProperties;
          return (
            <div key={title} className={styles.fanCard} style={style}>
              <PosterArt seed={title} title={title} src={poster} />
            </div>
          );
        })}
      </div>
    </section>
  );
}
