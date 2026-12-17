import { Link } from "react-router";
import { Sparkles } from "lucide-react";
import { filmKey, pending, useFilmSearches } from "@/app/FilmSearches";
import { useLanguage } from "@/app/Language";
import { useMemo } from "react";
import { AlertCircle, AudioWaveform, Clock, Download, Languages, PauseCircle, Play, X } from "lucide-react";
import { api } from "@/api";
import { statusCounts } from "./statusCounts";
import { useActivityStatus } from "@/app/Activity";
import { useCurrentUser } from "@/app/CurrentUser";
import { paths } from "@/app/paths";
import { DownloadCard } from "@/components/media/DownloadCard";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { cx } from "@/lib/cx";
import { formatBytes, plural } from "@/lib/format";
import { groupDownloads } from "@/lib/library";
import {
  episodeKey,
  formatEpisodeCode,
  hasChapterScanActivity,
  overallScanProgress,
  stageLabel,
  translateStageLabel,
} from "./chapterScan";
import styles from "./StatusPage.module.scss";

export function StatusPage() {
  const { activity, stale, refresh } = useActivityStatus();
  const { can } = useCurrentUser();
  const counts = statusCounts(activity);
  const searches = useFilmSearches();
  const total = counts.total + searches.jobs.filter(pending).length;
  const scan = activity?.chapter_scan;
  const translate = activity?.subtitle_translate;
  const rophim = activity?.explore_downloads;
  const downloads = activity?.downloads;
  const downloadGroups = useMemo(() => groupDownloads(downloads ?? []), [downloads]);

  const transfers = downloads ?? [];
  const speed = transfers.reduce((sum, item) => sum + item.bytes_per_sec, 0);
  const waiting = transfers.filter((item) => item.phase === "queued").length + (rophim?.queued.length ?? 0);
  const blocked = transfers.filter((item) => item.phase === "paused" || item.phase === "stalled").length;
  const running = counts.downloads - waiting - blocked;
  const downloadDetails = [
    running && `${running} active`,
    waiting && `${waiting} queued`,
    blocked && `${blocked} paused or stalled`,
    speed > 0 && `${formatBytes(speed)}/s from library downloads`,
  ]
    .filter(Boolean)
    .join(" · ");
  const activeWork = hasChapterScanActivity(scan);
  const paused = Boolean(scan && (scan.paused_for_playback || scan.phase === "paused"));
  const overall = scan ? overallScanProgress(scan) : 0;
  const hasTranslateWork = Boolean(
    translate && (translate.active || translate.queue.length > 0 || translate.recent.length > 0),
  );
  const hasRophimWork = Boolean(rophim && (rophim.active || rophim.queued.length > 0 || rophim.recent.length > 0));

  return (
    <div className={cx("container", styles.page)}>
      <SectionHeader
        title="Status"
        subtitle={
          activity
            ? total
              ? `${plural(total, "pending task")} across your library`
              : "No pending tasks in your library."
            : stale
              ? "Status unavailable."
              : "Checking your library…"
        }
        actions={
          <Button variant="secondary" size="sm" onClick={refresh}>
            Refresh
          </Button>
        }
      />
      {searches.jobs.length > 0 && <SearchHistory />}
      {stale && (
        <p role="alert">
          {activity ? "Showing the last available update. " : ""}Couldn’t refresh status. Retrying automatically.
        </p>
      )}
      {activity && (
        <div className={styles.overview}>
          <div>
            <Download aria-hidden />
            Downloads<strong>{counts.downloads ? plural(counts.downloads, "item") : "None pending"}</strong>
            <p>{downloadDetails || "New downloads will appear here."}</p>
          </div>
          <div>
            <Languages aria-hidden />
            Subtitles
            <strong>
              {counts.translations
                ? plural(counts.translations, "translation")
                : translate?.configured
                  ? "Ready"
                  : "Unavailable"}
            </strong>
            <p>
              {translate?.active
                ? `${translate.active.title} · ${Math.round(translate.active.progress * 100)}% · ${translate.queue.length} queued`
                : counts.translations
                  ? `${counts.translations} queued`
                  : translate?.configured
                    ? "Start a Vietnamese translation from the player’s subtitle menu."
                    : "Vietnamese translation is not configured."}
            </p>
          </div>
          <div>
            <AudioWaveform aria-hidden />
            Intros &amp; credits
            <strong>
              {paused
                ? "Paused"
                : counts.scans
                  ? plural(counts.scans, "episode")
                  : activeWork
                    ? "Scanning"
                    : scan
                      ? "Up to date"
                      : "Unavailable"}
            </strong>
            <p>
              {paused
                ? "Scanning resumes after playback ends."
                : activeWork && scan
                  ? `${scan.completed_episodes} of ${scan.total_episodes} episodes processed · ${Math.round(overall)}%`
                  : scan
                    ? "New episodes are scanned automatically for skip points."
                    : "No scan information available."}
            </p>
          </div>
        </div>
      )}
      {activity && (
        <div className={styles.sources}>
          <span>
            Library downloads · {activity.error ? "Update failed" : activity.connected ? "Connected" : "Disconnected"}
          </span>
          {activity.checked_at != null && (
            <span>
              Last checked{" "}
              {new Date(activity.checked_at * 1000).toLocaleString(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </span>
          )}
          <span>Direct downloads · {rophim?.enabled ? "Enabled" : "Unavailable"}</span>
        </div>
      )}

      {downloadGroups.length > 0 && (
        <section className={styles.panel}>
          <div className={styles.panelHead}>
            <div className={styles.panelTitle}>
              <h2>Downloading now</h2>
            </div>
            <Badge tone="accent">{plural(downloadGroups.length, "title")}</Badge>
          </div>
          <div className={styles.downloadGrid}>
            {downloadGroups.map((group) => (
              <DownloadCard key={group.titleId} group={group} />
            ))}
          </div>
        </section>
      )}

      {rophim && hasRophimWork && (
        <section className={styles.panel}>
          <div className={styles.panelHead}>
            <div className={styles.panelTitle}>
              <Download />
              <h2>Direct downloads</h2>
            </div>
            <Badge tone={rophim.active ? "glow" : rophim.queued.length > 0 ? "accent" : "success"}>
              {rophim.active
                ? "Saving to library"
                : rophim.queued.length > 0
                  ? `${plural(rophim.queued.length, "job")} queued`
                  : "Recent"}
            </Badge>
          </div>

          {rophim.active && (
            <div className={styles.activeCard}>
              <div className={styles.activeTop}>
                <div className={styles.activeInfo}>
                  <span className={styles.epCode}>MP4</span>
                  <div className={styles.activeText}>
                    <h3 className={styles.activeTitle}>{rophim.active.title}</h3>
                    <p className={styles.activeStage}>
                      {rophim.active.episode_total > 1
                        ? `${rophim.active.episode_label} (${rophim.active.episode_done + 1}/${rophim.active.episode_total})`
                        : rophim.active.episode_label}
                      {rophim.active.bytes_written > 0 ? ` · ${formatBytes(rophim.active.bytes_written)}` : ""}
                    </p>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <span className={styles.activePct}>{Math.round(rophim.active.progress * 100)}%</span>
                  {can("download") && (
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={X}
                      onClick={() => void api.exploreCancelDownload(rophim.active!.id)}
                    >
                      Cancel
                    </Button>
                  )}
                </div>
              </div>
              <ProgressBar
                value={rophim.active.progress * 100}
                label={`Downloading ${rophim.active.title}`}
                className={styles.episodeBar}
              />
            </div>
          )}

          {rophim.queued.length > 0 && (
            <div className={styles.queueSection}>
              <div className={styles.queueHead}>
                <h3>Waiting to download</h3>
                <span className={styles.queueCount}>{plural(rophim.queued.length, "title")} queued</span>
              </div>
              <ol className={styles.queueList}>
                {rophim.queued.map((job, idx) => (
                  <li key={job.id} className={styles.queueRow}>
                    <span className={styles.queueIndex}>{idx + 1}</span>
                    <span className={styles.epCode}>MP4</span>
                    <div className={styles.queueMeta}>
                      <span className={styles.queueShow}>{job.title}</span>
                      <span className={styles.queueTitle}>{plural(job.episode_total, "episode")}</span>
                    </div>
                    {can("download") && (
                      <Button variant="ghost" size="sm" icon={X} onClick={() => void api.exploreCancelDownload(job.id)}>
                        Remove
                      </Button>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          )}

          {rophim.recent.length > 0 && (
            <div className={styles.queueSection}>
              <div className={styles.queueHead}>
                <h3>Recent</h3>
              </div>
              <ol className={styles.queueList}>
                {rophim.recent.map((job) => (
                  <li key={job.id} className={styles.queueRow}>
                    <span className={styles.queueIndex}>{job.status === "done" ? "✓" : "!"}</span>
                    <span className={styles.epCode}>MP4</span>
                    <div className={styles.queueMeta}>
                      <span className={styles.queueShow}>{job.title}</span>
                      {job.status === "done" ? (
                        <span className={styles.queueTitle}>Saved to library · {formatBytes(job.bytes_written)}</span>
                      ) : (
                        <span className={styles.queueError}>{job.error ?? job.status}</span>
                      )}
                    </div>
                    {job.status === "done" ? (
                      <ButtonLink
                        to={job.kind === "movie" ? paths.movies : paths.shows}
                        variant="secondary"
                        size="sm"
                        icon={Play}
                      >
                        Library
                      </ButtonLink>
                    ) : (
                      <Badge tone="danger" icon={AlertCircle}>
                        {job.status === "cancelled" ? "Cancelled" : "Error"}
                      </Badge>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>
      )}

      {translate && hasTranslateWork && (
        <section className={styles.panel}>
          <div className={styles.panelHead}>
            <div className={styles.panelTitle}>
              <Languages />
              <h2>Vietnamese subtitles</h2>
            </div>
            <Badge tone={translate.active ? "glow" : translate.queue.length > 0 ? "accent" : "success"}>
              {translate.active
                ? "Translating"
                : translate.queue.length > 0
                  ? `${plural(translate.queue.length, "job")} queued`
                  : "Ready"}
            </Badge>
          </div>

          {translate.active && (
            <div className={styles.activeCard}>
              <div className={styles.activeTop}>
                <div className={styles.activeInfo}>
                  <span className={styles.epCode}>VI</span>
                  <div className={styles.activeText}>
                    <h3 className={styles.activeTitle}>{translate.active.title}</h3>
                    <p className={styles.activeStage}>
                      {translateStageLabel(translate.active.stage, translate.active.progress_text)}
                      {translate.active.elapsed_secs > 0 ? ` · ${Math.round(translate.active.elapsed_secs)}s` : ""}
                    </p>
                  </div>
                </div>
                <span className={styles.activePct}>{Math.round(translate.active.progress * 100)}%</span>
              </div>
              <ProgressBar
                value={translate.active.progress * 100}
                label={`Translating ${translate.active.title}`}
                className={styles.episodeBar}
              />
            </div>
          )}

          {translate.queue.length > 0 && (
            <div className={styles.queueSection}>
              <div className={styles.queueHead}>
                <h3>Waiting to translate</h3>
                <span className={styles.queueCount}>{plural(translate.queue.length, "title")} queued</span>
              </div>
              <ol className={styles.queueList}>
                {translate.queue.map((job, idx) => (
                  <li key={job.job_id} className={styles.queueRow}>
                    <span className={styles.queueIndex}>{idx + 1}</span>
                    <span className={styles.epCode}>VI</span>
                    <div className={styles.queueMeta}>
                      <span className={styles.queueShow}>{job.title}</span>
                    </div>
                    <Badge tone="neutral" icon={Clock}>
                      Queued
                    </Badge>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {translate.recent.length > 0 && (
            <div className={styles.queueSection}>
              <div className={styles.queueHead}>
                <h3>Recent</h3>
              </div>
              <ol className={styles.queueList}>
                {translate.recent.map((job) => (
                  <li key={job.job_id} className={styles.queueRow}>
                    <span className={styles.queueIndex}>{job.status === "done" ? "✓" : "!"}</span>
                    <span className={styles.epCode}>VI</span>
                    <div className={styles.queueMeta}>
                      <span className={styles.queueShow}>{job.title}</span>
                      {job.status === "done" ? (
                        <span className={styles.queueTitle}>Done in {Math.round(job.elapsed_secs)}s</span>
                      ) : (
                        <span className={styles.queueError}>{job.error ?? "Failed"}</span>
                      )}
                    </div>
                    {job.status === "done" ? (
                      <ButtonLink to={paths.watch(job.movie_id)} variant="secondary" size="sm" icon={Play}>
                        Watch
                      </ButtonLink>
                    ) : (
                      <Badge tone="danger" icon={AlertCircle}>
                        Error
                      </Badge>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>
      )}

      {activeWork && scan && (
        <section className={cx(styles.panel, paused && styles.panelPaused)}>
          <div className={styles.panelHead}>
            <div className={styles.panelTitle}>
              {paused ? <PauseCircle /> : <AudioWaveform />}
              <h2>Intro &amp; credits</h2>
            </div>
            <Badge tone={paused ? "warning" : "glow"}>{paused ? "Paused for playback" : "Scanning"}</Badge>
          </div>

          <div className={styles.summaryBlock}>
            <div className={styles.summaryStats}>
              <span>
                <strong>
                  {scan.completed_episodes} / {scan.total_episodes}
                </strong>{" "}
                {scan.total_episodes === 1 ? "episode" : "episodes"} processed ({Math.round(overall)}%)
              </span>
              <span>
                {plural(scan.detected_intros, "intro")} · {plural(scan.detected_credits, "credit")} found
              </span>
            </div>
            <ProgressBar
              value={overall}
              label="Overall scan progress"
              className={cx(styles.overallBar, paused && styles.barPaused)}
            />
            {paused && (
              <p className={styles.pauseNote}>
                A video stream is currently active. Scanning stopped immediately to keep playback smooth and will resume
                automatically once streaming ends.
              </p>
            )}
          </div>

          {scan.active && (
            <div className={styles.activeCard}>
              <div className={styles.activeTop}>
                <div className={styles.activeInfo}>
                  <span className={styles.epCode}>{formatEpisodeCode(scan.active.season, scan.active.episode)}</span>
                  <div className={styles.activeText}>
                    <h3 className={styles.activeTitle}>
                      {scan.active.show} — {scan.active.title}
                    </h3>
                    <p className={styles.activeStage}>{stageLabel(scan.active.stage)}</p>
                  </div>
                </div>
                <span className={styles.activePct}>{Math.round(scan.active.progress * 100)}%</span>
              </div>
              <ProgressBar
                value={scan.active.progress * 100}
                label={`${scan.active.show} ${formatEpisodeCode(scan.active.season, scan.active.episode)}`}
                className={cx(styles.episodeBar, paused && styles.barPaused)}
              />
            </div>
          )}

          <div className={styles.queueSection}>
            <div className={styles.queueHead}>
              <h3>Up next</h3>
              <span className={styles.queueCount}>{plural(scan.queue.length, "episode")} waiting</span>
            </div>
            {scan.queue.length > 0 ? (
              <ol className={styles.queueList}>
                {scan.queue.map((item, idx) => (
                  <li key={episodeKey(item)} className={styles.queueRow}>
                    <span className={styles.queueIndex}>{idx + 1}</span>
                    <span className={styles.epCode}>{formatEpisodeCode(item.season, item.episode)}</span>
                    <div className={styles.queueMeta}>
                      <span className={styles.queueShow}>{item.show}</span>
                      <span className={styles.queueTitle}>{item.title}</span>
                    </div>
                    <Badge tone="neutral" icon={Clock}>
                      Queued
                    </Badge>
                  </li>
                ))}
              </ol>
            ) : (
              <p className={styles.emptyNote}>Finishing the final episode in the queue.</p>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

function SearchHistory() {
  const vi = useLanguage().language === "vi";
  const { jobs, owner, dismiss } = useFilmSearches();
  return (
    <section className={styles.panel} aria-label={vi ? "Gợi ý theo gu" : "Film searches"}>
      <div className={styles.panelTitle}>
        <Sparkles aria-hidden />
        <h2>{vi ? "Gợi ý theo gu" : "Film searches"}</h2>
      </div>
      {jobs.map(job => {
        const { prompt, format, result } = job;
        const label = pending(job) ? (vi ? "Đang tìm" : "Finding picks") :
          result?.status === "ready" ? (vi ? `${result.items.length} phim · Xem kết quả` : `${result.items.length} picks · View results`) :
            (vi ? "Chưa có kết quả · Xem chi tiết" : "Search failed · View details");
        return (
          <div className={styles.searchItem} key={filmKey(prompt, format)}>
            <Link to={paths.tasteSearch} state={{ owner, prompt, format }}>
              <strong>{prompt}</strong>
              <span>{format === "tv" ? (vi ? "Phim bộ" : "TV") : format === "movie" ? (vi ? "Phim lẻ" : "Movies") : (vi ? "Tất cả" : "All")} · {label}</span>
            </Link>
            {job.unread && <Badge tone="accent">{vi ? "Mới" : "New"}</Badge>}
            <Button variant="ghost" size="sm" icon={X} onClick={() => dismiss(job)}
              aria-label={pending(job) ? (vi ? "Hủy tìm" : "Cancel search") : (vi ? "Xóa khỏi lịch sử" : "Remove from history")} />
          </div>
        );
      })}
    </section>
  );
}
