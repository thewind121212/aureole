import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Check,
  Clock,
  Copy,
  Film,
  Globe,
  Lock,
  LogOut,
  Pause,
  Play,
  Plus,
  RotateCw,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useNavigate } from "react-router";
import { api, type FriendsOverview, type RoomListItem, type UserId } from "@/api";
import { useCurrentUser } from "@/app/CurrentUser";
import { Local, useLanguage } from "@/app/Language";
import { paths } from "@/app/paths";
import { Notice } from "@/components/feedback/Notice";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useLibrary } from "@/hooks/useLibrary";
import { headline } from "@/lib/library";
import { CreateRoomModal } from "./CreateRoomModal";
import { RoomStandbyArt } from "./RoomStandbyArt";
import styles from "./RoomsPage.module.scss";

export function RoomsPage() {
  const navigate = useNavigate();
  const vi = useLanguage().language === "vi";
  const { user, isSuperAdmin } = useCurrentUser();
  const { library, error: libraryError } = useLibrary();
  const [roomBusyId, setRoomBusyId] = useState<string | null>(null);
  const [roomActionError, setRoomActionError] = useState<string | null>(null);

  const [rooms, setRooms] = useState<RoomListItem[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(true);
  const [roomsError, setRoomsError] = useState<string | null>(null);

  const [friends, setFriends] = useState<FriendsOverview | null>(null);
  const [friendsError, setFriendsError] = useState<string | null>(null);

  const [friendIdInput, setFriendIdInput] = useState("");
  const [friendActionMsg, setFriendActionMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [friendBusy, setFriendBusy] = useState(false);

  const [copiedId, setCopiedId] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  const mediaById = useMemo(() => {
    const map = new Map<string, NonNullable<typeof library>["items"][number]>();
    for (const item of library?.items ?? []) {
      map.set(item.id, item);
    }
    return map;
  }, [library?.items]);

  const loadAll = useCallback(async (signal?: AbortSignal, silent = false) => {
    if (!silent) {
      setRoomsLoading(true);
      setRoomsError(null);
      setFriendsError(null);
    }
    const [roomsRes, friendsRes] = await Promise.allSettled([
      api.listRooms(signal),
      api.listFriends(signal),
    ]);
    if (signal?.aborted) return;

    if (roomsRes.status === "fulfilled") {
      setRooms(roomsRes.value);
      setRoomsError(null);
    } else if (!silent) {
      setRoomsError(roomsRes.reason instanceof Error ? roomsRes.reason.message : String(roomsRes.reason));
    }

    if (friendsRes.status === "fulfilled") {
      setFriends(friendsRes.value);
      setFriendsError(null);
    } else if (!silent) {
      setFriendsError(friendsRes.reason instanceof Error ? friendsRes.reason.message : String(friendsRes.reason));
    }

    setRoomsLoading(false);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadAll(controller.signal, false);
    const interval = window.setInterval(() => {
      void loadAll(undefined, true);
    }, 15_000);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [loadAll]);

  const myUserId = friends?.my_user_id ?? user?.id ?? null;

  const handleCopyMyId = async () => {
    if (myUserId === null) return;
    try {
      await navigator.clipboard.writeText(String(myUserId));
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1_800);
    } catch {
      // Fallback: ignore clipboard permission errors.
    }
  };

  const handleAddFriend = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(friendIdInput.trim().replace(/^#/, ""), 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setFriendActionMsg({ ok: false, text: "Enter a valid numeric User ID." });
      return;
    }
    setFriendBusy(true);
    setFriendActionMsg(null);
    try {
      const res = await api.sendFriendRequest(parsed);
      setFriendIdInput("");
      if (res.status === "accepted") {
        setFriendActionMsg({ ok: true, text: "Friend request accepted — you are now friends!" });
      } else if (res.status === "already_friends") {
        setFriendActionMsg({ ok: true, text: "You are already friends with this user." });
      } else {
        setFriendActionMsg({ ok: true, text: `Friend request sent to #${parsed}.` });
      }
      await loadAll(undefined, true);
    } catch (cause) {
      setFriendActionMsg({
        ok: false,
        text: cause instanceof Error ? cause.message : String(cause),
      });
    } finally {
      setFriendBusy(false);
    }
  };

  const handleAcceptFriend = async (userId: UserId) => {
    setFriendBusy(true);
    setFriendActionMsg(null);
    try {
      await api.acceptFriendRequest(userId);
      setFriendActionMsg({ ok: true, text: "Friend request accepted." });
      await loadAll(undefined, true);
    } catch (cause) {
      setFriendActionMsg({ ok: false, text: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setFriendBusy(false);
    }
  };

  const handleDeleteFriend = async (userId: UserId) => {
    setFriendBusy(true);
    setFriendActionMsg(null);
    try {
      await api.deleteFriend(userId);
      await loadAll(undefined, true);
    } catch (cause) {
      setFriendActionMsg({ ok: false, text: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setFriendBusy(false);
    }
  };

  const enterRoom = (room: RoomListItem) => {
    navigate(paths.room(room.id));
  };

  /** Close for everyone (its host or the server owner), or leave as a guest. */
  const handleRoomExit = async (room: RoomListItem, action: "close" | "leave") => {
    if (action === "close" && !window.confirm(`Close "${room.name}" for everyone in it?`)) return;
    setRoomBusyId(room.id);
    setRoomActionError(null);
    try {
      if (action === "close") await api.closeRoom(room.id);
      else await api.leaveRoom(room.id);
      await loadAll(undefined, true);
    } catch (cause) {
      setRoomActionError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRoomBusyId(null);
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <span className={styles.eyebrow}>
            <Local text="Watch together" />
          </span>
          <h1 className={styles.title}>
            <Local text="Watch Rooms" />
          </h1>
          <p className={styles.subtitle}>
            {vi
              ? "Mời bạn bè cùng xem phim trong thư viện và trò chuyện trực tiếp."
              : "Sync playback across browsers, chat live, and invite friends from your server library."}
          </p>
        </div>

        <div className={styles.headerActions}>
          {myUserId !== null && (
            <div className={styles.idBadge} data-testid="my-friend-id">
              <span>{vi ? "ID của bạn" : "Your Friend ID"}</span>
              <strong>#{myUserId}</strong>
              <button
                type="button"
                className={styles.copyBtn}
                aria-label={vi ? "Sao chép ID của bạn" : "Copy your Friend ID"}
                onClick={() => void handleCopyMyId()}
              >
                {copiedId ? <Check aria-hidden /> : <Copy aria-hidden />}
                <span>{copiedId ? (vi ? "Đã chép" : "Copied") : (vi ? "Sao chép" : "Copy")}</span>
              </button>
            </div>
          )}

          <Button
            variant="secondary"
            size="md"
            icon={RotateCw}
            aria-label={vi ? "Làm mới danh sách phòng" : "Refresh rooms"}
            onClick={() => void loadAll(undefined, false)}
          >
            Refresh
          </Button>

          <Button
            variant="primary"
            size="md"
            icon={Plus}
            onClick={() => setCreateOpen(true)}
          >
            Create Room
          </Button>
        </div>
      </header>

      <div className={styles.layout}>
        <section aria-labelledby="active-rooms-heading">
          <div className={styles.sectionHeader}>
            <h2 id="active-rooms-heading" className={styles.sectionTitle}>
              <Users aria-hidden />
              {vi ? "Phòng đang mở" : "Active Rooms"}
              <span className={styles.countPill}>{rooms.length}</span>
            </h2>
          </div>
          {roomActionError && (
            <p className={styles.roomActionError} role="alert">
              {roomActionError}
            </p>
          )}

          {roomsLoading ? (
            <div className={styles.skeletonGrid} role="status">
              <span className="visually-hidden">{vi ? "Đang tải danh sách phòng" : "Loading rooms"}</span>
              <Skeleton className={styles.skeletonCard} />
              <Skeleton className={styles.skeletonCard} />
            </div>
          ) : roomsError ? (
            <Notice
              className={styles.notice}
              kind="error"
              title={vi ? "Không tải được danh sách phòng." : "Could not load watch rooms."}
              action={
                <Button variant="secondary" icon={RotateCw} onClick={() => void loadAll(undefined, false)}>
                  Try again
                </Button>
              }
            >
              {roomsError}
            </Notice>
          ) : rooms.length === 0 ? (
            <Notice
              className={styles.notice}
              title={vi ? "Chưa có phòng nào đang mở." : "No active watch rooms right now."}
              action={
                <Button variant="primary" icon={Plus} onClick={() => setCreateOpen(true)}>
                  Create Room
                </Button>
              }
            >
              {vi
                ? "Chọn phim hoặc tập phim trong thư viện để tạo phòng và mời bạn bè xem cùng."
                : "Start a room for any movie or episode in your library and invite friends to watch together in sync."}
            </Notice>
          ) : (
            <div className={styles.roomsGrid}>
              {rooms.map((room) => {
                const isStandby = !room.media_id;
                const media = isStandby ? undefined : mediaById.get(room.media_id);
                const art = media?.title?.backdrop_url ?? media?.still ?? media?.title?.poster_url ?? null;
                const mediaLabel = isStandby
                  ? (vi ? "Chế độ chờ · Chưa chọn phim" : "Standby · No title chosen")
                  : media
                    ? media.kind === "episode" && media.episodeCode
                      ? `${headline(media)} · ${media.episodeCode}`
                      : headline(media)
                    : (vi ? "Phim trong thư viện" : "Library title");

                const ctaLabel =
                  room.access_state === "admitted"
                    ? "Enter"
                    : room.access_state === "pending"
                      ? "Waiting"
                      : room.access_state === "can_join"
                        ? "Join"
                        : room.access_state === "declined"
                          ? "Declined"
                          : room.access_state === "kicked"
                            ? "Removed"
                            : room.access_state === "closed"
                              ? "Closed"
                              : "Invite only";
                const ctaDisabled =
                  room.access_state === "needs_invite" ||
                  room.access_state === "declined" ||
                  room.access_state === "kicked" ||
                  room.access_state === "closed";

                return (
                  <article key={room.id} className={styles.roomCard} data-room-id={room.id}>
                    <div className={styles.roomArt}>
                      {art ? (
                        <img className={styles.roomImg} src={art} alt={mediaLabel} loading="lazy" />
                      ) : isStandby ? (
                        <RoomStandbyArt className={styles.roomImg} />
                      ) : (
                        <div className={styles.roomArtFallback}>
                          <Film aria-hidden />
                        </div>
                      )}
                      <div className={styles.roomArtOverlay}>
                        <div className={styles.artTop}>
                          <div className={styles.artChips}>
                            <Badge
                              tone={room.visibility === "public" ? "glow" : "accent"}
                              surface="overlay"
                              icon={room.visibility === "public" ? Globe : Lock}
                            >
                              {room.visibility === "public" ? "Public" : "Invite"}
                            </Badge>
                            {room.require_approval && (
                              <Badge tone="warning" surface="overlay" icon={ShieldCheck}>
                                Approval
                              </Badge>
                            )}
                          </div>
                          <Badge tone="neutral" surface="overlay" icon={Users}>
                            {room.viewer_count}
                          </Badge>
                        </div>
                        <span className={styles.mediaCaption}>{mediaLabel}</span>
                      </div>
                    </div>

                    <div className={styles.roomBody}>
                      <div>
                        <h3 className={styles.roomName}>{room.name}</h3>
                        <div className={styles.roomMeta}>
                          <span>Host: {room.host_name}</span>
                          <span>•</span>
                          <span>
                            {isStandby
                              ? (vi ? "Chế độ chờ" : "Standby")
                              : room.paused
                                ? "Paused"
                                : "Playing"}
                          </span>
                        </div>
                      </div>

                      <div className={styles.roomFooter}>
                        <Badge
                          tone={isStandby ? "glow" : room.paused ? "neutral" : "success"}
                          icon={isStandby ? Sparkles : room.paused ? Pause : Play}
                        >
                          {isStandby ? (vi ? "Chờ phim" : "Standby") : room.paused ? "Paused" : "Live"}
                        </Badge>
                        {(room.host_user_id === user?.id || isSuperAdmin) && (
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={X}
                            disabled={roomBusyId === room.id}
                            aria-label={`Close ${room.name}`}
                            onClick={() => void handleRoomExit(room, "close")}
                          >
                            Close
                          </Button>
                        )}
                        {room.host_user_id !== user?.id && room.access_state === "admitted" && (
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={LogOut}
                            disabled={roomBusyId === room.id}
                            aria-label={`Leave ${room.name}`}
                            onClick={() => void handleRoomExit(room, "leave")}
                          >
                            Leave
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant={
                            room.access_state === "pending" ? "secondary" : "primary"
                          }
                          icon={room.access_state === "pending" ? Clock : Users}
                          disabled={ctaDisabled}
                          aria-label={`${ctaLabel} ${room.name}`}
                          onClick={() => enterRoom(room)}
                        >
                          {ctaLabel}
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <aside className={styles.friendsPanel} aria-labelledby="friends-heading">
          <div className={styles.sectionHeader} style={{ marginBottom: 0 }}>
            <h2 id="friends-heading" className={styles.sectionTitle}>
              <UserCheck aria-hidden />
              <Local text="Friends" />
              <span className={styles.countPill}>{friends?.friends.length ?? 0}</span>
            </h2>
          </div>

          <form className={styles.addForm} onSubmit={(e) => void handleAddFriend(e)}>
            <label htmlFor="add-friend-id" className={styles.groupLabel}>
              Add friend by User ID
            </label>
            <div className={styles.addRow}>
              <input
                id="add-friend-id"
                type="number"
                min={1}
                step={1}
                className={styles.idInput}
                value={friendIdInput}
                onChange={(e) => setFriendIdInput(e.target.value)}
                placeholder="e.g. 2"
                aria-label="Friend User ID"
                disabled={friendBusy}
              />
              <Button type="submit" size="sm" variant="primary" icon={UserPlus} disabled={friendBusy}>
                Add
              </Button>
            </div>
            {friendActionMsg && (
              <p
                className={friendActionMsg.ok ? styles.feedbackOk : styles.feedbackErr}
                role="status"
              >
                {friendActionMsg.text}
              </p>
            )}
            {friendsError && (
              <p className={styles.feedbackErr} role="alert">
                {friendsError}
              </p>
            )}
          </form>

          {friends && friends.incoming.length > 0 && (
            <div className={styles.friendGroup}>
              <div className={styles.groupLabel}>
                <span>Incoming requests</span>
                <Badge tone="accent">{friends.incoming.length}</Badge>
              </div>
              <ul className={styles.friendList}>
                {friends.incoming.map((req) => (
                  <li key={req.user_id} className={styles.friendRow}>
                    <div className={styles.friendInfo}>
                      <span className={styles.friendName}>{req.username}</span>
                      <span className={styles.friendSub}>ID #{req.user_id}</span>
                    </div>
                    <div className={styles.friendActions}>
                      <Button
                        size="sm"
                        variant="primary"
                        icon={Check}
                        disabled={friendBusy}
                        aria-label={`Accept friend request from ${req.username}`}
                        onClick={() => void handleAcceptFriend(req.user_id)}
                      >
                        Accept
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={X}
                        disabled={friendBusy}
                        aria-label={`Decline friend request from ${req.username}`}
                        onClick={() => void handleDeleteFriend(req.user_id)}
                      >
                        Decline
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className={styles.friendGroup}>
            <div className={styles.groupLabel}>
              <span>Accepted friends</span>
              <span>{friends?.friends.length ?? 0}</span>
            </div>
            {!friends || friends.friends.length === 0 ? (
              <p className={styles.emptyMuted}>
                No friends yet. Share your Friend ID (#{myUserId ?? "…"}) or enter a friend’s User ID above.
              </p>
            ) : (
              <ul className={styles.friendList}>
                {friends.friends.map((friend) => (
                  <li key={friend.user_id} className={styles.friendRow}>
                    <div className={styles.friendInfo}>
                      <span className={styles.friendName}>{friend.username}</span>
                      <span className={styles.friendSub}>ID #{friend.user_id}</span>
                    </div>
                    <div className={styles.friendActions}>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={UserMinus}
                        disabled={friendBusy}
                        aria-label={`Remove friend ${friend.username}`}
                        onClick={() => void handleDeleteFriend(friend.user_id)}
                      >
                        Remove
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {friends && friends.outgoing.length > 0 && (
            <div className={styles.friendGroup}>
              <div className={styles.groupLabel}>
                <span>Outgoing pending</span>
                <span>{friends.outgoing.length}</span>
              </div>
              <ul className={styles.friendList}>
                {friends.outgoing.map((req) => (
                  <li key={req.user_id} className={styles.friendRow}>
                    <div className={styles.friendInfo}>
                      <span className={styles.friendName}>{req.username}</span>
                      <span className={styles.friendSub}>ID #{req.user_id} · Pending</span>
                    </div>
                    <div className={styles.friendActions}>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={friendBusy}
                        aria-label={`Cancel friend request to ${req.username}`}
                        onClick={() => void handleDeleteFriend(req.user_id)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>

      {createOpen && (
        <CreateRoomModal
          items={library?.items}
          progressById={library?.progressById}
          libraryError={libraryError}
          onClose={() => setCreateOpen(false)}
        />
      )}
    </div>
  );
}
