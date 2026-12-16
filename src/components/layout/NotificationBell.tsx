import {
  AudioWaveform,
  Bell,
  CheckCheck,
  CircleAlert,
  CircleCheck,
  CirclePause,
  DoorOpen,
  Download,
  Hand,
  Languages,
  Sparkles,
  UserPlus,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation } from "react-router";
import type { UserResponse } from "@/api";
import { useLanguage } from "@/app/Language";
import { paths } from "@/app/paths";
import { FriendRequestActions } from "@/pages/rooms/FriendRequestActions";
import { cx } from "@/lib/cx";
import type { Notice, NoticeKind } from "./notices";
import type { RoomAlerts } from "./RoomAlerts";
import { useNotifications, type Notifications, type RunningJob } from "./useNotifications";
import styles from "./NotificationBell.module.scss";

const noticeIcons: Record<NoticeKind, LucideIcon> = {
  invite: DoorOpen,
  friend: UserPlus,
  knock: Hand,
  picks: Sparkles,
  subtitles: Languages,
  download: Download,
};
const jobIcons: Record<RunningJob["kind"], LucideIcon> = {
  download: Download,
  subtitles: Languages,
  picks: Sparkles,
  scan: AudioWaveform,
};
/** Past this the rest waits on the Status page, so the panel stays short. */
const MAX_RUNNING = 5;

function noticeIcon(notice: Notice): LucideIcon {
  if (notice.failed) return CircleAlert;
  return noticeIcons[notice.kind];
}

/**
 * The bell beside the avatar: a count of unread notices plus work still
 * running, and a panel listing both. Also shows the toast for a new notice.
 */
export function NotificationBell({ user, rooms }: { user: UserResponse; rooms: RoomAlerts }) {
  const vi = useLanguage().language === "vi";
  const center = useNotifications(user, rooms);
  const { count, unread, running } = center;
  const [open, setOpen] = useState(false);
  // Read when the panel opened: still marked as new while it stays open.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set());
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const location = useLocation();

  useEffect(() => setOpen(false), [location]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [open]);

  function toggle() {
    if (!open) {
      const ids = unread.map((notice) => notice.id);
      setFresh(new Set(ids));
      center.markSeen(ids);
    }
    setOpen((value) => !value);
  }

  const parts = [
    unread.length > 0 && (vi ? `${unread.length} chưa đọc` : `${unread.length} unread`),
    running.length > 0 && (vi ? `${running.length} đang chạy` : `${running.length} running`),
  ].filter(Boolean);

  return (
    <div
      ref={root}
      className={styles.root}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={styles.bell}
        data-running={running.length > 0 || undefined}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={[vi ? "Thông báo" : "Notifications", ...parts].join(", ")}
        onClick={toggle}
      >
        <Bell aria-hidden size={17} strokeWidth={2.1} />
        {count > 0 && (
          <span className={styles.count} aria-hidden data-testid="notification-count">
            {count > 9 ? "9+" : count}
          </span>
        )}
      </button>
      {open && <Panel id={panelId} center={center} fresh={fresh} onClose={() => setOpen(false)} />}
      {center.toast && createPortal(<NoticeToast center={center} notice={center.toast} />, document.body)}
    </div>
  );
}

