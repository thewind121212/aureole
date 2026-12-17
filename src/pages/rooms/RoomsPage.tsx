import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Clock,
  Crown,
  Film,
  Globe,
  Lock,
  Pause,
  Plus,
  RotateCw,
  ShieldCheck,
  UserCheck,
  Users,
} from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { api, type RoomAccessState, type RoomListItem } from "@/api";
import { useCurrentUser } from "@/app/CurrentUser";
import { Local, useLanguage } from "@/app/Language";
import { paths } from "@/app/paths";
import { Notice } from "@/components/feedback/Notice";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Skeleton } from "@/components/ui/Skeleton";
import { UserAvatar } from "@/components/ui/UserAvatar";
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
  const { language } = useLanguage();
  const vi = language === "vi";
  const { user, can } = useCurrentUser();
  const { library, error: libraryError } = useLibrary();
  const [rooms, setRooms] = useState<RoomListItem[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(true);
  const [roomsError, setRoomsError] = useState<string | null>(null);

  const [params, setParams] = useSearchParams();
  const friendsOpen = params.has("friends") && can("friends");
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
          {can("friends") && (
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
          )}
          <IconButton
            icon={RotateCw}
            label={vi ? "Làm mới danh sách phòng" : "Refresh rooms"}
            onClick={() => {
              void loadRooms();
              void refreshFriends();
            }}
          />
          {can("create_rooms") && (
            <Button
              variant="primary"
              size="md"
              icon={Plus}
              onClick={() => setCreateOpen(true)}
            >
              Create Room
            </Button>
          )}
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
                can("create_rooms") && (
                  <Button variant="primary" icon={Plus} onClick={() => setCreateOpen(true)}>
                    Create Room
                  </Button>
                )
              }
            >
              {!can("create_rooms")
                ? vi
                  ? "Khi có người mở phòng, phòng sẽ hiện ở đây."
                  : "Rooms show up here when someone opens one."
                : vi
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
                const action = roomActions[room.access_state][language];
                const isPublic = room.visibility === "public";
                const visibilityLabel = isPublic ? (vi ? "Công khai" : "Public") : (vi ? "Riêng tư" : "Invite");
                const roleLabel = isHost ? (vi ? "Chủ phòng" : "Host") : (vi ? "Cần duyệt" : "Approval");
                const locked =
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
                        <div className={styles.artChips}>
                          <span role="img" aria-label={visibilityLabel} title={visibilityLabel}>
                            {isPublic ? <Globe aria-hidden /> : <Lock aria-hidden />}
                          </span>
                          {(isHost || room.require_approval) && (
                            <span role="img" aria-label={roleLabel} title={roleLabel}>
                              {isHost ? <Crown aria-hidden /> : <ShieldCheck aria-hidden />}
                            </span>
                          )}
                          <span className={styles.viewers}>
                            <Users aria-hidden />{room.viewer_count}
                            <span className="visually-hidden">{vi ? " người xem" : " viewers"}</span>
                          </span>
                        </div>
                        <div className={styles.mediaCaption}>
                          {isStandby ? <Film aria-hidden /> : room.paused ? <Pause aria-hidden /> : <span className={styles.liveDot} />}
                          <span>{mediaLabel}</span>
                        </div>
                      </div>
                    </div>

                    <div className={styles.roomInfo}>
                      <div>
                        <h3 className={styles.roomName}>
                          {locked ? room.name : (
                            <Link to={paths.room(room.id)} className={styles.roomLink} aria-label={`${action} ${room.name}`}>
                              {room.name}
                            </Link>
                          )}
                        </h3>
                        <div className={styles.roomMeta}>
                          <span className={styles.host}>
                            <span className="visually-hidden">{vi ? "Chủ phòng · " : "Host · "}</span>
                            {room.host_name}
                          </span>
                          {locked || room.access_state === "pending" ? (
                            <span className={styles.accessStatus}>
                              {locked ? <Lock aria-hidden /> : <Clock aria-hidden />}{action}
                            </span>
                          ) : !isStandby && room.paused && (
                            <span className={styles.paused}>{vi ? "Tạm dừng" : "Paused"}</span>
                          )}
                        </div>
                      </div>
                      <span className={styles.hostAvatar} title={room.host_name}>
                        <UserAvatar userId={room.host_user_id} name={room.host_name} />
                      </span>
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

      {createOpen && can("create_rooms") && (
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
