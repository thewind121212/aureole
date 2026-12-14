import { isIPhone } from "@/components/player/iphone";
import { useExpandedPlayer } from "@/components/player/landscape";
import landscape from "@/components/player/landscape.module.scss";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, RotateCw, Search } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router";
import { api, type LiveChannel } from "@/api";
import { paths } from "@/app/paths";
import { Notice } from "@/components/feedback/Notice";
import { PlayerSlot } from "@/components/player/NowPlaying";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { useAsync } from "@/hooks/useAsync";
import { cx } from "@/lib/cx";
import {
  channelAfter,
  matchesSearch,
  onAirAt,
  programmeProgress,
  rememberChannel,
  timeLeft,
  timeOfDay,
  timeRange,
} from "@/lib/live";
import { ChannelLogo } from "./ChannelLogo";
import { useLiveChannels } from "./useLiveChannels";
import styles from "./LiveWatchPage.module.scss";

const UP_NEXT_HOURS = 12;

// The player plays from the app's frame, not this page; fetch it with the page.
void import("./LivePlayer");

/** One channel playing under the navbar, with its guide and the other channels beside it. */
export function LiveWatchPage() {
  const { channelId = "" } = useParams();
  const navigate = useNavigate();
  const [expanded, setExpanded] = useExpandedPlayer(false);
  const { status, data, error, reload, now } = useLiveChannels();
  const channels = useMemo(() => data?.channels ?? [], [data]);
  const found = channels.find((candidate) => candidate.id === channelId);
  // Keep the last channel while a refresh briefly has none, so the player never blinks.
  const kept = useRef<LiveChannel | null>(null);
  if (found) kept.current = found;
  const channel = found ?? (kept.current?.id === channelId ? kept.current : undefined);

  const shownId = channel?.id;
  useEffect(() => {
    if (shownId) rememberChannel(shownId);
  }, [shownId]);

  // Flipping channels replaces the address, so Back returns to the Live TV page.
  const open = useCallback(
    (target: LiveChannel | null | undefined) => {
      if (target && target.id !== channelId) navigate(paths.liveChannel(target.id), { replace: true });
    },
    [channelId, navigate],
  );
  const step = useCallback((by: 1 | -1) => open(channelAfter(channels, channelId, by)), [channels, channelId, open]);
  const pickNumber = useCallback(
    (number: number) => open(channels.find((candidate) => candidate.number === number)),
    [channels, open],
  );

  if (status === "loading" && !channel) {
    return (
      <div className={styles.stage}>
        <div className={cx(styles.frame, styles.frameLoading)} role="status">
          <span className="visually-hidden">Opening Live TV</span>
        </div>
      </div>
    );
  }
  if (!channel) {
    return (
      <div className={cx("container", styles.message)}>
        <Notice
          kind={error ? "error" : "empty"}
          title={error ? "Live TV could not open." : data && !data.configured ? "Live TV is not set up on this server." : "There is no such channel."}
          action={
            error ? (
              <Button variant="secondary" icon={RotateCw} onClick={reload}>
                Try again
              </Button>
            ) : (
              <ButtonLink to={paths.live} variant="secondary">
                All channels
              </ButtonLink>
            )
          }
        >
          {error?.message ?? "It may have left the channel list."}
        </Notice>
      </div>
    );
  }

  const onAir = onAirAt(channel, now);
  return (
    <>
      <div className={cx(styles.stage, expanded && landscape.stage)}>
        <div data-landscape-player={isIPhone && expanded || undefined} className={cx(styles.frame, expanded && landscape.frame)}>
          <PlayerSlot
            spec={{
              kind: "live",
              path: paths.liveChannel(channel.id),
              props: { channel, expanded, setExpanded, programme: onAir.now, onStep: step, onNumber: pickNumber },
            }}
          />
        </div>
      </div>

      <div className={cx("container", styles.layout)}>
        <section className={styles.info} aria-labelledby="live-channel-name">
          <Link to={paths.live} className={styles.back}>
            <ArrowLeft aria-hidden /> All channels
          </Link>
          <div className={styles.channelHead}>
            <ChannelLogo channel={channel} size="lg" />
            <div className={styles.channelText}>
              <p className={styles.eyebrow}>
                <span className={styles.liveDot} aria-hidden /> Live · Channel {channel.number}
              </p>
              <h1 id="live-channel-name" className={styles.channelName}>
                {channel.name}
              </h1>
              {channel.group && <Badge>{channel.group}</Badge>}
            </div>
          </div>

          {onAir.now ? (
            <div className={styles.now}>
              <p className={styles.sectionLabel}>On now</p>
              <h2 className={styles.nowTitle}>{onAir.now.title}</h2>
              <div className={styles.nowMeta}>
                <span>{timeRange(onAir.now)}</span>
                <span aria-hidden>·</span>
                <span>{timeLeft(onAir.now, now)}</span>
                {onAir.now.category && <Badge tone="accent">{onAir.now.category}</Badge>}
              </div>
              <div className={styles.nowTrack} aria-hidden>
                <span style={{ width: `${programmeProgress(onAir.now, now) * 100}%` }} />
              </div>
              {onAir.now.description && <p className={styles.description}>{onAir.now.description}</p>}
            </div>
          ) : (
            <p className={styles.noGuide}>
              {channel.has_guide ? "The guide lists nothing on this channel right now." : "The TV guide has no listings for this channel."}
            </p>
          )}

          {channel.has_guide && <UpNext channelId={channel.id} now={now} />}
        </section>

        <ChannelList channels={channels} current={channel.id} now={now} playing={data?.tuners.playing ?? []} />
      </div>
    </>
  );
}

