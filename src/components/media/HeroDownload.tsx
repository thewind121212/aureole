import { Download } from "lucide-react";
import type { DownloadSummary, ExploreDownloadJob, ExploreEpisodeItem, ExploreTitle } from "@/api";
import { useActivityStatus } from "@/app/Activity";
import { useCurrentUser } from "@/app/CurrentUser";
import { useLanguage } from "@/app/Language";
import { paths } from "@/app/paths";
import { formatBytes } from "@/lib/format";
import { downloadLabel, downloadTimeLeft, episodeCode } from "@/lib/library";
import { ButtonLink } from "@/components/ui/Button";
import { SelectMenu, type SelectOption } from "@/components/ui/SelectMenu";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { holyArrsLink } from "./SeasonDownload";
import styles from "./HeroDownload.module.scss";

interface Props {
  title: ExploreTitle;
  holyUrl?: string;
  slug?: string;
  season?: number;
  first?: ExploreEpisodeItem;
  loading: boolean;
  transfer?: DownloadSummary;
  job?: ExploreDownloadJob;
  progress?: number;
}

export function HeroDownload({ title, holyUrl, slug, season, first, loading, transfer, job, progress }: Props) {
  const vi = useLanguage().language === "vi";
  const { start, requests, activity } = useActivityStatus();
  const { can } = useCurrentUser();
  const movie = title.kind === "movie";
  const holy = can("holyarrs_request") ? holyArrsLink(holyUrl, season) : undefined;
  const fast = can("download") && slug && title.source !== "holyarrs" && activity?.explore_downloads?.enabled !== false
    && (movie ? !/trailer/i.test(title.episode_current) : first != null);
  const link = vi ? "Tải phim" : "Download";
  if (transfer || job || progress != null) {
    const percent = Math.floor(100 * (transfer?.progress ?? job?.progress ?? progress ?? 0));
    const text = transfer ? downloadLabel(transfer, vi) : job?.status === "queued" ? (vi ? "Đang chờ" : "Queued")
      : (vi ? "Đang tải " : "Downloading ") + percent + "%";
    const info = transfer ? [transfer.bytes_per_sec > 0 && formatBytes(transfer.bytes_per_sec) + "/s",
      downloadTimeLeft(transfer, vi)] : [job?.episode_label, job?.bytes_written && formatBytes(job.bytes_written)];
    return <div className={styles.transfer}>
      <ButtonLink variant="transfer" size="lg" icon={Download} to={paths.status}>{text}</ButtonLink>
      <ProgressBar label={text} value={percent} className={styles.bar} />
      {info.some(Boolean) && <small>{info.filter(Boolean).join(" · ")}</small>}
    </div>;
  }
  const options: SelectOption<string>[] = [];
  if (fast) {
    if (movie) options.push({ value: "movie", label: "Fast Download", tone: "rose",
      hint: vi ? "Tải nhanh · Vietsub" : "Direct download · Vietsub" });
    else if (first && season != null) {
      options.push({ value: "episode", label: (vi ? "Tải " : "Download ") + episodeCode(season, first.number),
        hint: "Fast Download · Vietsub", tone: "rose" },
        { value: "season", label: (vi ? "Tải cả mùa " : "Download season ") + season,
          hint: "Fast Download · Vietsub", tone: "rose" });
    }
  }
  if (holy) options.push({ value: "holy", label: vi ? "Tìm trong HolyArrs" : "Find in HolyArrs",
    tone: "accent", hint: vi ? "Tự chọn bản tải và chất lượng" : "Choose the release and quality" });
  const state = slug && (requests[slug + ":"] ?? (first && requests[slug + ":" + first.index]));
  if (state === "starting" || loading) return <span className={styles.loading} role="status">
    {vi ? "Đang chuẩn bị…" : "Preparing…"}
  </span>;
  if (!options.length) return null;
  return <SelectMenu large icon={Download} align="left" label={link} value="" options={options}
    triggerLabel={state === "failed" ? (vi ? "Thử lại" : "Retry") : link}
    onChange={source => {
      if (source === "holy") {
        if (holy) window.open(holy, "_blank", "noopener,noreferrer");
      } else if (slug && source === "episode" && first) void start(slug, first.index);
      else if (slug && (source === "season" || source === "movie")) void start(slug);
    }} />;
}