function Panel({
  id,
  center,
  fresh,
  onClose,
}: {
  id: string;
  center: Notifications;
  fresh: ReadonlySet<string>;
  onClose: () => void;
}) {
  const vi = useLanguage().language === "vi";
  const { notices, unread, running } = center;
  const unreadIds = new Set(unread.map((notice) => notice.id));
  const clearable = notices.some((notice) => notice.clearable);
  const empty = notices.length === 0 && running.length === 0;
  const hidden = running.length - MAX_RUNNING;

  return (
    <div id={id} className={styles.panel} role="region" aria-label={vi ? "Thông báo" : "Notifications"}>
      <div className={styles.head}>
        <h2>{vi ? "Thông báo" : "Notifications"}</h2>
        {clearable && (
          <button type="button" className={styles.clear} onClick={center.clear}>
            <CheckCheck aria-hidden />
            {vi ? "Xóa đã xong" : "Clear finished"}
          </button>
        )}
      </div>

      <div className={styles.body}>
        {empty && (
          <p className={styles.empty}>
            <CircleCheck aria-hidden />
            <strong>{vi ? "Không có gì mới" : "You’re all caught up"}</strong>
            <span>
              {vi
                ? "Lời mời, gợi ý phim và phụ đề đã dịch sẽ hiện ở đây."
                : "Invites, picks and finished translations show up here."}
            </span>
          </p>
        )}

        {notices.length > 0 && (
          <ul className={styles.list}>
            {notices.map((notice) => {
              const Icon = noticeIcon(notice);
              const isNew = fresh.has(notice.id) || unreadIds.has(notice.id);
              if (notice.friendRequest) {
                return (
                  <li key={notice.id} className={cx(styles.notice, styles.request, isNew && styles.new)}>
                    <span className={styles.icon}><Icon aria-hidden /></span>
                    <div className={styles.text}>
                      <strong>{notice.friendRequest.username}</strong>
                      <span>{notice.detail}</span>
                    </div>
                    <FriendRequestActions request={notice.friendRequest} />
                  </li>
                );
              }
              return (
                <li key={notice.id} className={styles.row}>
                  <Link
                    to={notice.to}
                    state={notice.state}
                    className={cx(styles.notice, isNew && styles.new)}
                    onClick={() => {
                      center.markSeen([notice.id]);
                      onClose();
                    }}
                  >
                    <span className={cx(styles.icon, notice.failed ? styles.failed : styles[notice.kind])}>
                      <Icon aria-hidden />
                    </span>
                    <span className={styles.text}>
                      <strong>{notice.title}</strong>
                      {notice.detail && <span>{notice.detail}</span>}
                    </span>
                    <span className={styles.action}>{notice.action}</span>
                    {isNew && (
                      <span className={styles.dot}>
                        <span className={styles.srOnly}>{vi ? "Mới" : "New"}</span>
                      </span>
                    )}
                  </Link>
                  {notice.clearable && (
                    <RemoveButton
                      label={notice.source === "picks" ? (vi ? "Xóa kết quả" : "Delete result") : vi ? "Xóa thông báo" : "Remove notification"}
                      name={notice.detail ?? notice.title}
                      onClick={() => center.remove(notice)}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {running.length > 0 && (
          <section className={styles.running} aria-label={vi ? "Đang chạy" : "Running now"}>
            <h3>
              {vi ? "Đang chạy" : "Running now"}
              <span>{running.length}</span>
            </h3>
            <ul className={styles.list}>
              {running.slice(0, MAX_RUNNING).map((job) => (
                <li key={job.id} className={styles.row}>
                  <RunningRow job={job} onClose={onClose} />
                  {job.cancel && <RemoveButton label={vi ? "Hủy tìm" : "Cancel search"} name={job.title} onClick={job.cancel} />}
                </li>
              ))}
            </ul>
            {hidden > 0 && (
              <Link to={paths.status} className={styles.more} onClick={onClose}>
                {vi ? `+${hidden} việc khác` : `+${hidden} more`}
              </Link>
            )}
          </section>
        )}
      </div>

      <Link to={paths.status} className={styles.footer} onClick={onClose}>
        {vi ? "Mở trang trạng thái" : "Open status page"} →
      </Link>
    </div>
  );
}

function RemoveButton({ label, name, onClick }: { label: string; name: string; onClick: () => void }) {
  return (
    <button type="button" className={styles.remove} aria-label={`${label}: ${name}`} title={label} onClick={onClick}>
      <X aria-hidden />
    </button>
  );
}

function RunningRow({ job, onClose }: { job: RunningJob; onClose: () => void }) {
  const Icon = job.paused ? CirclePause : jobIcons[job.kind];
  const percent = job.progress === undefined ? null : Math.round(Math.min(1, Math.max(0, job.progress)) * 100);
  return (
    <Link to={job.to} state={job.state} className={cx(styles.job, job.paused && styles.paused)} onClick={onClose}>
      <span className={cx(styles.icon, styles[job.kind])}>
        <Icon aria-hidden />
      </span>
      <span className={styles.text}>
        <strong>{job.title}</strong>
        <span>{job.detail}</span>
      </span>
      {percent !== null && <span className={styles.percent}>{percent}%</span>}
      {(percent !== null || job.indeterminate) && (
        <span
          className={cx(styles.track, job.indeterminate && styles.indeterminate)}
          role="progressbar"
          aria-label={job.title}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent ?? undefined}
        >
          <span style={percent !== null ? { width: `${percent}%` } : undefined} />
        </span>
      )}
    </Link>
  );
}

/** One toast at a time, for the newest notice; it stays in the bell afterwards. */
function NoticeToast({ center, notice }: { center: Notifications; notice: Notice }) {
  const vi = useLanguage().language === "vi";
  const { pathname } = useLocation();
  // Inside that very room the room's own panel already shows it.
  if (notice.roomId && pathname.startsWith(paths.room(notice.roomId))) return null;
  // Don't cover a playing film for anything but people waiting on you.
  const watching = pathname.startsWith("/watch/") || pathname.startsWith("/live/");
  if (watching && notice.source !== "rooms") return null;

  const Icon = noticeIcon(notice);
  const close = () => {
    center.markSeen([notice.id]);
    center.dismissToast();
  };
  return (
    <aside
      className={styles.toast}
      role="status"
      data-testid={notice.source === "rooms" ? "room-alert-toast" : "notice-toast"}
    >
      <span className={cx(styles.icon, notice.failed ? styles.failed : styles[notice.kind])}>
        <Icon aria-hidden />
      </span>
      <Link to={notice.to} state={notice.state} onClick={close}>
        <strong>{notice.title}</strong>
        {notice.detail && <span>{notice.detail}</span>}
        <b>{notice.action} →</b>
      </Link>
      <button type="button" onClick={close} aria-label={vi ? "Đóng thông báo" : "Dismiss notification"}>
        <X aria-hidden />
      </button>
    </aside>
  );
}
