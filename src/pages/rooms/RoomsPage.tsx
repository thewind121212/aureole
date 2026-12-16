import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Clock,
  Crown,
  Film,
  Globe,
  Lock,
  LogOut,
  Pause,
  Plus,
  RotateCw,
  ShieldCheck,
  User,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { useNavigate, useSearchParams } from "react-router";
import { api, type RoomAccessState, type RoomListItem } from "@/api";
import { useCurrentUser } from "@/app/CurrentUser";
import { Local, useLanguage } from "@/app/Language";
import { paths } from "@/app/paths";
import { Notice } from "@/components/feedback/Notice";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Skeleton } from "@/components/ui/Skeleton";
import { useLibrary } from "@/hooks/useLibrary";
import { headline } from "@/lib/library";
import { CreateRoomModal } from "./CreateRoomModal";
import { FriendsPanel } from "./FriendsPanel";
import { useFriends } from "./useFriends";
import { RoomStandbyArt } from "./RoomStandbyArt";
import { roomError } from "./roomHelpers";
import styles from "./RoomsPage.module.scss";

const roomActions: Record<RoomAccessState, { vi: string; en: string }> = {
  admitted: { vi: "Vào phòng", en: "Enter" },
  pending: { vi: "Chờ duyệt", en: "Waiting" },
  can_join: { vi: "Tham gia", en: "Join" },
  declined: { vi: "Bị từ chối", en: "Declined" },
  kicked: { vi: "Đã bị mời ra", en: "Removed" },
  closed: { vi: "Đã đóng", en: "Closed" },
  needs_invite: { vi: "Cần lời mời", en: "Invite only" },
};

export function RoomsPage() {
  const navigate = useNavigate();
  const { language } = useLanguage();
  const vi = language === "vi";
  const { user, isSuperAdmin } = useCurrentUser();
  const { library, error: libraryError } = useLibrary();
  const [roomBusyId, setRoomBusyId] = useState<string | null>(null);
  const [roomActionError, setRoomActionError] = useState<string | null>(null);

  const [rooms, setRooms] = useState<RoomListItem[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(true);
  const [roomsError, setRoomsError] = useState<string | null>(null);

  const [params, setParams] = useSearchParams();
  const friendsOpen = params.has("friends");
  const friends = useFriends();
  const pending = friends.overview?.incoming.length ?? 0;
  function showFriends(open: boolean) {
    const next = new URLSearchParams(params);
    if (open) next.set("friends", "1");
    else next.delete("friends");
    setParams(next, { replace: true, preventScrollReset: true });
  }
  const [createOpen, setCreateOpen] = useState(false);

  const mediaById = useMemo(() => {
    const map = new Map<string, NonNullable<typeof library>["items"][number]>();
    for (const item of library?.items ?? []) {
      map.set(item.id, item);
    }
    return map;
  }, [library?.items]);

  const loadRooms = useCallback(async (signal?: AbortSignal, silent = false) => {
    if (!silent) {
      setRoomsLoading(true);
      setRoomsError(null);
    }
    try {
      const result = await api.listRooms(signal);
      if (signal?.aborted) return;
      setRooms(result);
      setRoomsError(null);
    } catch (cause) {
      if (!signal?.aborted && !silent) setRoomsError(roomError(cause, vi));
    } finally {
      if (!signal?.aborted) setRoomsLoading(false);
    }
  }, []);

  const refreshFriends = friends.refresh;
  useEffect(() => {
    const controller = new AbortController();
    void loadRooms(controller.signal);
    const interval = window.setInterval(() => {
      void loadRooms(controller.signal, true);
      void refreshFriends();
    }, 15_000);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [loadRooms, refreshFriends]);

  const enterRoom = (room: RoomListItem) => {
    navigate(paths.room(room.id));
  };

  /** Close for everyone (its host or the server owner), or leave as a guest. */
  const handleRoomExit = async (room: RoomListItem, action: "close" | "leave") => {
    if (action === "close") {
      const prompt = vi ? `Đóng phòng “${room.name}” cho tất cả mọi người?` : `Close "${room.name}" for everyone in it?`;
      if (!window.confirm(prompt)) return;
    }
    setRoomBusyId(room.id);
    setRoomActionError(null);
    try {
      if (action === "close") await api.closeRoom(room.id);
      else await api.leaveRoom(room.id);
      await loadRooms(undefined, true);
    } catch (cause) {
      setRoomActionError(roomError(cause, vi));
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
          <Button
            variant="secondary"
            icon={UserCheck}
            aria-haspopup="dialog"
            aria-expanded={friendsOpen}
            onClick={() => showFriends(true)}
          >
            <Local text="Friends" />
            {pending > 0 && <span className={styles.pending}>{pending}</span>}
          </Button>
          <IconButton
            icon={RotateCw}
            label={vi ? "Làm mới danh sách phòng" : "Refresh rooms"}
            onClick={() => {
              void loadRooms();
              void refreshFriends();
            }}
          />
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
                <Button variant="secondary" icon={RotateCw} onClick={() => void loadRooms(undefined, false)}>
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
                  ? (vi ? "Đang chọn phim" : "Choosing a title")
                  : media
                    ? media.kind === "episode" && media.episodeCode
                      ? `${headline(media)} · ${media.episodeCode}`
                      : headline(media)
                    : (vi ? "Phim trong thư viện" : "Library title");

                const isHost = room.host_user_id === user?.id;
                const ctaLabel = roomActions[room.access_state][language];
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
                              {room.visibility === "public" ? (vi ? "Công khai" : "Public") : (vi ? "Riêng tư" : "Invite")}
                            </Badge>
                            {isHost ? (
                              <Badge tone="warning" surface="overlay" icon={Crown}>
                                {vi ? "Chủ phòng" : "Host"}
                              </Badge>
                            ) : room.require_approval && (
                              <Badge tone="warning" surface="overlay" icon={ShieldCheck}>
                                {vi ? "Cần duyệt" : "Approval"}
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
                          <User aria-hidden size={14} />
                          <span className={styles.host}>
                            {!isHost && (vi ? "Chủ phòng · " : "Host · ")}{room.host_name}
                          </span>
                          {!isStandby && room.paused && (
                            <span className={styles.paused}><Pause aria-hidden />{vi ? "Tạm dừng" : "Paused"}</span>
                          )}
                        </div>
                      </div>

                      <div className={styles.roomFooter}>
                        {(isHost || isSuperAdmin) && (
                          <Button
                            size="sm"
                            variant="danger"
                            icon={X}
                            disabled={roomBusyId === room.id}
                            aria-label={vi ? `Đóng phòng ${room.name}` : `Close ${room.name}`}
                            onClick={() => void handleRoomExit(room, "close")}
                          >
                            {vi ? "Đóng" : "Close"}
                          </Button>
                        )}
                        {!isHost && room.access_state === "admitted" && (
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={LogOut}
                            disabled={roomBusyId === room.id}
                            aria-label={vi ? `Rời phòng ${room.name}` : `Leave ${room.name}`}
                            onClick={() => void handleRoomExit(room, "leave")}
                          >
                            {vi ? "Rời" : "Leave"}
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
      </div>

      {friendsOpen && (
        <FriendsPanel {...friends} rooms={rooms} onClose={() => showFriends(false)} />
      )}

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
