import { useId, type CSSProperties } from "react";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { paths } from "@/app/paths";
import { PosterArt } from "@/components/media/PosterArt";
import { Button, ButtonLink } from "@/components/ui/Button";
import { scrollToSection } from "@/lib/dom";
import { headline, posterOf, type LibraryItem } from "@/lib/library";
import { LIBRARY_SECTION_ID } from "../sectionIds";
import styles from "./FeatureBanner.module.scss";

interface FeatureBannerProps {
  items: readonly LibraryItem[];
  isSuperAdmin: boolean;
}

const FAN_SIZE = 5;

export function FeatureBanner({ items, isSuperAdmin }: FeatureBannerProps) {
  const titleId = useId();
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
          <Button variant="light" size="sm" trailingIcon={ArrowRight} onClick={() => scrollToSection(LIBRARY_SECTION_ID)}>
            Browse the library
          </Button>
          {isSuperAdmin && (
            <ButtonLink to={paths.admin} variant="secondary" size="sm" icon={ShieldCheck}>
              Manage accounts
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
