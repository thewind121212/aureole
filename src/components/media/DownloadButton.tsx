import { Download, RotateCw } from "lucide-react";
import { useActivityStatus } from "@/app/Activity";
import { useLanguage } from "@/app/Language";
import { paths } from "@/app/paths";
import { Button, ButtonLink, type ButtonLook } from "@/components/ui/Button";
import type { ExploreDownloadJob, ExploreDownloadSnapshot } from "@/api";

export function downloadJob(snapshot: ExploreDownloadSnapshot | undefined, slug: string, index?: number) {
  const matches = (job: ExploreDownloadJob) =>
    job.slug === slug && (job.episode_idx == null || job.episode_idx === index);
  if (snapshot?.active && matches(snapshot.active)) return snapshot.active;
  return snapshot?.queued.find(matches) ?? snapshot?.recent.find(matches);
}

type Props = Pick<ButtonLook, "size" | "variant"> & {
  slug: string;
  index?: number;
  code?: string;
  label?: string;
};

export function DownloadButton({ slug, index, code, label, size = "sm", variant = "rose" }: Props) {
  const vi = useLanguage().language === "vi";
  const { activity, requests, start } = useActivityStatus();
  const snapshot = activity?.explore_downloads;
  const request = requests[slug + ":" + (index ?? "")];
  const job = downloadJob(snapshot, slug, index);
  const compact = size === "sm";
  const target = code || (index == null ? (vi ? "phim" : "movie") : "");
  const text = label ?? ((vi ? "Tải" : "Download") + (target ? " " + target : ""));
  if (job?.status === "downloading" || job?.status === "queued" || job?.status === "done") {
    const percent = Math.min(100, Math.max(0, Math.floor(job.progress * 100)));
    const caption = job.status === "queued" ? (vi ? "Đang chờ" : "Queued")
      : job.status === "done" ? (vi ? "Đã tải" : "Downloaded")
      : (compact ? "" : vi ? "Đang tải " : "Downloading ") + percent + "%";
    return (
      <ButtonLink to={paths.status} icon={Download} size={size} variant="transfer"
        style={job.status === "downloading" ? {
          backgroundImage: `linear-gradient(to right, #0003 ${percent}%, transparent ${percent}%)`,
        } : undefined}>
        {caption}
      </ButtonLink>
    );
  }
  const starting = request === "starting" || requests[slug + ":"] === "starting";
  const failed = request === "failed" || job?.status === "failed";
  const disabled = snapshot?.enabled === false;
  return (
    <Button size={size} variant={variant} disabled={starting || disabled} icon={failed ? RotateCw : Download}
      title={job?.error || text} onClick={() => void start(slug, index)}>
      {disabled ? (vi ? "Tạm ngưng tải" : "Downloads disabled")
        : starting ? (vi ? "Đang chuẩn bị…" : "Preparing…")
        : failed ? (vi ? "Thử lại" : "Retry") : text}
    </Button>
  );
}
