import { useDeferredValue, useMemo, useState } from "react";
import { Play, RotateCw, Search } from "lucide-react";
import { Link } from "react-router";
import type { LiveChannel, LiveChannelsResponse } from "@/api";
import { paths } from "@/app/paths";
import { Notice } from "@/components/feedback/Notice";
import { Button } from "@/components/ui/Button";
import { ChoiceGroup } from "@/components/ui/ChoiceGroup";
import { Skeleton } from "@/components/ui/Skeleton";
import { cx } from "@/lib/cx";
import { plural } from "@/lib/format";
import { channelGroups, groupOf, lastChannel, matchesSearch, onAirAt, programmeProgress, timeLeft, timeOfDay } from "@/lib/live";
import { ChannelCard } from "./ChannelCard";
import { ChannelLogo } from "./ChannelLogo";
import { GuideGrid } from "./GuideGrid";
import { useLiveChannels } from "./useLiveChannels";
import styles from "./LivePage.module.scss";

type View = "channels" | "guide";
const VIEW_KEY = "aureole.live.view";
const ALL = "all";

function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === "guide" ? "guide" : "channels";
  } catch {
    return "channels";
  }
}

/** Every channel with what is on now, as cards or as a TV guide. */
export function LivePage() {
  const { status, data, error, reload, now } = useLiveChannels();
  const [view, setView] = useState<View>(readView);
  const [group, setGroup] = useState(ALL);
  const [query, setQuery] = useState("");
  const search = useDeferredValue(query);

  const channels = data?.channels ?? [];
  const groups = useMemo(() => channelGroups(channels), [channels]);
  const shown = useMemo(
    () =>
      channels.filter(
        (channel) => (group === ALL || groupOf(channel) === group) && matchesSearch(channel, search),
      ),
    [channels, group, search],
  );
  const playing = useMemo(() => new Set(data?.tuners.playing ?? []), [data]);
  const resume = useMemo(() => {
    const id = lastChannel();
    return id ? (channels.find((channel) => channel.id === id) ?? null) : null;
  }, [channels]);

  const changeView = (next: View) => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // The choice just is not remembered.
    }
  };

  return (
    <div className={cx("container", styles.page)}>
      <header className={styles.hero}>
        <div className={styles.heroText}>
          <p className={styles.eyebrow}>
            <span className={styles.liveDot} aria-hidden />
            Live TV
          </p>
          <h1 className={styles.title}>What’s on now</h1>
          <p className={styles.subtitle}>{data ? summary(data) : "Loading the channels…"}</p>
        </div>
        {resume && <ResumeCard channel={resume} now={now} />}
      </header>

      {status === "error" ? (
        <Notice
          kind="error"
          title="The channels could not load."
          action={
            <Button variant="secondary" icon={RotateCw} onClick={reload}>
              Try again
            </Button>
          }
        >
          {error.message}
        </Notice>
      ) : data && !data.configured ? (
        <Notice title="Live TV is not set up on this server.">
          Point LIVE_TV_PLAYLIST at an M3U channel list and restart Aureole.
        </Notice>
      ) : (
        <>
          <div className={styles.toolbar}>
            <form role="search" className={styles.search} onSubmit={(event) => event.preventDefault()}>
              <Search aria-hidden className={styles.searchIcon} />
              <label htmlFor="live-search" className="visually-hidden">
                Search channels and programmes
              </label>
              <input
                id="live-search"
                type="search"
                autoComplete="off"
                placeholder="Search channels, numbers or programmes…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </form>
            <ChoiceGroup<View>
              label="Show channels as"
              variant="segmented"
              value={view}
              onChange={changeView}
              choices={[
                { value: "channels", label: "Channels" },
                { value: "guide", label: "TV guide" },
              ]}
              className={styles.views}
            />
          </div>

          <ChoiceGroup
            label="Channel group"
            value={group}
            onChange={setGroup}
            choices={[
              { value: ALL, label: "All", count: channels.length },
              ...groups.map((entry) => ({ value: entry.name, label: entry.name, count: entry.count })),
            ]}
            className={styles.groups}
          />

          {status === "loading" ? (
            <div className={styles.grid} aria-busy>
              {Array.from({ length: 12 }, (_, index) => (
                <Skeleton key={index} className={styles.cardSkeleton} />
              ))}
            </div>
          ) : shown.length === 0 ? (
            <Notice title={search.trim() ? `No channel matches “${search.trim()}”.` : "This group has no channels."}>
              Try another name, a channel number or a programme title.
            </Notice>
          ) : view === "guide" ? (
            <GuideGrid channels={shown} now={now} />
          ) : (
            <div className={styles.grid}>
              {shown.map((channel) => (
                <ChannelCard key={channel.id} channel={channel} now={now} playing={playing.has(channel.id)} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function summary(data: LiveChannelsResponse): string {
  const parts = [plural(data.channels.length, "channel")];
  if (data.tuners.max > 0) parts.push(`up to ${data.tuners.max} playing at once`);
  if (data.guide.loaded_at && data.guide.programmes > 0) {
    parts.push(`guide updated ${timeOfDay(data.guide.loaded_at)}`);
  } else if (data.guide.error) {
    parts.push("the TV guide could not load");
  }
  return parts.join(" · ");
}

/** A shortcut back to the channel watched last. */
function ResumeCard({ channel, now }: { channel: LiveChannel; now: number }) {
  const current = onAirAt(channel, now).now;
  return (
    <Link to={paths.liveChannel(channel.id)} className={styles.resume}>
      <ChannelLogo channel={channel} size="lg" />
      <span className={styles.resumeBody}>
        <span className={styles.resumeEyebrow}>Last watched · {channel.number}</span>
        <span className={styles.resumeName}>{channel.name}</span>
        {current ? (
          <>
            <span className={styles.resumeTitle}>{current.title}</span>
            <span className={styles.resumeTrack} aria-hidden>
              <span style={{ width: `${programmeProgress(current, now) * 100}%` }} />
            </span>
            <span className={styles.resumeMeta}>{timeLeft(current, now)}</span>
          </>
        ) : (
          <span className={styles.resumeMeta}>{channel.group}</span>
        )}
      </span>
      <span className={styles.resumePlay} aria-hidden>
        <Play />
      </span>
    </Link>
  );
}

