import type { ReactNode } from "react";
import { Info, Play } from "lucide-react";
import { Local } from "@/app/Language";
import { ButtonLink } from "@/components/ui/Button";
import { Rating } from "./TitleMetadata";
import styles from "./Hero.module.scss";

interface Props {
  heading?: "h1" | "h2";
  titleId?: string;
  title: string;
  score?: number | null;
  year?: number | null;
  kind: string;
  episode?: string | null;
  playTo?: string;
  resume?: boolean;
  detailsTo?: string | null;
  controls?: ReactNode;
}

export function MobileSpotlight({
  heading: Heading = "h1", titleId, title, score, year, kind, episode, playTo, resume, detailsTo, controls,
}: Props) {
  return (
    <>
      <Heading id={titleId} className={styles.title}>{title}</Heading>
      <ul className={styles.meta}>
        <li><Rating score={score} /></li>
        {year != null && year > 0 && <li>{year}</li>}
        <li><Local text={kind} /></li>
        {episode && <li>{episode}</li>}
      </ul>
      <div className={styles.actions}>
        {playTo && (
          <ButtonLink to={playTo} icon={Play}>
            {resume ? "Resume" : "Play now"}
          </ButtonLink>
        )}
        {detailsTo && (
          <ButtonLink to={detailsTo} variant={playTo ? "secondary" : "primary"} icon={Info}>
            Details
          </ButtonLink>
        )}
        {controls}
      </div>
    </>
  );
}