/** The programmes after the current one. */
function UpNext({ channelId, now }: { channelId: string; now: number }) {
  // Reloads once an hour, not on every clock tick.
  const hour = Math.floor(now / 3600);
  const guide = useAsync(
    (signal) => api.liveGuide({ channel: channelId, from: hour * 3600, to: (hour + UP_NEXT_HOURS) * 3600 }, signal),
    [channelId, hour],
  );
  const upcoming = (guide.data?.channels[0]?.programmes ?? []).filter((programme) => programme.start > now).slice(0, 8);
  if (upcoming.length === 0) return null;
  return (
    <div className={styles.upNext}>
      <p className={styles.sectionLabel}>Up next</p>
      <ol className={styles.schedule}>
        {upcoming.map((programme) => (
          <li key={programme.start} className={styles.slot}>
            <span className={styles.slotTime}>{timeOfDay(programme.start)}</span>
            <span className={styles.slotBody}>
              <span className={styles.slotTitle}>{programme.title}</span>
              {programme.description && <span className={styles.slotText}>{programme.description}</span>}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

interface ChannelListProps {
  channels: readonly LiveChannel[];
  current: string;
  now: number;
  playing: readonly string[];
}

/** Every channel beside the player, to switch with one tap. */
function ChannelList({ channels, current, now, playing }: ChannelListProps) {
  const [query, setQuery] = useState("");
  const search = useDeferredValue(query);
  const listRef = useRef<HTMLOListElement>(null);
  const shown = useMemo(() => channels.filter((channel) => matchesSearch(channel, search)), [channels, search]);
  const on = useMemo(() => new Set(playing), [playing]);

  // Bring the playing channel into view inside the list, without scrolling the page.
  useEffect(() => {
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>("[aria-current='true']");
    if (list && row) list.scrollTop = row.offsetTop - list.clientHeight / 2 + row.clientHeight / 2;
  }, [current]);

  return (
    <aside className={styles.side} aria-label="Channels">
      <div className={styles.sideHead}>
        <p className={styles.sectionLabel}>Channels</p>
        <label className={styles.filter}>
          <Search aria-hidden />
          <span className="visually-hidden">Find a channel</span>
          <input
            type="search"
            autoComplete="off"
            placeholder="Find a channel…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      </div>
      <ol ref={listRef} className={styles.list}>
        {shown.map((channel) => {
          const programme = onAirAt(channel, now).now;
          const isCurrent = channel.id === current;
          return (
            <li key={channel.id}>
              <Link
                to={paths.liveChannel(channel.id)}
                replace
                aria-current={isCurrent ? "true" : undefined}
                className={cx(styles.row, isCurrent && styles.rowCurrent)}
              >
                <span className={styles.rowNumber}>{channel.number}</span>
                <ChannelLogo channel={channel} size="sm" />
                <span className={styles.rowText}>
                  <span className={styles.rowName}>
                    {channel.name}
                    {on.has(channel.id) && !isCurrent && <span className={styles.rowOn} title="Starts at once" />}
                  </span>
                  <span className={styles.rowProgramme}>{programme?.title ?? " "}</span>
                  {programme && (
                    <span className={styles.rowTrack} aria-hidden>
                      <span style={{ width: `${programmeProgress(programme, now) * 100}%` }} />
                    </span>
                  )}
                </span>
              </Link>
            </li>
          );
        })}
        {shown.length === 0 && <li className={styles.listEmpty}>No channel matches.</li>}
      </ol>
    </aside>
  );
}
