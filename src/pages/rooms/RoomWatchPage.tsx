import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Clock,
  Copy,
  Crown,
  Globe,
  Link2,
  Lock,
  LogOut,
  MessageSquare,
  MicOff,
  Send,
  Settings,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import {
  api,
  ROOM_REACTION_EMOJIS,
  type MediaId,
  type UpdateRoomRequest,
  type UserId,
} from "@/api";
import { useCurrentUser } from "@/app/CurrentUser";
import { useLanguage } from "@/app/Language";
import { paths } from "@/app/paths";
import { FullPageLoader } from "@/components/feedback/FullPageLoader";
import { Notice } from "@/components/feedback/Notice";
import { fullScreenOnlyBrowser, stayedInApp } from "@/components/player/inAppBrowser";
import { useExpandedPlayer } from "@/components/player/landscape";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { useLibrary } from "@/hooks/useLibrary";
import { cx } from "@/lib/cx";
import { episodeAfter, episodeBefore, headline, showKey } from "@/lib/library";
import { Player, type RoomSyncBridge } from "@/pages/watch/Player";
import { InviteDialog } from "./InviteDialog";
import { OpenInSafari } from "./OpenInSafari";
import { useRoomGuest, useRoomHeaderSlot } from "./RoomGuest";
import { RoomActionDialog, type RoomAction } from "./RoomActionDialog";
import { RoomMediaPicker } from "./RoomMediaPicker";
import { RoomStandbyArt } from "./RoomStandbyArt";
import { useFriends } from "./useFriends";
import { isNearBottom, friendError, roomError } from "./roomHelpers";
import { projectTargetPosition } from "./syncEngine";
import { useRoomMediaItem } from "./useRoomMediaItem";
import { useWatchRoom } from "./useWatchRoom";
import styles from "./RoomWatchPage.module.scss";

type SidebarTab = "chat" | "people" | "room";

const NO_PROGRESS = new Map();

/** Link guests (no account) have negative ids. */
function isLinkGuest(userId: UserId): boolean {
  return userId < 0;
}

function formatShortTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function RoomWatchPage() {
  const { roomId = "" } = useParams();
  const [searchParams] = useSearchParams();
  const inviteCode = searchParams.get("invite");
  const navigate = useNavigate();
  const { user, can } = useCurrentUser();
  const guest = useRoomGuest();
  const isGuest = guest !== null;
  /** The room's bar, shared with link guests: it takes the room's name and controls. */
  const headerSlot = useRoomHeaderSlot();
  const myId = user?.id ?? guest?.userId ?? null;
  const vi = useLanguage().language === "vi";
  const { status: libraryStatus, error: libraryError, reload: reloadLibrary, library } = useLibrary({ playback: true, enabled: !isGuest });

  const watch = useWatchRoom({
    roomId,
    // A guest's knock already carried the code.
    inviteCode: isGuest ? null : inviteCode,
    currentUserId: myId,
  });

  const frameRef = useRef<HTMLDivElement>(null);
  const chatLogRef = useRef<HTMLDivElement>(null);
  /** Whether the reader is at the newest messages; reading back, new ones don't yank them down. */
  const chatAtBottomRef = useRef(true);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  /** Toggled at least once: on a phone the panel springs up only when asked, not on load. */
  const [sidebarToggled, setSidebarToggled] = useState(false);
  const toggleSidebar = useCallback(() => {
    setSidebarOpen((open) => !open);
    setSidebarToggled(true);
  }, []);
  /** The newest message the panel was open for; the chat button counts the ones after it. */
  const [seenMessageId, setSeenMessageId] = useState(0);
  const [tab, setTab] = useState<SidebarTab>("chat");
  const [expanded, setExpanded] = useExpandedPlayer();
  // Inside Zalo nothing plays until the viewer picks Safari or Zalo: Zalo forces full screen.
  const [askSafari, setAskSafari] = useState(() => fullScreenOnlyBrowser && !stayedInApp());
  // Room settings are the host's; a guest from the link only chats.
  const tabs: SidebarTab[] = isGuest ? ["chat"] : watch.isHost ? ["chat", "people", "room"] : ["chat", "people"];
  const canClose = !isGuest && (watch.isHost || can("manage_rooms"));
  const shownTab: SidebarTab = tabs.includes(tab) ? tab : "chat";
  const retriedMediaRef = useRef<Set<string>>(new Set());
  const [retriedMediaId, setRetriedMediaId] = useState<string | null>(null);

  const [chatInput, setChatInput] = useState("");
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);

  const friends = useFriends(watch.isHost && tab === "room" && !isGuest).overview?.friends ?? [];
  const [friendCode, setFriendCode] = useState("");
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const newName = nameDraft?.trim();
  const [roomActionMsg, setRoomActionMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const canRename = watch.isHost && !busyAction && Boolean(newName && newName !== watch.room?.name);
  const [pendingAction, setPendingAction] = useState<RoomAction | null>(null);

  const libraryItems = useMemo(
    () => (library?.items ?? []).filter((item) => !item.explore),
    [library?.items],
  );

  const activeMediaId = watch.playback?.media_id ?? watch.room?.media_id ?? "";

  const libraryItem = useMemo(
    () => libraryItems.find((item) => item.id === activeMediaId) ?? null,
    [libraryItems, activeMediaId],
  );
  const guestMedia = useRoomMediaItem(roomId, activeMediaId, isGuest && watch.status === "admitted");
  const currentItem = isGuest ? guestMedia.item : libraryItem;
  const guestMaxQuality = isGuest && guestMedia.status === "success" ? guestMedia.maxQuality : undefined;

  useEffect(() => {
    if ((watch.status === "admitted" || watch.status === "waiting") && inviteCode && roomId) {
      navigate(paths.room(roomId), { replace: true });
    }
  }, [watch.status, inviteCode, roomId, navigate]);

  useEffect(() => {
    if (
      !isGuest &&
      libraryStatus === "success" &&
      activeMediaId &&
      !currentItem &&
      !retriedMediaRef.current.has(activeMediaId)
    ) {
      retriedMediaRef.current.add(activeMediaId);
      setRetriedMediaId(activeMediaId);
      reloadLibrary();
    }
  }, [isGuest, libraryStatus, activeMediaId, currentItem, reloadLibrary]);

  useEffect(() => {
    setNameDraft(null);
    setRoomActionMsg(null);
  }, [roomId, watch.isHost, shownTab]);

  // A confirmation must never apply to a different title or room.
  useEffect(() => {
    setPendingAction(null);
  }, [activeMediaId, roomId, watch.isHost, watch.status, canClose]);

  useEffect(() => {
    if (shownTab !== "chat") return;
    const log = chatLogRef.current;
    if (!log) return;
    const newest = watch.messages[watch.messages.length - 1];
    // Scroll the log itself, never the page: on a phone that would pull the player away.
    if (chatAtBottomRef.current || newest?.user_id === myId) {
      log.scrollTop = log.scrollHeight;
      chatAtBottomRef.current = true;
    }
  }, [watch.messages, shownTab, myId]);

  const newestMessageId = watch.messages.at(-1)?.id ?? 0;
  useEffect(() => {
    if (sidebarOpen) setSeenMessageId(newestMessageId);
  }, [sidebarOpen, newestMessageId]);

  // A line the server never got goes back into the box instead of vanishing.
  const restoredChat = useRef<number | null>(null);
  const unsentChat = watch.unsentChat;
  const pushNotice = watch.pushNotice;
  useEffect(() => {
    if (!unsentChat || restoredChat.current === unsentChat.nonce) return;
    restoredChat.current = unsentChat.nonce;
    setChatInput((current) => (current.trim() ? `${unsentChat.text} ${current}` : unsentChat.text));
    pushNotice(vi ? "Chưa gửi được tin nhắn. Nội dung đã được đưa lại vào ô nhập." : "Your message didn't send. It's back in the box.");
  }, [unsentChat, pushNotice, vi]);

  const initialStartSecs = useMemo(() => {
    if (!watch.playback) return watch.room?.position_secs ?? 0;
    const serverNow = watch.clockEstimator.estimatedServerNow(Date.now());
    return projectTargetPosition(watch.playback, serverNow);
    // Compute initial mount start position per media item.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMediaId, watch.snapshot?.room.id]);

  const roomSync = useMemo<RoomSyncBridge>(
    () => ({
      roomId,
      canControl: watch.canControl,
      // Only the leading tab of the host is the room's clock.
      isHost: watch.isSyncLeader,
      playback: watch.playback,
      lastSyncReason: watch.lastSyncReason,
      lastSyncActorId: watch.lastSyncActorId,
      lastSyncFromMe: watch.lastSyncFromMe,
      syncController: watch.syncController,
      clockEstimator: watch.clockEstimator,
      connectionId: watch.myConnectionId,
      shared: watch.members.length > 1,
      onReady: watch.sendReady,
      onLocalPlay: watch.sendPlay,
      onLocalPause: watch.sendPause,
      onRequestPause: watch.requestPause,
      onLocalSeek: watch.sendSeek,
      onHostHeartbeat: watch.sendHeartbeat,
      onEnded: watch.sendEnded,
      onRequestMediaChange: (mediaId) => watch.sendChangeMedia(mediaId, 0),
      onSyncStatusChange: watch.setSyncStatus,
      guest: isGuest,
      guestMaxQuality,
    }),
    [
      roomId,
      isGuest,
      guestMaxQuality,
      watch.canControl,
      watch.isSyncLeader,
      watch.playback,
      watch.lastSyncReason,
      watch.lastSyncActorId,
      watch.lastSyncFromMe,
      watch.syncController,
      watch.clockEstimator,
      watch.myConnectionId,
      watch.members.length,
      watch.sendReady,
      watch.sendPlay,
      watch.sendPause,
      watch.requestPause,
      watch.sendSeek,
      watch.sendHeartbeat,
      watch.sendEnded,
      watch.sendChangeMedia,
      watch.setSyncStatus,
    ],
  );

  // Only the host is given the room's invite code.
  const inviteLink = watch.room?.invite_code
    ? `${window.location.origin}${paths.room(watch.room.id, watch.room.invite_code)}`
    : null;

  const handleCopyInvite = useCallback(async () => {
    const link = inviteLink;
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 1_800);
    } catch {
      watch.pushNotice(vi ? "Không thể sao chép liên kết mời." : "Could not copy invite link");
    }
  }, [inviteLink, watch, vi]);

  const handleSendChat = (e: FormEvent) => {
    e.preventDefault();
    if (watch.sendChat(chatInput)) {
      setChatInput("");
    }
  };

  const handleAcceptRequest = async (userId: UserId) => {
    setBusyAction(true);
    try {
      await api.acceptRoomRequest(roomId, userId);
    } catch (cause) {
      watch.pushNotice(roomError(cause, vi));
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeclineRequest = async (userId: UserId) => {
    setBusyAction(true);
    try {
      await api.declineRoomRequest(roomId, userId);
    } catch (cause) {
      watch.pushNotice(roomError(cause, vi));
    } finally {
      setBusyAction(false);
    }
  };

  const handleKickMember = async (userId: UserId) => {
    setBusyAction(true);
    try {
      await api.kickRoomMember(roomId, userId);
    } catch (cause) {
      watch.pushNotice(roomError(cause, vi));
    } finally {
      setBusyAction(false);
    }
  };

  const handleTransferHost = async (userId: UserId) => {
    setBusyAction(true);
    try {
      const updated = await api.transferRoomHost(roomId, userId);
      watch.setRoom(updated);
      watch.pushNotice(vi ? `Đã chuyển quyền chủ phòng cho ${updated.host_name}` : `Transferred host to ${updated.host_name}`);
    } catch (cause) {
      watch.pushNotice(roomError(cause, vi));
    } finally {
      setBusyAction(false);
    }
  };

  const handlePatchSettings = async (patch: UpdateRoomRequest) => {
    setBusyAction(true);
    setRoomActionMsg(null);
    try {
      const updated = await api.updateRoom(roomId, patch);
      watch.setRoom(updated);
      if (patch.name !== undefined) setNameDraft(null);
      setRoomActionMsg({
        ok: true,
        text: patch.name !== undefined
          ? vi ? "Đã đổi tên phòng." : "Room renamed."
          : vi ? "Đã cập nhật cài đặt phòng." : "Room settings updated.",
      });
    } catch (cause) {
      setRoomActionMsg({ ok: false, text: roomError(cause, vi) });
    } finally {
      setBusyAction(false);
    }
  };

  const handleInvite = async (target: UserId | string) => {
    setBusyAction(true);
    setRoomActionMsg(null);
    try {
      await api.inviteToRoom(roomId, typeof target === "string" ? { codes: [target] } : { userIds: [target] });
      if (typeof target === "string") setFriendCode("");
      setRoomActionMsg({ ok: true, text: vi ? "Đã gửi lời mời." : "Invitation sent." });
    } catch (cause) {
      setRoomActionMsg({ ok: false, text: friendError(cause, vi) });
    } finally {
      setBusyAction(false);
    }
  };

  const chooseMedia = (id: MediaId) => {
    if (id === activeMediaId) return;
    if (!activeMediaId) {
      watch.sendChangeMedia(id, 0);
      return;
    }
    if (!id) {
      setPendingAction({
        title: vi ? "Chuyển phòng sang chế độ chờ?" : "Put the room on standby?",
        message: vi
          ? "Phim sẽ dừng cho cả phòng. Mọi người vẫn có thể trò chuyện trong lúc chờ phim mới."
          : "Playback will stop for everyone. The room stays open for chat and choosing another title.",
        label: vi ? "Chuyển sang chế độ chờ" : "Put on standby",
        onConfirm: () => watch.sendChangeMedia("", 0),
      });
      return;
    }
    const item = libraryItems.find(item => item.id === id);
    if (!item) return;
    const title = [headline(item), item.episodeCode].filter(Boolean).join(" · ");
    setPendingAction({
      title: vi ? "Đổi phim cho cả phòng?" : "Switch titles for everyone?",
      message: vi
        ? `Phim hiện tại sẽ dừng. Cả phòng sẽ chuyển sang “${title}” từ đầu.`
        : `The current video will stop. Everyone will switch to “${title}” from the beginning.`,
      label: vi ? "Đổi phim" : "Switch title",
      onConfirm: () => watch.sendChangeMedia(id, 0),
    });
  };

  const exitRoom = async (action: "close" | "leave") => {
    if (action === "close" ? !canClose : watch.isHost) return;
    if (guest) {
      guest.leave();
      return;
    }
    setBusyAction(true);
    try {
      if (action === "close") await api.closeRoom(roomId);
      else await api.leaveRoom(roomId);
      navigate(paths.rooms, { replace: true });
    } catch (cause) {
      watch.pushNotice(roomError(cause, vi));
      setBusyAction(false);
    }
  };

  if (watch.status === "connecting") {
    return <FullPageLoader label={vi ? "Đang kết nối với phòng xem" : "Connecting to watch room"} />;
  }

  if (watch.status === "waiting") {
    const backdrop = currentItem?.title?.backdrop_url ?? currentItem?.still ?? null;
    return (
      <section className={styles.waitingWrap} aria-live="polite" data-testid="room-waiting-lobby">
        {backdrop && <img className={styles.waitingBackdrop} src={backdrop} alt="" aria-hidden />}
        <div className={styles.waitingCard}>
          <div className={styles.waitingOrb} aria-hidden>
            <Clock />
          </div>
          <h1 className={styles.waitingTitle}>{watch.waitingRoomName ?? watch.room?.name ?? (vi ? "Phòng xem chung" : "Watch Room")}</h1>
          <p className={styles.waitingText}>
            {watch.hostOnlineWhileWaiting === false
              ? (vi ? "Chủ phòng đang vắng mặt. Bạn sẽ tự động vào phòng khi được duyệt." : "The host isn't in the room right now. You'll get in as soon as they let you in.")
              : (vi ? "Đang chờ chủ phòng duyệt. Bạn sẽ tự động vào phòng khi được chấp nhận." : "Waiting for host to accept your request… You will enter the theater automatically once admitted.")}
          </p>
          {!isGuest && (
            <ButtonLink to={paths.rooms} variant="secondary" icon={ArrowLeft}>
            Back to Rooms
          </ButtonLink>
          )}
        </div>
      </section>
    );
  }

  if (
    watch.status === "declined" ||
    watch.status === "kicked" ||
    watch.status === "closed" ||
    watch.status === "needs_invite" ||
    watch.status === "error"
  ) {
    const copy: Record<
      "declined" | "kicked" | "closed" | "needs_invite" | "error",
      { title: string; body: string; kind: "empty" | "error" }
    > = {
      declined: {
        title: vi ? "Yêu cầu vào phòng bị từ chối." : "Your request to join was declined.",
        body: (vi ? "Chủ phòng không duyệt yêu cầu của bạn." : "The room host did not approve your join request."),
        kind: "empty",
      },
      kicked: {
        title: vi ? "Bạn đã bị mời ra khỏi phòng." : "You were removed from this room.",
        body: (vi ? "Chủ phòng đã mời bạn ra khỏi buổi xem." : "The room host removed you from the watch session."),
        kind: "empty",
      },
      closed: {
        title: vi ? "Phòng xem đã đóng." : "This watch room has closed.",
        body: vi ? "Chủ phòng đã kết thúc buổi xem hoặc phòng không còn tồn tại." : watch.errorMessage ?? "The host ended the session or the room no longer exists.",
        kind: "empty",
      },
      needs_invite: {
        title: vi ? "Cần lời mời" : "Invite required",
        body: vi ? "Phòng này chỉ dành cho người được mời. Hãy xin chủ phòng liên kết mời." : watch.errorMessage ?? "This room is invite-only. Ask the host for an invite link or friend invite.",
        kind: "empty",
      },
      error: {
        title: vi ? "Không vào được phòng." : "Could not join watch room.",
        body: vi ? "Hãy kiểm tra kết nối và thử lại." : watch.errorMessage ?? "Please check your connection and try again.",
        kind: "error",
      },
    };
    const info = copy[watch.status];
    return (
      <div className={styles.noticeWrap}>
        <Notice
          kind={info.kind}
          title={info.title}
          action={
            isGuest ? undefined : (
              <ButtonLink to={paths.rooms} variant="secondary" icon={ArrowLeft}>
              Back to Rooms
            </ButtonLink>
            )
          }
        >
          {info.body}
        </Notice>
      </div>
    );
  }

  const room = watch.room;
  const leaveLabel = vi ? "Rời phòng" : "Leave room";
  const closeRoomControl = canClose && (
    <section className={styles.sideSection}>
      <Button
        size="sm"
        variant="danger"
        icon={Trash2}
        disabled={busyAction}
        onClick={() => setPendingAction({
          title: vi ? "Đóng phòng?" : "Close room?",
          message: vi
            ? "Buổi xem sẽ kết thúc và tất cả mọi người sẽ rời phòng."
            : "This will end the watch party and disconnect everyone.",
          label: vi ? "Đóng phòng" : "Close room",
          onConfirm: () => void exitRoom("close"),
        })}
      >
        {vi ? "Đóng phòng" : "Close Room"}
      </Button>
    </section>
  );
  const hostLabel = room ? `${vi ? "Chủ phòng" : "Host"} · ${room.host_name}` : undefined;
  const visibilityLabel = room?.visibility === "public"
    ? (vi ? "Công khai" : "Public")
    : (vi ? "Chỉ người được mời" : "Invite only");
  const key = currentItem && !isGuest ? showKey(currentItem) : null;
  const show = key && library ? (library.shows.find((s) => s.key === key) ?? null) : null;
  const prev = currentItem && library && !isGuest ? episodeBefore(library.items, currentItem) : null;
  const next = currentItem && library && !isGuest ? episodeAfter(library.items, currentItem) : null;
  const saved = currentItem && library && !isGuest ? library.progressById.get(currentItem.id) : undefined;

  // The host's round trip to the room, once a ping has come back; the dot's colour tells
  // the rest (catching up, seeking, reconnecting). Members just watch.
  const pingMs = watch.isHost ? watch.rttMs : null;

  const awayCount =
    (sidebarOpen ? 0 : watch.messages.filter((m) => m.id > seenMessageId && m.user_id !== myId).length) +
    (watch.isHost ? watch.pendingRequests.length : 0);

  // What the room is watching, under its name, by its English title; nothing while it loads.
  const nowShowing = !activeMediaId
    ? (vi ? "Đang chọn phim" : "Choosing a title")
    : currentItem
      ? [currentItem.title?.source_name || headline(currentItem), currentItem.episodeCode].filter(Boolean).join(" · ")
      : null;
  const roomHeading = (
    <div className={styles.roomHeading}>
      {room && (
        <span className={styles.hostFrame} role="img" aria-label={hostLabel} title={hostLabel}>
          <span className={styles.hostAvatar}>
            <UserAvatar userId={room.host_user_id} name={room.host_name} />
          </span>
        </span>
      )}
      <div className={styles.roomTitles}>
        <h1 className={styles.roomTitle} title={room?.name}>{room?.name ?? (vi ? "Phòng xem chung" : "Watch Room")}</h1>
        {nowShowing && <p className={styles.nowShowing} title={nowShowing}>{nowShowing}</p>}
      </div>
    </div>
  );
  // The host can't leave the room the way a viewer does: they step out and it keeps going, or they close it.
  const leaveAction: RoomAction | null = !room
    ? null
    : watch.isHost
      ? {
          title: vi ? "Rời phòng?" : "Leave room?",
          message: vi
            ? "Nếu bạn không quay lại trong 2 phút, người ở trong phòng lâu nhất sẽ trở thành chủ phòng."
            : "If you're not back within 2 minutes, the longest-standing member becomes host.",
          alternative: { label: leaveLabel, onConfirm: () => navigate(paths.rooms) },
          label: vi ? "Đóng phòng" : "Close room",
          onConfirm: () => void exitRoom("close"),
        }
      : {
          title: vi ? "Rời phòng?" : "Leave room?",
          message: !isGuest && room.visibility !== "public"
            ? (vi ? "Cần lời mời để vào lại." : "You'll need an invite to rejoin.")
            : undefined,
          label: leaveLabel,
          onConfirm: () => void exitRoom("leave"),
        };
  const leaveControl = leaveAction && (
    <button
      type="button"
      className={cx(styles.roundAction, styles.roundActionDanger)}
      aria-label={leaveLabel}
      title={leaveLabel}
      disabled={busyAction}
      onClick={() => setPendingAction(leaveAction)}
    >
      <LogOut aria-hidden />
    </button>
  );
  const syncChip = pingMs !== null && (
    <span
      className={styles.syncChip}
      data-sync-status={watch.reconnecting ? "reconnecting" : watch.syncStatus}
      aria-live="polite"
    >
      <span
        className={cx(
          styles.syncDot,
          (watch.reconnecting || watch.syncStatus === "catching_up") && styles.syncDotWarn,
          watch.syncStatus === "seeking" && styles.syncDotSeek,
        )}
        aria-hidden
      />
      <span>{pingMs}ms</span>
    </span>
  );
  const inviteLabel = vi ? "Mời vào phòng" : "Invite to room";
  const inviteControl = inviteLink && (
    <button
      type="button"
      className={styles.roundAction}
      aria-label={inviteLabel}
      aria-haspopup="dialog"
      title={inviteLabel}
      onClick={() => setInviteOpen(true)}
    >
      <Link2 aria-hidden />
    </button>
  );
  const sidebarLabel = vi ? "Ẩn hoặc hiện bảng bên" : "Toggle room sidebar";
  const sidebarTitle = sidebarOpen ? (vi ? "Ẩn bảng" : "Hide panel") : vi ? "Hiện bảng" : "Show panel";
  const unreadBadge = awayCount > 0 && (
    <span className={styles.pendingDot}>{awayCount > 99 ? "99+" : awayCount}</span>
  );

  const memberIds = new Set(watch.members.map((m) => m.user_id));
  const invitableFriends = friends.filter((f) => !memberIds.has(f.user_id));

  return (
    <div className={styles.page}>

      {headerSlot && createPortal(
        <>
          {roomHeading}
          <div className={styles.roomActions}>
            {syncChip}
            {inviteControl}
            {leaveControl}
          </div>
        </>,
        headerSlot,
      )}

      {!watch.hostPresent && (
        <div className={styles.hostAway} role="status" data-testid="room-host-away">
          <Crown aria-hidden />
          <span>
            {vi
              ? "Chủ phòng mất kết nối. Phim vẫn tiếp tục phát. Sau 2 phút, nếu chủ phòng chưa quay lại, người ở trong phòng lâu nhất sẽ trở thành chủ phòng."
              : "The host disconnected. Playback continues. If they don’t return within 2 minutes, the longest-standing member becomes host."}
          </span>
        </div>
      )}

      <div className={cx(styles.workspace, !sidebarOpen && styles.workspaceFull)}>
        <div className={styles.stageColumn}>
          <div ref={frameRef} className={cx(styles.playerFrame, expanded && styles.playerFrameExpanded)}>
            {currentItem && (library || isGuest) && askSafari ? (
              <OpenInSafari compact onStay={() => setAskSafari(false)} />
            ) : currentItem && (library || isGuest) ? (
              <Player
                key={currentItem.id}
                item={currentItem}
                show={show}
                progressById={isGuest ? NO_PROGRESS : (library?.progressById ?? NO_PROGRESS)}
                startSecs={initialStartSecs}
                savedAudioTrack={saved?.audio_track ?? null}
                savedSubtitleTrack={saved?.subtitle_track ?? null}
                prev={prev}
                next={next}
                backTo={isGuest ? null : paths.rooms}
                frameRef={frameRef}
                theater={false}
                onToggleTheater={toggleSidebar}
                expanded={expanded}
                onExpandedChange={setExpanded}
                roomSync={roomSync}
              />
            ) : !activeMediaId ? (
              <div className={styles.standbyStage} data-testid="room-standby-stage">
                <RoomStandbyArt className={styles.standbyBg} />
                <div className={styles.standbyControls}>
                  {!watch.canControl ? (
                    <p className={styles.waitingForHost} role="status">
                      {vi ? "Chờ chủ phòng chọn phim" : "Waiting for the host to pick a title"}
                      <span className={styles.waitingDots} aria-hidden="true">
                        <span /><span /><span />
                      </span>
                    </p>
                  ) : libraryItems.length > 0 ? (
                    <RoomMediaPicker
                      items={libraryItems}
                      progressById={library?.progressById}
                      allowClear={false}
                      standbyCta="stage"
                      onChange={chooseMedia}
                    />
                  ) : libraryError ? (
                    <Button variant="secondary" onClick={reloadLibrary}>{vi ? "Tải lại thư viện" : "Reload library"}</Button>
                  ) : (
                    <p className={styles.standbyText} role="status">
                      {libraryStatus === "success"
                        ? (vi ? "Thư viện chưa có phim." : "No titles in the library yet.")
                        : (vi ? "Đang tải thư viện…" : "Loading library…")}
                    </p>
                  )}
                </div>
              </div>
            ) : isGuest ? (
              <div className={styles.missingMedia}>
                {guestMedia.status === "error" ? (
                  <Notice
                    kind="error"
                    title={vi ? "Không tải được phim" : "Could not load the title"}
                    action={
                      <Button size="sm" variant="secondary" onClick={guestMedia.reload}>
                        {vi ? "Thử lại" : "Retry"}
                      </Button>
                    }
                  >
                    {guestMedia.error.message}
                  </Notice>
                ) : guestMedia.status === "success" ? (
                  <Notice
                    kind="empty"
                    title={vi ? "Phim này không còn trên máy chủ" : "This title is no longer on the server"}
                  >
                    {vi ? "Chờ chủ phòng chọn phim khác." : "Wait for the host to pick another title."}
                  </Notice>
                ) : (
                  <Notice title={vi ? "Đang tải phim…" : "Loading the title…"}>
                    {vi ? "Đang chuẩn bị trình phát cho phòng này." : "Getting the player ready for this room."}
                  </Notice>
                )}
              </div>
            ) : libraryError ? (
              <div className={styles.missingMedia}>
                <Notice
                  kind="error"
                  title={vi ? "Không tải được thư viện" : "Could not load library"}
                  action={
                    <Button size="sm" variant="secondary" onClick={reloadLibrary}>
                      Retry
                    </Button>
                  }
                >
                  {libraryError.message}
                </Notice>
              </div>
            ) : libraryStatus === "success" && activeMediaId && retriedMediaId === activeMediaId ? (
              <div className={styles.missingMedia}>
                <Notice
                  kind="empty"
                  title={vi ? "Phim này không còn trong thư viện" : "This title is no longer in the library"}
                  action={
                    <Button size="sm" variant="secondary" onClick={reloadLibrary}>
                      Refresh library
                    </Button>
                  }
                >
                  {vi ? "Không tìm thấy tệp phim của phòng này trong thư viện." : "The media file for this watch room could not be found in your library."}
                </Notice>
              </div>
            ) : (
              <div className={styles.missingMedia}>
                <Notice title={vi ? "Đang tải phim từ thư viện…" : "Loading media from library…"}>
                  {vi ? "Đang tải thông tin phim của phòng." : "Waiting for title metadata for this watch room."}
                </Notice>
              </div>
            )}

            <div className={styles.reactionLayer} aria-hidden="true">
              {watch.reactions.map((rx) => (
                <div
                  key={rx.id}
                  className={styles.floatingReaction}
                  style={{ left: `${rx.leftPct}%` }}
                >
                  <span className={styles.reactionEmoji}>{rx.emoji}</span>
                  <span className={styles.reactionSender}>{rx.username}</span>
                </div>
              ))}
            </div>

            {watch.lastNotice && (
              <div className={styles.liveNotice} role="status" aria-live="polite">
                {watch.lastNotice}
              </div>
            )}
          </div>

          {/* The panel opens and shuts from its edge, where it meets the picture. */}
          <button
            type="button"
            className={cx(styles.panelHandle, !sidebarOpen && styles.panelHandleClosed)}
            aria-label={sidebarLabel}
            aria-controls="room-sidebar"
            aria-expanded={sidebarOpen}
            title={sidebarTitle}
            onClick={toggleSidebar}
          >
            <ChevronRight aria-hidden />
            {unreadBadge}
          </button>
        </div>

        {/* Stays mounted when hidden, so it can spring out as it springs in. */}
        <aside
          id="room-sidebar"
          className={cx(styles.sidebar, !sidebarOpen && styles.sidebarClosed, sidebarToggled && styles.sidebarToggled)}
          aria-label={vi ? "Bảng bên của phòng" : "Room sidebar"}
          inert={!sidebarOpen}
          data-testid="room-sidebar"
        >
          {tabs.length > 1 && (
            <div className={styles.tabBar} role="tablist" aria-label={vi ? "Các mục trong phòng" : "Room sections"}>
            <button
              type="button"
              role="tab"
              aria-selected={shownTab === "chat"}
              aria-label={vi ? "Trò chuyện" : "Chat"}
              className={cx(styles.tabBtn, shownTab === "chat" && styles.tabBtnActive)}
              onClick={() => setTab("chat")}
            >
              <MessageSquare aria-hidden />
              <span>{vi ? "Trò chuyện" : "Chat"}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={shownTab === "people"}
              aria-label={vi ? "Thành viên" : "People"}
              className={cx(styles.tabBtn, shownTab === "people" && styles.tabBtnActive)}
              onClick={() => setTab("people")}
            >
              <Users aria-hidden />
              <span>{vi ? "Thành viên" : "People"}</span>
              <span className={styles.tabCount}>{watch.members.length}</span>
              {watch.isHost && watch.pendingRequests.length > 0 && (
                <span className={styles.pendingDot} data-testid="pending-requests-badge">
                  {watch.pendingRequests.length}
                </span>
              )}
            </button>
              {tabs.includes("room") && (
                <button
              type="button"
              role="tab"
              aria-selected={shownTab === "room"}
              className={cx(styles.tabBtn, shownTab === "room" && styles.tabBtnActive)}
              onClick={() => setTab("room")}
            >
              <Settings aria-hidden />
              <span>{vi ? "Phòng" : "Room"}</span>
            </button>
              )}
            </div>
          )}

          {shownTab === "chat" && (
            <div className={styles.panelBody} role="tabpanel" aria-label={vi ? "Trò chuyện" : "Chat"}>
              <div
                ref={chatLogRef}
                className={styles.chatLog}
                role="log"
                aria-live="polite"
                aria-label={vi ? "Tin nhắn trong phòng" : "Chat messages"}
                onScroll={(e) => {
                  chatAtBottomRef.current = isNearBottom(e.currentTarget);
                }}
              >
                {watch.messages.length === 0 ? (
                  <p className={styles.chatEmpty}>
                    {vi ? "Chưa có tin nhắn. Hãy gửi lời chào hoặc thả cảm xúc nhé!" : "No messages yet. Say hi or send a reaction below!"}
                  </p>
                ) : (
                  watch.messages.map((msg) => {
                    const own = msg.user_id === myId;
                    return (
                      <div
                        key={msg.id}
                        className={cx(
                          styles.chatMsg,
                          own && styles.chatMsgOwn,
                          watch.messageJustArrived(msg.id) && styles.chatMsgPop,
                        )}
                      >
                        <div className={styles.chatMeta}>
                          <span className={styles.chatAuthor}>{msg.username}</span>
                          {isLinkGuest(msg.user_id) && (
                            <span className={styles.guestTag}>{vi ? "khách" : "guest"}</span>
                          )}
                          <span className={styles.chatTime}>{formatShortTime(msg.sent_at_ms)}</span>
                        </div>
                        <p className={styles.chatText}>{msg.text}</p>
                      </div>
                    );
                  })
                )}
              </div>

              <div className={styles.reactionBar} role="group" aria-label={vi ? "Cảm xúc nhanh" : "Quick reactions"}>
                {ROOM_REACTION_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    className={styles.reactionBtn}
                    aria-label={vi ? `Thả cảm xúc ${emoji}` : `React ${emoji}`}
                    onClick={() => watch.sendReaction(emoji)}
                  >
                    {emoji}
                  </button>
                ))}
              </div>

              <form className={styles.chatForm} onSubmit={handleSendChat}>
                <input
                  type="text"
                  className={styles.chatInput}
                  value={chatInput}
                  maxLength={500}
                  placeholder={vi ? "Nhập tin nhắn…" : "Send a message…"}
                  aria-label={vi ? "Tin nhắn" : "Chat message"}
                  onChange={(e) => setChatInput(e.target.value)}
                />
                <Button
                  type="submit"
                  size="sm"
                  variant="primary"
                  className={styles.sendBtn}
                  icon={Send}
                  aria-label={vi ? "Gửi tin nhắn" : "Send message"}
                  disabled={!chatInput.trim()}
                >
                  Send
                </Button>
              </form>
            </div>
          )}

          {shownTab === "people" && (
            <div className={styles.scrollPanel} role="tabpanel" aria-label={vi ? "Thành viên" : "People"}>
              {watch.isHost && watch.pendingRequests.length > 0 && (
                <section className={styles.sideSection} aria-label={vi ? "Yêu cầu vào phòng" : "Join requests"}>
                  <div className={styles.sideLabel}>
                    <span>{vi ? "Yêu cầu vào phòng" : "Join Requests"}</span>
                    <Badge tone="warning">{watch.pendingRequests.length}</Badge>
                  </div>
                  <ul className={styles.memberList}>
                    {watch.pendingRequests.map((req) => (
                      <li key={req.user_id} className={styles.memberRow}>
                        <div className={styles.memberIdentity}>
                          <span className={styles.memberName}>{req.username}</span>
                          {isLinkGuest(req.user_id) && (
                            <span className={styles.guestTag}>{vi ? "khách" : "guest"}</span>
                          )}
                        </div>
                        <div className={styles.memberActions}>
                          <Button
                            size="sm"
                            variant="primary"
                            icon={Check}
                            disabled={busyAction}
                            aria-label={vi ? `Duyệt ${req.username}` : `Accept ${req.username}`}
                            onClick={() => void handleAcceptRequest(req.user_id)}
                          >
                            Accept
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={X}
                            disabled={busyAction}
                            aria-label={vi ? `Từ chối ${req.username}` : `Decline ${req.username}`}
                            onClick={() => void handleDeclineRequest(req.user_id)}
                          >
                            Decline
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className={styles.sideSection} aria-label={vi ? "Thành viên trong phòng" : "Participants"}>
                <div className={styles.sideLabel}>
                  <span>{vi ? "Đang trong phòng" : "Connected"}</span>
                  <span>{watch.members.length}</span>
                </div>
                <ul className={styles.memberList}>
                  {watch.members.map((member) => (
                    <li key={member.user_id} className={styles.memberRow}>
                      <div className={styles.memberIdentity}>
                        <span className={styles.onlineDot} aria-hidden />
                        <span className={styles.memberName}>
                          {member.username}
                          {member.user_id === myId ? (vi ? " (bạn)" : " (you)") : ""}
                        </span>
                        {isLinkGuest(member.user_id) && (
                          <span className={styles.guestTag}>{vi ? "khách" : "guest"}</span>
                        )}
                        {member.is_host && (
                          <Badge tone="accent" icon={Crown}>
                            {vi ? "Chủ phòng" : "Host"}
                          </Badge>
                        )}
                      </div>
                      <div className={styles.memberActions}>
                        <span
                          className={styles.voiceSlot}
                          title={member.voice.joined ? (member.voice.muted ? (vi ? "Đã tắt micrô" : "Voice muted") : (vi ? "Đang bật micrô" : "Voice active")) : (vi ? "Không dùng micrô" : "Voice off")}
                          aria-label={vi ? "Trạng thái micrô" : "Voice status"}
                        >
                          <MicOff aria-hidden />
                        </span>
                        {watch.isHost && !member.is_host && (
                          <>
                            {!isLinkGuest(member.user_id) && (
                              <button
                              type="button"
                              className={styles.miniIconBtn}
                              title={vi ? `Chuyển quyền chủ phòng cho ${member.username}` : `Make ${member.username} host`}
                              aria-label={vi ? `Chuyển quyền chủ phòng cho ${member.username}` : `Make ${member.username} host`}
                              disabled={busyAction}
                              onClick={() => setPendingAction({
                                title: vi ? "Chuyển quyền chủ phòng?" : "Transfer host controls?",
                                message: vi
                                  ? `${member.username} sẽ trở thành chủ phòng. Bạn sẽ trở thành thành viên.`
                                  : `${member.username} will become the host and you will be a member.`,
                                label: vi ? "Chuyển quyền" : "Transfer",
                                onConfirm: () => void handleTransferHost(member.user_id),
                              })}
                            >
                              <Crown aria-hidden />
                            </button>
                            )}
                            <button
                              type="button"
                              className={cx(styles.miniIconBtn, styles.miniDangerBtn)}
                              title={vi ? `Mời ${member.username} ra khỏi phòng` : `Kick ${member.username}`}
                              aria-label={vi ? `Mời ${member.username} ra khỏi phòng` : `Kick ${member.username}`}
                              disabled={busyAction}
                              onClick={() => setPendingAction({
                                title: vi ? "Mời thành viên ra khỏi phòng?" : "Remove member?",
                                message: vi
                                  ? `${member.username} sẽ phải rời phòng ngay.`
                                  : `${member.username} will be removed from the room immediately.`,
                                label: vi ? "Mời ra khỏi phòng" : "Remove member",
                                onConfirm: () => void handleKickMember(member.user_id),
                              })}
                            >
                              <UserMinus aria-hidden />
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
              {!watch.isHost && closeRoomControl}
            </div>
          )}

          {shownTab === "room" && room && (
            <div className={styles.scrollPanel} role="tabpanel" aria-label={vi ? "Tùy chọn phòng" : "Room controls"}>
              {(Boolean(room.invite_code) || room.visibility === "public") && (
                <section className={styles.sideSection}>
                  <span className={styles.sideLabel}>{vi ? "Liên kết mời" : "Invite link"}</span>
                  <div className={styles.settingCard}>
                    <p className={styles.mutedText}>
                      {vi ? "Gửi liên kết cho bạn bè trên máy chủ để họ tham gia trực tiếp." : "Share this link with friends on the server to let them join directly."}
                    </p>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={copiedInvite ? Check : Copy}
                      onClick={() => void handleCopyInvite()}
                      aria-label={vi ? "Sao chép liên kết mời vào phòng" : "Copy room invite link"}
                    >
                      {copiedInvite ? (vi ? "Đã sao chép!" : "Invite link copied!") : (vi ? "Sao chép liên kết" : "Copy Invite Link")}
                    </Button>
                  </div>
                </section>
              )}

              {watch.isHost && can("friends") && (
                <section className={styles.sideSection}>
                  <span className={styles.sideLabel}>{vi ? "Mời bạn bè" : "Invite friends"}</span>
                  <div className={styles.settingCard}>
                    {invitableFriends.length > 0 ? (
                      <ul className={styles.memberList}>
                        {invitableFriends.map((friend) => (
                          <li key={friend.user_id} className={styles.memberRow}>
                            <span className={styles.memberName}>
                              {friend.username}
                            </span>
                            <Button
                              size="sm"
                              variant="secondary"
                              icon={UserPlus}
                              disabled={busyAction}
                              aria-label={vi ? `Mời ${friend.username} vào phòng` : `Invite ${friend.username} to room`}
                              onClick={() => void handleInvite(friend.user_id)}
                            >
                              {vi ? "Mời" : "Invite"}
                            </Button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className={styles.mutedText}>
                        {vi ? "Không còn bạn bè nào để mời." : "All your accepted friends are already here or none added yet."}
                      </p>
                    )}

                    <form className={styles.inlineRow} onSubmit={(e) => {
                      e.preventDefault();
                      if (friendCode.trim()) void handleInvite(friendCode.trim());
                    }}>
                      <input
                        type="text"
                        autoCapitalize="characters"
                        autoComplete="off"
                        spellCheck={false}
                        className={styles.chatInput}
                        value={friendCode}
                        onChange={(e) => setFriendCode(e.target.value)}
                        placeholder={vi ? "Mã bạn bè" : "Friend code"}
                        aria-label={vi ? "Mời bằng mã bạn bè" : "Invite by friend code"}
                        disabled={busyAction}
                      />
                      <Button type="submit" size="sm" variant="primary" disabled={busyAction || !friendCode.trim()}>
                        {vi ? "Mời" : "Invite"}
                      </Button>
                    </form>
                  </div>
                </section>
              )}

              <section className={styles.sideSection}>
                <span className={styles.sideLabel}>{vi ? "Cài đặt phòng" : "Room settings"}</span>
                <div className={styles.settingCard}>
                  <form
                    className={styles.nameForm}
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (canRename && newName) void handlePatchSettings({ name: newName });
                    }}
                  >
                    <label htmlFor="room-name">{vi ? "Tên phòng" : "Room name"}</label>
                    <div className={styles.inlineRow}>
                      <input
                        id="room-name"
                        className={styles.chatInput}
                        value={nameDraft ?? room.name}
                        maxLength={80}
                        autoComplete="off"
                        disabled={busyAction}
                        onChange={(event) => {
                          setNameDraft(event.target.value);
                          setRoomActionMsg(null);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Escape") setNameDraft(null);
                        }}
                      />
                      <Button
                        type="submit"
                        size="sm"
                        disabled={!canRename}
                        aria-label={vi ? "Lưu tên phòng" : "Save room name"}
                      >
                        {vi ? "Lưu" : "Save"}
                      </Button>
                    </div>
                  </form>
                  <div className={styles.settingRow}>
                    <span>{vi ? "Quyền truy cập" : "Visibility"}</span>
                    {watch.isHost ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={room.visibility === "public" ? Globe : Lock}
                        disabled={busyAction}
                        aria-label={vi ? "Đổi quyền truy cập phòng" : "Toggle room visibility"}
                        onClick={() =>
                          void handlePatchSettings({
                            visibility: room.visibility === "public" ? "invite" : "public",
                          })
                        }
                      >
                        {visibilityLabel}
                      </Button>
                    ) : (
                      <Badge tone={room.visibility === "public" ? "glow" : "accent"}>
                        {visibilityLabel}
                      </Badge>
                    )}
                  </div>

                  <label className={styles.settingRow}>
                    <span>{vi ? "Cho phép mọi người điều khiển" : "Anyone can control playback"}</span>
                    <input
                      type="checkbox"
                      checked={room.allow_guest_control}
                      disabled={!watch.isHost || busyAction}
                      onChange={(e) =>
                        void handlePatchSettings({ allow_guest_control: e.target.checked })
                      }
                    />
                  </label>
                </div>
              </section>

              {roomActionMsg && (
                <p className={roomActionMsg.ok ? styles.feedbackOk : styles.feedbackErr} role="status">
                  {roomActionMsg.text}
                </p>
              )}

              {watch.canControl && libraryItems.length > 0 && (
                <section className={styles.sideSection}>
                  <span className={styles.sideLabel}>
                    {activeMediaId
                      ? vi ? "Đổi phim hoặc tập phim" : "Switch movie or episode"
                      : vi ? "Chế độ chờ" : "Standby mode"}
                  </span>
                  <RoomMediaPicker
                    key={activeMediaId}
                    items={libraryItems}
                    selected={libraryItem ?? undefined}
                    progressById={library?.progressById}
                    inRoom
                    standbyCta={!activeMediaId ? "compact" : undefined}
                    onChange={chooseMedia}
                  />
                </section>
              )}

              {closeRoomControl}
            </div>
          )}
        </aside>
      </div>
      {pendingAction && (
        <RoomActionDialog action={pendingAction} dismiss={() => setPendingAction(null)} />
      )}
      {inviteOpen && inviteLink && (
        <InviteDialog
          link={inviteLink}
          copied={copiedInvite}
          onCopy={() => void handleCopyInvite()}
          onClose={() => setInviteOpen(false)}
        />
      )}
    </div>
  );
}
