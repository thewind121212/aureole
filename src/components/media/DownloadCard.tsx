import type { ReactNode } from "react";
import { ArrowDownToLine, Clock, Pause } from "lucide-react";
import { Link } from "react-router";
import { paths } from "@/app/paths";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { cx } from "@/lib/cx";
import {
  downloadGroupDetail,
  downloadGroupProgress,
  downloadGroupStatus,
  downloadTimeLeft,
  downloadTone,
  type DownloadGroup,
} from "@/lib/library";
import { PosterArt } from "./PosterArt";
import styles from "./DownloadCard.module.scss";

/**
 * A title HolyArrs is bringing to the server, with how far it is. A show
 * that already has episodes opens its page; anything else is not on the
 * server yet, so the card is not a link.
 */
export function DownloadCard({ group }: { group: DownloadGroup }) {
  const { lead } = group;
  const tone = downloadTone(lead);
  const status = downloadGroupStatus(group);
  const detail = downloadGroupDetail(group);
  const timeLeft = downloadTimeLeft(lead);
  const Icon = tone === "active" ? ArrowDownToLine : tone === "waiting" ? Clock : Pause;
  const label = `${group.name}: ${status}`;

  const body = (
    <>
      <div className={styles.artWrap}>
        <PosterArt ratio="wide" seed={group.name} src={group.backdrop ?? group.poster} />
        <span className={cx(styles.badge, styles[tone])}>
          <Icon aria-hidden />
        </span>
        <ProgressBar
          className={cx(styles.progress, styles[`bar-${tone}`])}
          value={downloadGroupProgress(group) * 100}
          label={status}
        />
      </div>
      <div className={styles.info}>
        <h3 className={styles.title}>{group.name}</h3>
        {detail && <p className={styles.detail}>{detail}</p>}
        <p className={cx(styles.status, styles[tone])}>
          {status}
          {timeLeft && group.downloads.length === 1 ? ` · ${timeLeft}` : null}
        </p>
      </div>
    </>
  );

  return (
    <article className={styles.card}>
      {group.inLibrary && group.kind === "show" ? (
        <CardLink to={paths.show(String(group.titleId))} label={label}>
          {body}
        </CardLink>
      ) : (
        <div className={styles.static} aria-label={label}>
          {body}
        </div>
      )}
    </article>
  );
}

function CardLink({ to, label, children }: { to: string; label: string; children: ReactNode }) {
  return (
    <Link to={to} className={styles.link} aria-label={label}>
      {children}
    </Link>
  );
}
