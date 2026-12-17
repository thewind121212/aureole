import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Check, Copy, UserMinus, UserPlus, X } from "lucide-react";
import { api, type FriendsOverview, type RoomListItem, type UserId } from "@/api";
import { Local, useLanguage } from "@/app/Language";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { FriendRequestActions } from "./FriendRequestActions";
import { friendError } from "./roomHelpers";
import { useAnnounceFriendsChanged } from "./useFriends";
import styles from "./FriendsPanel.module.scss";

interface Props {
  overview: FriendsOverview | null;
  error: string | null;
  refresh: () => void;
  rooms: RoomListItem[];
  onClose: () => void;
}

export function FriendsPanel({ overview, error, refresh, rooms, onClose }: Props) {
  const vi = useLanguage().language === "vi";
  const dialog = useRef<HTMLDialogElement>(null);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const announceFriendsChanged = useAnnounceFriendsChanged();

  useLayoutEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    return () => panel.close();
  }, []);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  function dismiss() {
    const panel = dialog.current!;
    if (panel.dataset.closing) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return onClose();
    panel.dataset.closing = "true";
    const exit = panel.animate(
      [{ transform: getComputedStyle(panel).transform }, { transform: getComputedStyle(panel).getPropertyValue("--exit") }],
      { duration: 180, easing: "ease-in", fill: "forwards" },
    );
    exit.onfinish = () => { if (panel.open) onClose(); };
  }

  async function copyCode() {
    if (!overview) return;
    try {
      await navigator.clipboard.writeText(overview.my_friend_code);
      setCopied(true);
    } catch {
      setMessage({ ok: false, text: vi ? "Nhấn giữ mã để sao chép." : "Select your code to copy it manually." });
    }
  }

  async function change(action: () => Promise<void>) {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      announceFriendsChanged();
    } catch (cause) {
      setMessage({ ok: false, text: friendError(cause, vi) });
    } finally {
      setBusy(false);
    }
  }

  function addFriend(event: FormEvent) {
    event.preventDefault();
    if (!code.trim() || busy) return;
    void change(async () => {
      const result = await api.sendFriendRequest(code.trim());
      const name = result.username ?? code.trim();
      const text = result.status === "accepted"
        ? vi ? `Bạn và ${name} đã trở thành bạn bè.` : `You and ${name} are now friends.`
        : result.status === "already_friends"
          ? vi ? `Bạn đã kết bạn với ${name}.` : `You’re already friends with ${name}.`
          : vi ? `Đã gửi lời mời đến ${name}.` : `Request sent to ${name}.`;
      setMessage({ ok: true, text });
      setCode("");
    });
  }

  function remove(id: UserId, name: string) {
    if (window.confirm(vi ? `Hủy kết bạn với ${name}?` : `Remove ${name} from friends?`)) {
      void change(() => api.deleteFriend(id));
    }
  }

  const people = overview && [
    ...overview.incoming.map(person => ({ kind: "incoming" as const, person })),
    ...overview.friends.map(person => ({ kind: "friend" as const, person })),
    ...overview.outgoing.map(person => ({ kind: "outgoing" as const, person })),
  ];

  return (
    <dialog
      ref={dialog}
      className={styles.panel}
      aria-labelledby="friends-heading"
      onCancel={(event) => { event.preventDefault(); dismiss(); }}
      onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}
    >
      <div className={styles.content}>
        <header className={styles.header}>
          <h2 id="friends-heading"><Local text="Friends" /></h2>
          <IconButton icon={X} variant="ghost" label={vi ? "Đóng" : "Close friends"} onClick={dismiss} />
        </header>
        <form className={styles.add} onSubmit={addFriend}>
          <input
            type="text"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            placeholder={vi ? "Nhập mã bạn bè" : "Enter friend code"}
            aria-label={vi ? "Mã bạn bè" : "Friend code"}
            value={code}
            onChange={(event) => { setCode(event.target.value); setMessage(null); }}
            disabled={busy}
          />
          <Button icon={UserPlus} type="submit" disabled={busy || !code.trim()}>{vi ? "Thêm" : "Add"}</Button>
        </form>
        {overview && (
          <div className={styles.code}>
            {vi ? "Mã của bạn" : "Your code"}
            <strong>{overview.my_friend_code}</strong>
            <button type="button" onClick={() => void copyCode()} aria-label={vi ? "Sao chép mã" : "Copy friend code"}>
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
              {copied ? (vi ? "Đã chép" : "Copied") : (vi ? "Sao chép" : "Copy")}
            </button>
          </div>
        )}
        {message && <p role={message.ok ? "status" : "alert"}>{message.text}</p>}
        {error && (
          <p role="alert">{error} <Button size="sm" variant="ghost" onClick={refresh}>Try again</Button></p>
        )}
        {!people && !error && <p role="status">{vi ? "Đang tải…" : "Loading…"}</p>}
        {people?.length === 0 && (
          <p className={styles.empty}>{vi ? "Chia sẻ mã của bạn để kết bạn." : "Share your code to connect with friends."}</p>
        )}
        <ul className={styles.list}>
          {people?.map(({ kind, person }) => {
            const { user_id, username } = person;
            const hosting = kind === "friend" && rooms.some(room => room.host_user_id === user_id && room.host_online);
            return (
              <li key={user_id} className={styles.row} data-kind={kind}>
                <span className={styles.avatar}><UserAvatar userId={user_id} name={username} /></span>
                <div className={styles.name}>
                  <strong>{username}</strong>
                  {kind === "incoming" && <small>{vi ? "Muốn kết bạn" : "Wants to be friends"}</small>}
                  {hosting && <small className={styles.online}>{vi ? "Đang mở phòng" : "Hosting a room"}</small>}
                  {kind === "outgoing" && <small>{vi ? "Đang chờ" : "Pending"}</small>}
                </div>
                {kind === "incoming" && <FriendRequestActions request={person} />}
                {kind === "friend" && (
                  <IconButton
                    icon={UserMinus}
                    variant="ghost"
                    label={vi ? `Hủy kết bạn với ${username}` : `Remove friend ${username}`}
                    disabled={busy}
                    onClick={() => remove(user_id, username)}
                  />
                )}
                {kind === "outgoing" && (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={vi ? `Hủy lời mời đến ${username}` : `Cancel friend request to ${username}`}
                    disabled={busy}
                    onClick={() => void change(() => api.deleteFriend(user_id))}
                  >
                    Cancel
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </dialog>
  );
}
