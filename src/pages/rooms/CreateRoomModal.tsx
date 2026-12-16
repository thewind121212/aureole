import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { Globe, Lock, Users, X } from "lucide-react";
import { useNavigate } from "react-router";
import { api, type FriendSummary, type MediaId, type RoomVisibility, type UserId } from "@/api";
import { paths } from "@/app/paths";
import { Button } from "@/components/ui/Button";
import { useLibrary } from "@/hooks/useLibrary";
import { cx } from "@/lib/cx";
import { headline, type LibraryItem } from "@/lib/library";
import styles from "./CreateRoomModal.module.scss";

export interface CreateRoomModalProps {
  open: boolean;
  onClose: () => void;
  /** Pre-selected movie or episode ID when launched from a title page. */
  initialMediaId?: MediaId;
  /** Optional pre-filled room title. */
  initialRoomName?: string;
  /** Optional library items already loaded by the parent page. */
  items?: readonly LibraryItem[];
}

export function formatLibraryOption(item: LibraryItem): string {
  if (item.kind === "episode") {
    const showName = headline(item);
    return item.episodeCode ? `${showName} · ${item.episodeCode} — ${item.name}` : `${showName} — ${item.name}`;
  }
  return item.year ? `${item.name} (${item.year})` : item.name;
}

export function CreateRoomModal({
  open,
  onClose,
  initialMediaId,
  initialRoomName,
  items: passedItems,
}: CreateRoomModalProps) {
  const navigate = useNavigate();
  const { library } = useLibrary();
  const titleId = useId();
  const nameInputId = useId();
  const mediaSelectId = useId();

  const items = useMemo(
    () => (passedItems ?? library?.items ?? []).filter((item) => !item.explore),
    [passedItems, library?.items],
  );

  const [name, setName] = useState("");
  const [mediaId, setMediaId] = useState<MediaId>("");
  const [visibility, setVisibility] = useState<RoomVisibility>("public");
  const [requireApproval, setRequireApproval] = useState(false);
  const [allowGuestControl, setAllowGuestControl] = useState(false);
  const [friends, setFriends] = useState<FriendSummary[]>([]);
  const [invitedIds, setInvitedIds] = useState<UserId[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wasOpenRef = useRef(false);

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open || wasOpen) return;
    const defaultItem =
      (initialMediaId ? items.find((i) => i.id === initialMediaId) : undefined) ?? items[0];
    setMediaId(defaultItem?.id ?? initialMediaId ?? "");
    setName(initialRoomName ?? (defaultItem ? `${headline(defaultItem)} Watch Party` : "Movie Night"));
    setVisibility("public");
    setRequireApproval(false);
    setAllowGuestControl(false);
    setInvitedIds([]);
    setError(null);
  }, [open, initialMediaId, initialRoomName, items]);

  useEffect(() => {
    if (!open || mediaId || items.length === 0) return;
    const defaultItem =
      (initialMediaId ? items.find((i) => i.id === initialMediaId) : undefined) ?? items[0];
    if (defaultItem) setMediaId(defaultItem.id);
  }, [open, mediaId, initialMediaId, items]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    api
      .listFriends(controller.signal)
      .then((overview) => {
        if (!controller.signal.aborted) setFriends(overview.friends);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFriends([]);
      });
    return () => controller.abort();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, submitting, onClose]);

  if (!open) return null;

  const toggleInvite = (userId: UserId) => {
    setInvitedIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Please enter a room name.");
      return;
    }
    if (!mediaId) {
      setError("Please choose a movie or episode from the library.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await api.createRoom({
        name: trimmedName,
        media_id: mediaId,
        visibility,
        require_approval: requireApproval,
        allow_guest_control: allowGuestControl,
        invite_user_ids: invitedIds.length > 0 ? invitedIds : undefined,
      });
      onClose();
      navigate(paths.room(created.id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setSubmitting(false);
    }
  };

  return (
    <div
      className={styles.backdrop}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className={styles.header}>
          <div className={styles.headerText}>
            <div className={styles.eyebrow}>
              <Users aria-hidden />
              Watch Together
            </div>
            <h2 id={titleId} className={styles.title}>
              Create a Watch Room
            </h2>
            <p className={styles.subtitle}>
              Stream in sync with friends, chat live, and react in real time.
            </p>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            disabled={submitting}
            aria-label="Close create room dialog"
          >
            <X aria-hidden />
          </button>
        </header>

        <form className={styles.form} onSubmit={(e) => void handleSubmit(e)}>
          <div className={styles.body}>
            <div className={styles.field}>
              <label htmlFor={nameInputId} className={styles.label}>
                Room name
              </label>
              <input
                id={nameInputId}
                type="text"
                className={styles.input}
                value={name}
                maxLength={80}
                placeholder="Friday Movie Night"
                aria-label="Room name"
                onChange={(e) => setName(e.target.value)}
                disabled={submitting}
                required
              />
            </div>

            <div className={styles.field}>
              <label htmlFor={mediaSelectId} className={styles.label}>
                Movie or episode
              </label>
              <select
                id={mediaSelectId}
                className={styles.select}
                value={mediaId}
                aria-label="Choose movie or episode"
                onChange={(e) => setMediaId(e.target.value)}
                disabled={submitting || items.length === 0}
                required
              >
                {items.length === 0 ? (
                  <option value="">No library titles available</option>
                ) : (
                  items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {formatLibraryOption(item)}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className={styles.field}>
              <span className={styles.label}>Visibility</span>
              <div className={styles.visibilityRow} role="radiogroup" aria-label="Room visibility">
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
                    Public
                  </span>
                  <span className={styles.visDesc}>Visible on the Rooms page so anyone on the server can join.</span>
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
                    Invite only
                  </span>
                  <span className={styles.visDesc}>Hidden from public listing. Only invited friends or link holders can enter.</span>
                </button>
              </div>
            </div>

            <div className={styles.toggles}>
              <label className={styles.toggleRow}>
                <span className={styles.toggleText}>
                  <span className={styles.toggleTitle}>Require host approval</span>
                  <span className={styles.toggleHint}>
                    Guests wait in the knock lobby until you click Accept.
                  </span>
                </span>
                <input
                  type="checkbox"
                  className={styles.checkbox}
                  checked={requireApproval}
                  aria-label="Require host approval"
                  onChange={(e) => setRequireApproval(e.target.checked)}
                  disabled={submitting}
                />
              </label>

              <label className={styles.toggleRow}>
                <span className={styles.toggleText}>
                  <span className={styles.toggleTitle}>Allow anyone to control playback</span>
                  <span className={styles.toggleHint}>
                    Let admitted guests play, pause, seek, and switch titles.
                  </span>
                </span>
                <input
                  type="checkbox"
                  className={styles.checkbox}
                  checked={allowGuestControl}
                  aria-label="Allow anyone to control playback"
                  onChange={(e) => setAllowGuestControl(e.target.checked)}
                  disabled={submitting}
                />
              </label>
            </div>

            <div className={styles.field}>
              <span className={styles.label}>Invite friends</span>
              {friends.length === 0 ? (
                <p className={styles.mutedNote}>
                  Add friends by User ID on the Rooms page to invite them with one click.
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
                          aria-label={`Invite ${friend.username}`}
                          onChange={() => toggleInvite(friend.user_id)}
                          disabled={submitting}
                        />
                        <span>{friend.username}</span>
                        <span className={styles.friendId}>#{friend.user_id}</span>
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
            <Button variant="ghost" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" icon={Users} disabled={submitting || !mediaId}>
              {submitting ? "Creating…" : "Create Room"}
            </Button>
          </footer>
        </form>
      </div>
    </div>
  );
}
