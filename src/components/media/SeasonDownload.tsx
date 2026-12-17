import { Download } from "lucide-react";
import type { DownloadSummary } from "@/api";
import { useActivityStatus } from "@/app/Activity";
import { useCurrentUser } from "@/app/CurrentUser";
import { useLanguage } from "@/app/Language";
import { downloadLabel, episodeCode, seasonTransfer } from "@/lib/library";
import { paths } from "@/app/paths";
import { ButtonLink } from "@/components/ui/Button";
import { SelectMenu } from "@/components/ui/SelectMenu";
import { downloadJob, DownloadButton } from "./DownloadButton";

export function TransferLink({ transfer, large = false }: { transfer: DownloadSummary; large?: boolean }) {
  const vi = useLanguage().language === "vi";
  const percent = transfer.progress * 100;
  return <ButtonLink variant="transfer" size={large ? "lg" : "sm"} icon={Download}
    to={paths.status} style={{ backgroundImage: `linear-gradient(to right, #ffffff20 ${percent}%, transparent ${percent}%)` }}>
    {downloadLabel(transfer, vi)}
  </ButtonLink>;
}

interface Props {
  season: number;
  holyUrl?: string;
  titleId?: number;
  slug?: string;
  complete?: boolean;
}

type EpisodeProps = Props & { episode: number; index?: number; large?: boolean };

export function SeasonDownload(props: Props) {
  return <SourceMenu {...props} />;
}

export function EpisodeDownload(props: EpisodeProps) {
  return <SourceMenu {...props} />;
}

function SourceMenu(props: Props | EpisodeProps) {
  const { season, holyUrl, titleId, slug, complete } = props;
  const episode = "episode" in props ? props.episode : undefined;
  const index = "index" in props ? props.index : undefined;
  const large = "large" in props && props.large;
  const vi = useLanguage().language === "vi";
  const { activity, start, requests } = useActivityStatus();
  const { can } = useCurrentUser();
  const holy = can("holyarrs_request") ? holyArrsLink(holyUrl, season, episode) : undefined;
  const queue = activity?.explore_downloads;
  const direct = can("download") && slug && queue?.enabled !== false && (episode == null || index != null) ? slug : undefined;
  const label = episode != null ? (vi ? "Tải " : "Download ") + episodeCode(season, episode)
    : season === 0 ? (vi ? "Tải tập đặc biệt" : "Download specials")
    : (vi ? "Tải mùa " : "Download season ") + season;
  const job = direct ? downloadJob(queue, direct, index) : undefined;
  const fast = direct ? requests[direct + ":" + (index ?? "")] : undefined;
  const size = large ? "lg" : "sm";
  const id = titleId;
  const active = episode == null ? seasonTransfer(activity?.downloads ?? [], id, season)
    : activity?.downloads.find(d => d.title_id === id && d.episodes.some(ep => ep.season === season && ep.episode === episode));
  if (active) return <TransferLink transfer={active} large={large} />;
  if (complete) return null;
  if (direct && (!holy || fast === "starting" || requests[direct + ":"] === "starting"
      || job?.status === "queued" || job?.status === "downloading" || job?.status === "done")) {
    return <DownloadButton slug={direct} index={index} label="Fast Download" size={size} />;
  }
  if (!holy) return null;
  const retry = fast === "failed" || job?.status === "failed";
  const trigger = episode != null && !large ? (vi ? "Tải" : "Download") : label;
  return <SelectMenu label={label} icon={Download} value="" large={large} align={large ? "left" : "right"}
    onChange={source => {
      if (source === "rophim" && direct) void start(direct, index);
      if (source === "holyarrs") window.open(holy, "_blank", "noopener,noreferrer");
    }}
    triggerLabel={retry ? (vi ? "Thử lại" : "Retry") : trigger}
    options={[
      ...(direct ? [{ value: "rophim", label: "Fast Download", tone: "rose" as const,
        hint: episode != null ? (vi ? "Tải trực tiếp " : "Direct download ") + episodeCode(season, episode)
          : (vi ? "Tải trực tiếp các tập còn thiếu" : "Download missing episodes") }] : []),
      { value: "holyarrs", label: vi ? "Tìm trong HolyArrs" : "Find in HolyArrs", tone: "accent",
        hint: vi ? "Tự chọn bản tải và chất lượng" : "Choose the release and quality" },
    ]} />;
}

export function holyArrsLink(base?: string, season?: number, episode?: number) {
  if (!base) return undefined;
  try {
    const url = new URL(base);
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    if (season != null && /\/title\/show\/\d+\/?$/.test(url.pathname)) {
      url.searchParams.set("tab", "library");
      url.searchParams.set("season", String(season));
      if (episode != null) url.searchParams.set("episode", String(episode));
    }
    return url.href;
  } catch {
    return undefined;
  }
}
