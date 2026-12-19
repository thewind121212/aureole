import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { Globe, Lock, Users, X } from "lucide-react";
import { useNavigate } from "react-router";
import {
  api,
  type MediaId,
  type ProgressResponse,
  type RoomVisibility,
  type UserId,
} from "@/api";
import { Local, useLanguage } from "@/app/Language";
import { paths } from "@/app/paths";
import { Button } from "@/components/ui/Button";
import { cx } from "@/lib/cx";
import type { LibraryItem } from "@/lib/library";
import { RoomMediaPicker } from "./RoomMediaPicker";
import { useFriends } from "./useFriends";
import { suggestedRoomName } from "./roomMedia";
import { roomError } from "./roomHelpers";
import styles from "./CreateRoomModal.module.scss";

export interface CreateRoomModalProps {
  onClose: () => void;
  initialMediaId?: MediaId;
  items: readonly LibraryItem[] | undefined;
  progressById?: ReadonlyMap<MediaId, ProgressResponse>;
  libraryError?: Error;
}

export function CreateRoomModal({
  onClose,
  initialMediaId,
  items,
  progressById,
  libraryError,
}: CreateRoomModalProps) {
  const navigate = useNavigate();
  const vi = useLanguage().language === "vi";
  const titleId = useId();
  const nameInputId = useId();
  const backdropRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closingRef = useRef(false);
  const unmountedRef = useRef(false);
  const available = useMemo(() => items?.filter((item) => !item.explore) ?? [], [items]);
  const [mediaId, setMediaId] = useState<MediaId>(initialMediaId ?? "");
  const selected = available.find((item) => item.id === mediaId);
  const [customName, setCustomName] = useState<string | null>(null);
  const name = customName ?? suggestedRoomName(selected, vi);
  const [visibility, setVisibility] = useState<RoomVisibility>("public");
  const [allowGuestControl, setAllowGuestControl] = useState(false);
  const [allowGuestMic, setAllowGuestMic] = useState(true);
  const friends = useFriends().overview?.friends ?? [];
  const [invitedIds, setInvitedIds] = useState<UserId[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  const requestClose = useCallback(() => {
    if (submitting || closingRef.current) return;
    closingRef.current = true;
    const backdropEl = backdropRef.current;
    const dialogEl = dialogRef.current;
    if (backdropEl) backdropEl.dataset.closing = "true";

    const finish = () => {
      if (!unmountedRef.current) onClose();
    };

    if (
      !dialogEl ||
      typeof dialogEl.animate !== "function" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      finish();
      return;
    }

    const dialogStyle = getComputedStyle(dialogEl);
    const startTransform =
      dialogStyle.transform === "none" ? "translateY(0px) scale(1)" : dialogStyle.transform;

    if (backdropEl && typeof backdropEl.animate === "function") {
      const backdropStyle = getComputedStyle(backdropEl);
      backdropEl.animate([{ opacity: backdropStyle.opacity }, { opacity: "0" }], {
        duration: 200,
        easing: "cubic-bezier(0.4, 0, 0.2, 1)",
        fill: "forwards",
      });
    }

    const exit = dialogEl.animate(
      [
        { opacity: dialogStyle.opacity, transform: startTransform },
        { opacity: "0", transform: "translateY(14px) scale(0.955)" },
      ],
      {
        duration: 200,
        easing: "cubic-bezier(0.4, 0, 0.2, 1)",
        fill: "forwards",
      },
    );
    exit.onfinish = finish;
    exit.oncancel = finish;
  }, [onClose, submitting]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !e.defaultPrevented &&
        !submitting &&
        !document.querySelector("dialog[open]")
      ) {
        requestClose();
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [submitting, requestClose]);

  const toggleInvite = (userId: UserId) => {
    setInvitedIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError(vi ? "Vui lòng nhập tên phòng." : "Please enter a room name.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await api.createRoom({
        name: trimmedName,
        media_id: selected?.id ?? "",
        visibility,
        // Host approval ("Duyệt người vào phòng") is always enabled and hidden in UI.
        require_approval: true,
        allow_guest_control: allowGuestControl,
        allow_guest_mic: allowGuestMic,
        invite_user_ids: invitedIds.length > 0 ? invitedIds : undefined,
      });
      onClose();
      navigate(paths.room(created.id));
    } catch (cause) {
      setError(roomError(cause, vi));
      setSubmitting(false);
    }
  };

  return (
    <div
      ref={backdropRef}
      className={styles.backdrop}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) requestClose();
      }}
    >
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className={styles.header}>
          <div className={styles.headerText}>
            <div className={styles.eyebrow}>
              <Users aria-hidden />
              <Local text="Watch together" />
            </div>
            <h2 id={titleId} className={styles.title}>
              {vi ? "Tạo phòng xem chung" : "Create a Watch Room"}
            </h2>
            <p className={styles.subtitle}>
              {vi ? "Cùng xem phim, trò chuyện và thả cảm xúc với bạn bè." : "Stream in sync with friends, chat live, and react in real time."}
            </p>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={requestClose}
            disabled={submitting}
            aria-label={vi ? "Đóng cửa sổ tạo phòng" : "Close create room dialog"}
          >
            <X aria-hidden />
          </button>
        </header>

        <form className={styles.form} noValidate onSubmit={(e) => void handleSubmit(e)}>
          <div className={styles.body}>
            <div className={styles.field}>
              <span className={styles.label}>
                {vi ? "Phim hoặc tập phim (có thể để chế độ chờ)" : "Movie or episode (optional — standby if empty)"}
              </span>
              {libraryError ? (
                <p role="alert" className={styles.error}>
                  {vi ? "Không tải được thư viện. Hãy tải lại trang." : "Could not load the library. Reload the page."}
                </p>
              ) : !items ? (
                <p role="status" className={styles.mutedNote}>{vi ? "Đang tải thư viện…" : "Loading library…"}</p>
              ) : (
                <RoomMediaPicker
                  items={available}
                  selected={selected}
                  progressById={progressById}
                  onChange={setMediaId}
                  disabled={submitting}
                />
              )}
            </div>

            <div className={styles.field}>
              <label htmlFor={nameInputId} className={styles.label}>
                {vi ? "Tên phòng" : "Room name"}
              </label>
              <input
                id={nameInputId}
                type="text"
                className={styles.input}
                value={name}
                required
                maxLength={80}
                placeholder={vi ? "Tối thứ Sáu xem phim" : "Friday Movie Night"}
                onChange={(e) => setCustomName(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className={styles.field}>
              <span className={styles.label}>{vi ? "Quyền truy cập" : "Visibility"}</span>
              <div className={styles.visibilityRow} role="radiogroup" aria-label={vi ? "Quyền truy cập phòng" : "Room visibility"}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={visibility === "public"}
                  className={cx(styles.visCard, visibility === "public" && styles.visCardActive)}
                  onClick={() => setVisibility("public")}
                  disabled={submitting}
                >
                  <span className={styles.visHead}>
                    <Globe aria-hidden />
                    {vi ? "Công khai" : "Public"}
                  </span>
                  <span className={styles.visDesc}>{vi ? "Ai cũng có thể thấy phòng và tham gia." : "Visible on the Rooms page so anyone on the server can join."}</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={visibility === "invite"}
                  className={cx(styles.visCard, visibility === "invite" && styles.visCardActive)}
                  onClick={() => setVisibility("invite")}
                  disabled={submitting}
                >
                  <span className={styles.visHead}>
                    <Lock aria-hidden />
                    {vi ? "Chỉ người được mời" : "Invite only"}
                  </span>
                  <span className={styles.visDesc}>{vi ? "Chỉ bạn bè được mời hoặc người có liên kết mới vào được." : "Hidden from public listing. Only invited friends or link holders can enter."}</span>
                </button>
              </div>
            </div>

            <div className={styles.toggles}>
              <label className={styles.toggleRow}>
                <span className={styles.toggleText}>
                  <span className={styles.toggleTitle}>{vi ? "Cho phép mọi người điều khiển" : "Allow anyone to control playback"}</span>
                  <span className={styles.toggleHint}>
                    {vi ? "Khách có thể phát, tạm dừng, tua và đổi phim." : "Let admitted guests play, pause, seek, and switch titles."}
                  </span>
                </span>
                <input
                  type="checkbox"
                  className={styles.checkbox}
                  checked={allowGuestControl}
                  onChange={(e) => setAllowGuestControl(e.target.checked)}
                  disabled={submitting}
                />
              </label>
              <label className={styles.toggleRow}>
                <span className={styles.toggleText}>
                  <span className={styles.toggleTitle}>{vi ? "Cho phép khách qua link bật mic" : "Allow link guests to talk"}</span>
                  <span className={styles.toggleHint}>
                    {vi ? "Tắt đi để khách qua link chỉ nghe thoại." : "Turn off to keep link guests listen-only."}
                  </span>
                </span>
                <input
                  type="checkbox"
                  className={styles.checkbox}
                  checked={allowGuestMic}
                  onChange={(e) => setAllowGuestMic(e.target.checked)}
                  disabled={submitting}
                />
              </label>
            </div>

            <div className={styles.field}>
              <span className={styles.label}>{vi ? "Mời bạn bè" : "Invite friends"}</span>
              {friends.length === 0 ? (
                <p className={styles.mutedNote}>
                  {vi ? "Mở Bạn bè trên trang Phòng xem chung để thêm bạn bằng mã." : "Open Friends on the Rooms page to add someone by code."}
                </p>
              ) : (
                <div className={styles.friendsList}>
                  {friends.map((friend) => {
                    const checked = invitedIds.includes(friend.user_id);
                    return (
                      <label
                        key={friend.user_id}
                        className={cx(styles.friendChip, checked && styles.friendChipSelected)}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          aria-label={vi ? `Mời ${friend.username}` : `Invite ${friend.username}`}
                          onChange={() => toggleInvite(friend.user_id)}
                          disabled={submitting}
                        />
                        <span>{friend.username}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {error && (
              <p className={styles.error} role="alert">
                {error}
              </p>
            )}
          </div>

          <footer className={styles.footer}>
            <Button variant="ghost" onClick={requestClose} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" icon={Users} disabled={submitting}>
              {submitting ? (vi ? "Đang tạo…" : "Creating…") : "Create Room"}
            </Button>
          </footer>
        </form>
      </div>
    </div>
  );
}
