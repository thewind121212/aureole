import { useId, type CSSProperties } from "react";
import { ArrowDownToLine, Clock, Pause } from "lucide-react";
import { cx } from "@/lib/cx";
import { formatDuration } from "@/lib/format";
import {
  downloadGroupProgress,
  downloadTone,
  type DownloadGroup,
} from "@/lib/library";
import { PosterArt } from "./PosterArt";
import styles from "./DownloadingPosterCard.module.scss";

function phaseWord(phase: DownloadGroup["lead"]["phase"]): string {
  switch (phase) {
    case "importing":
      return "Importing";
    case "downloading":
      return "Downloading";
    case "queued":
      return "Queued";
    case "paused":
      return "Paused";
    case "stalled":
      return "Stalled";
  }
}

/** When the slowest running download in the group should finish, in seconds. */
function groupEta(group: DownloadGroup): number | null {
  const etas = group.downloads
    .filter((d) => d.phase === "downloading" && d.eta_secs && d.eta_secs > 0)
    .map((d) => d.eta_secs as number);
  return etas.length ? Math.max(...etas) : null;
}

/** "45m", "13h 31m", then days so a slow download stays short: "4d 6h", and "99d+" at most. */
function etaShort(secs: number): string {
  const days = Math.floor(secs / 86400);
  if (days < 1) return formatDuration(secs);
  if (days > 99) return "99d+";
  const hours = Math.floor((secs % 86400) / 3600);
  return hours ? `${days}d ${hours}h` : `${days}d`;
}

function captionWord(group: DownloadGroup): string {
  switch (group.lead.phase) {
    case "importing":
      return "Finishing up";
    case "downloading": {
      const eta = groupEta(group);
      return eta ? `Ready in ${etaShort(eta)}` : "Downloading";
    }
    case "queued":
      return "In queue";
    case "paused":
      return "Paused";
    case "stalled":
      return "Waiting";
  }
}

const RING_RADIUS = 26;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/**
 * Frameless 2:3 poster card for a title currently downloading.
 * Uses a frosted center download overlay with a live circular progress ring in
 * ember rose (clearly distinct from the bottom-edge watch progress bar). On hover
 * the ring's icon gives way to the percent, which counts up.
 */
export function DownloadingPosterCard({ group }: { group: DownloadGroup }) {
  const { lead } = group;
  const tone = downloadTone(lead);
  const label = phaseWord(lead.phase);
  const progress = Math.max(0, Math.min(1, downloadGroupProgress(group)));
  const fraction = Math.max(0.06, progress);
  const percent = Math.floor(progress * 100);
  const showPercent = tone !== "waiting";
  const dashOffset = RING_CIRCUMFERENCE * (1 - fraction);
  const Icon = tone === "active" ? ArrowDownToLine : tone === "waiting" ? Clock : Pause;
  // CSS modules here are camelCase only (vite.config.ts): .ring_active is styles.ringActive.
  const toned = (prefix: string) => styles[`${prefix}${tone.charAt(0).toUpperCase()}${tone.slice(1)}`];
  // useId gives characters that break url(#…), so keep only safe ones.
  const gradientId = `ember-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

  return (
    <article className={styles.card}>
      {/* Not a link: clicking a title that is still downloading stays on this page. */}
      <div role="group" className={styles.link} aria-label={`${group.name} — ${label}`}>
        <div className={cx(styles.artWrap, styles[tone])}>
          <div className={styles.posterDim}>
            <PosterArt
              seed={group.name}
              title={group.name}
              caption={lead.year ? String(lead.year) : undefined}
              src={group.poster}
            />
          </div>

          <div className={styles.overlay} aria-hidden>
            <div className={cx(styles.ringWrap, toned("ring"), showPercent && styles.ringHasPct)}>
              <svg className={styles.ringSvg} viewBox="0 0 64 64">
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" className={styles.stopGold} />
                    <stop offset="55%" className={styles.stopRose} />
                    <stop offset="100%" className={styles.stopMagenta} />
                  </linearGradient>
                </defs>
                <circle className={styles.ringTrack} cx="32" cy="32" r={RING_RADIUS} />
                <circle
                  className={styles.ringFill}
                  cx="32"
                  cy="32"
                  r={RING_RADIUS}
                  stroke={tone === "active" ? `url(#${gradientId})` : undefined}
                  strokeDasharray={RING_CIRCUMFERENCE}
                  strokeDashoffset={dashOffset}
                />
              </svg>
              {/* Outer span hides on hover; the inner one pulses. Kept apart because the
                  pulse animation would otherwise keep the icon's opacity at full. */}
              <span className={styles.ringIcon}>
                <span className={cx(styles.ringGlyph, tone === "active" && styles.ringIconActive)}>
                  <Icon />
                </span>
              </span>
              {showPercent && (
                <span className={styles.ringPct} style={{ "--pct-target": percent } as CSSProperties} />
              )}
            </div>

            <span className={cx(styles.overlayLabel, toned("label"))}>{label}</span>
          </div>
        </div>

        <div className={styles.body}>
          <h3 className={styles.title} title={group.name}>
            {group.name}
          </h3>
          <p className={styles.meta}>
            {lead.year && <span>{lead.year}</span>}
            <span className={cx(styles.status, toned("status"))}>{captionWord(group)}</span>
          </p>
        </div>
      </div>
    </article>
  );
}
