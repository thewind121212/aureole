import { useEffect, useMemo, useRef, type CSSProperties } from "react";
import { useNavigate } from "react-router";
import { RotateCw } from "lucide-react";
import { api, type LiveChannel, type LiveProgramme } from "@/api";
import { paths } from "@/app/paths";
import { Notice } from "@/components/feedback/Notice";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAsync } from "@/hooks/useAsync";
import { cx } from "@/lib/cx";
import { timeOfDay, timeRange } from "@/lib/live";
import { ChannelLogo } from "./ChannelLogo";
import styles from "./GuideGrid.module.scss";

const HALF_HOUR = 30 * 60;
/** The guide opens half an hour back and runs this far ahead. */
const HOURS_AHEAD = 8;

interface GuideGridProps {
  channels: readonly LiveChannel[];
  now: number;
}

/**
 * A timeline of the hours ahead: one row per channel, programmes laid out by
 * time, and a line at the current moment. Picking a row opens the channel.
 */
export function GuideGrid({ channels, now }: GuideGridProps) {
  const navigate = useNavigate();
  const scrollerRef = useRef<HTMLDivElement>(null);
  // The window moves only on the half hour, so the guide is not reloaded every tick.
  const from = Math.floor(now / HALF_HOUR) * HALF_HOUR - HALF_HOUR;
  const to = from + HALF_HOUR + HOURS_AHEAD * 3600;
  const guide = useAsync((signal) => api.liveGuide({ from, to }, signal), [from, to]);

  const byChannel = useMemo(() => {
    const map = new Map<string, LiveProgramme[]>();
    for (const entry of guide.data?.channels ?? []) map.set(entry.id, entry.programmes);
    return map;
  }, [guide.data]);

  const ticks = useMemo(() => {
    const list: number[] = [];
    for (let time = from; time < to; time += HALF_HOUR) list.push(time);
    return list;
  }, [from, to]);

  // Opens with "now" in view, a little in from the left edge.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || guide.status !== "success") return;
    const perSecond = readScale(scroller);
    scroller.scrollLeft = Math.max(0, (now - from - 15 * 60) * perSecond);
    // Only on load: later ticks must not pull the guide back while the viewer
    // scrolls it, so `now` is left out on purpose.
  }, [guide.status, from]);

  if (guide.status === "error") {
    return (
      <Notice
        kind="error"
        title="The TV guide could not load."
        action={
          <Button variant="secondary" icon={RotateCw} onClick={guide.reload}>
            Try again
          </Button>
        }
      >
        {guide.error.message}
      </Notice>
    );
  }

  const span = to - from;
  const nowAt = ((now - from) / span) * 100;
  return (
    <div className={styles.frame}>
      <div
        ref={scrollerRef}
        className={styles.scroller}
        style={{ "--span-hours": span / 3600 } as CSSProperties}
      >
        <div className={styles.timeline}>
          <div className={styles.ruler}>
            <div className={styles.corner}>Channel</div>
            <div className={styles.ticks}>
              {ticks.map((time) => (
                <span key={time} className={styles.tick} style={{ left: `${((time - from) / span) * 100}%` }}>
                  {timeOfDay(time)}
                </span>
              ))}
              {nowAt >= 0 && nowAt <= 100 && (
                <span className={styles.nowFlag} style={{ left: `${nowAt}%` }}>
                  {timeOfDay(now)}
                </span>
              )}
            </div>
          </div>

          {channels.map((channel) => {
            const programmes = byChannel.get(channel.id) ?? [];
            const open = () => navigate(paths.liveChannel(channel.id));
            return (
              <div key={channel.id} className={styles.row}>
                <button type="button" className={styles.channel} onClick={open} title={`Watch ${channel.name}`}>
                  <ChannelLogo channel={channel} size="sm" />
                  <span className={styles.channelText}>
                    <span className={styles.channelNumber}>{channel.number}</span>
                    <span className={styles.channelName}>{channel.name}</span>
                  </span>
                </button>
                <div className={styles.lane}>
                  {guide.status === "loading" ? (
                    <Skeleton className={styles.laneSkeleton} />
                  ) : programmes.length === 0 ? (
                    <button type="button" className={cx(styles.block, styles.empty)} onClick={open} style={{ left: 0, right: 0 }}>
                      <span className={styles.blockInner}>
                        <span className={styles.blockTitle}>{channel.name}</span>
                        <span className={styles.blockTime}>No guide for this channel</span>
                      </span>
                    </button>
                  ) : (
                    programmes.map((programme) => {
                      const start = Math.max(programme.start, from);
                      const stop = Math.min(programme.stop, to);
                      const live = programme.start <= now && now < programme.stop;
                      const past = programme.stop <= now;
                      return (
                        <button
                          key={programme.start}
                          type="button"
                          onClick={open}
                          className={cx(styles.block, live && styles.live, past && styles.past)}
                          style={{
                            left: `${((start - from) / span) * 100}%`,
                            width: `${((stop - start) / span) * 100}%`,
                          }}
                          title={`${programme.title}\n${timeRange(programme)}${programme.description ? `\n\n${programme.description}` : ""}`}
                        >
                          <span className={styles.blockInner}>
                            <span className={styles.blockTitle}>{programme.title}</span>
                            <span className={styles.blockTime}>{timeRange(programme)}</span>
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
          {nowAt >= 0 && nowAt <= 100 && (
            <div className={styles.nowLine} style={{ "--now-ratio": nowAt / 100 } as CSSProperties} aria-hidden />
          )}
        </div>
      </div>
    </div>
  );
}

/** Pixels per second of the timeline, from its laid-out width. */
function readScale(scroller: HTMLElement): number {
  const lane = scroller.querySelector<HTMLElement>(`.${styles.ticks}`);
  const span = Number(getComputedStyle(scroller).getPropertyValue("--span-hours")) * 3600;
  if (!lane || !span) return 0;
  return lane.getBoundingClientRect().width / span;
}
