import { Link } from "react-router";
import type { LiveChannel } from "@/api";
import { paths } from "@/app/paths";
import { cx } from "@/lib/cx";
import { onAirAt, programmeProgress, timeLeft, timeOfDay } from "@/lib/live";
import { ChannelLogo } from "./ChannelLogo";
import styles from "./ChannelCard.module.scss";

interface ChannelCardProps {
  channel: LiveChannel;
  now: number;
  /** A tuner is already on this channel, so it starts at once. */
  playing: boolean;
}

export function ChannelCard({ channel, now, playing }: ChannelCardProps) {
  const onAir = onAirAt(channel, now);
  const current = onAir.now;
  const progress = current ? programmeProgress(current, now) : 0;
  return (
    <Link to={paths.liveChannel(channel.id)} className={styles.card} aria-label={label(channel, current?.title)}>
      <ChannelLogo channel={channel} className={styles.logo} />
      <span className={styles.body}>
        <span className={styles.head}>
          <span className={styles.number}>{channel.number}</span>
          <span className={styles.name}>{channel.name}</span>
          {playing && (
            <span className={styles.playing} title="Someone is watching; it starts at once">
              On
            </span>
          )}
        </span>
        {current ? (
          <>
            <span className={styles.title}>{current.title}</span>
            <span className={styles.track} aria-hidden>
              <span className={styles.fill} style={{ width: `${progress * 100}%` }} />
            </span>
            <span className={styles.meta}>
              {timeOfDay(current.start)} – {timeOfDay(current.stop)} · {timeLeft(current, now)}
            </span>
          </>
        ) : (
          <span className={cx(styles.title, styles.quiet)}>
            {channel.has_guide ? "Nothing listed right now" : "No guide for this channel"}
          </span>
        )}
        {onAir.next && (
          <span className={styles.next}>
            <span className={styles.nextLabel}>Next</span> {timeOfDay(onAir.next.start)} {onAir.next.title}
          </span>
        )}
      </span>
    </Link>
  );
}

function label(channel: LiveChannel, title: string | undefined): string {
  const base = `Watch ${channel.number} ${channel.name}`;
  return title ? `${base}, now: ${title}` : base;
}
