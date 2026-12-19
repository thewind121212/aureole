import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Crown,
  Film,
  Globe,
  Headphones,
  Link2,
  Lock,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  Pencil,
  RefreshCw,
  Send,
  Settings,
  Share2,
  ShieldX,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  UserX,
  WifiOff,
  X,
} from "lucide-react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import {
  api,
  ROOM_REACTION_EMOJIS,
  type MediaId,
  type PendingJoinRequest,
  type RoomParticipant,
  type RoomVisibility,
  type UpdateRoomRequest,
  type UserId,
} from "@/api";
import { useCurrentUser } from "@/app/CurrentUser";
import { useLanguage } from "@/app/Language";
import { paths } from "@/app/paths";
import { FullPageLoader } from "@/components/feedback/FullPageLoader";
import { Notice } from "@/components/feedback/Notice";
import { PosterArt } from "@/components/media/PosterArt";
import { fullScreenOnlyBrowser, stayedInApp } from "@/components/player/inAppBrowser";
import { useExpandedPlayer } from "@/components/player/landscape";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { useLibrary } from "@/hooks/useLibrary";
import { cx } from "@/lib/cx";
import { episodeAfter, episodeBefore, headline, posterOf, showKey, widePictureOf } from "@/lib/library";
import { Player, type RoomSyncBridge } from "@/pages/watch/Player";
import { InviteDialog } from "./InviteDialog";
import { OpenInSafari } from "./OpenInSafari";
import { useRoomGuest, useRoomHeaderSlot } from "./RoomGuest";
import { RoomActionDialog, type RoomAction } from "./RoomActionDialog";
import { RoomAmbientBackdrop, roomThemeFor } from "./RoomAmbientBackdrop";
import { RoomMediaPicker } from "./RoomMediaPicker";
import { RoomStatusCard, type RoomStatusTone } from "./RoomStatusCard";
import { RoomToaster } from "./RoomToaster";
import { RoomFloatingVoice, RoomVoiceDock, VoiceHostMuteButton } from "./RoomVoice";
import { useFriends } from "./useFriends";
import { isNearBottom, friendError, roomError } from "./roomHelpers";
import { projectTargetPosition } from "./syncEngine";
import { useRoomMediaItem } from "./useRoomMediaItem";
import { useRoomVoice } from "./useRoomVoice";
import { useWatchRoom } from "./useWatchRoom";
import styles from "./RoomWatchPage.module.scss";

type SidebarTab = "chat" | "people" | "room";

const NO_PROGRESS = new Map();

/** Link guests (no account) have negative ids. */
function isLinkGuest(userId: UserId): boolean {
  return userId < 0;
}

const SENDER_PALETTES = [
  { name: "#55e6ff", bg: "linear-gradient(135deg, #0ea5e9, #22d3ee)" },
  { name: "#34d399", bg: "linear-gradient(135deg, #059669, #34d399)" },
  { name: "#fbbf24", bg: "linear-gradient(135deg, #d97706, #fbbf24)" },
  { name: "#f472b6", bg: "linear-gradient(135deg, #db2777, #f472b6)" },
  { name: "#a78bfa", bg: "linear-gradient(135deg, #7c3aed, #a78bfa)" },
] as const;

function senderPalette(userId: UserId) {
  return SENDER_PALETTES[Math.abs(userId * 7) % SENDER_PALETTES.length]!;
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
  const roomTheme = useMemo(() => roomThemeFor(roomId), [roomId]);

  const acceptRequestRef = useRef<(userId: UserId) => Promise<void>>(async () => {});
  const declineRequestRef = useRef<(userId: UserId) => Promise<void>>(async () => {});

  const handleMemberJoinedToast = useCallback(
    (member: RoomParticipant) => {
      const guestMember = isLinkGuest(member.user_id);
      const initial = Array.from(member.username)[0]?.toUpperCase() ?? "?";
      toast(vi ? `${member.username} đã vào phòng` : `${member.username} joined`, {
        id: `join-${member.user_id}`,
        description: guestMember ? (vi ? "Khách" : "Guest") : undefined,
        icon: (
          <span className={cx("aureole-toast-avatar", guestMember ? "aureole-toast-avatar-guest" : "aureole-toast-avatar-member")}>
            {guestMember ? initial : <UserAvatar userId={member.user_id} name={member.username} />}
          </span>
        ),
      });
    },
    [vi],
  );

  const handleJoinRequestToast = useCallback(
    (req: PendingJoinRequest) => {
      const guestReq = isLinkGuest(req.user_id);
      const initial = Array.from(req.username)[0]?.toUpperCase() ?? "?";
      toast(vi ? `${req.username} xin vào phòng` : `${req.username} wants to join`, {
        id: `req-${req.user_id}`,
        description: guestReq ? (vi ? "Khách" : "Guest") : undefined,
        icon: (
          <span className={cx("aureole-toast-avatar", guestReq ? "aureole-toast-avatar-guest" : "aureole-toast-avatar-member")}>
            {guestReq ? initial : <UserAvatar userId={req.user_id} name={req.username} />}
          </span>
        ),
        action: {
          label: vi ? "Duyệt" : "Accept",
          onClick: () => void acceptRequestRef.current(req.user_id),
        },
        cancel: {
          label: vi ? "Từ chối" : "Decline",
          onClick: () => void declineRequestRef.current(req.user_id),
        },
      });
    },
    [vi],
  );

  const voiceReplacedRef = useRef<() => void>(() => {});
  const voiceHostMutedRef = useRef<(muted: boolean) => void>(() => {});

  const watch = useWatchRoom({
    roomId,
    // A guest's knock already carried the code.
    inviteCode: isGuest ? null : inviteCode,
    currentUserId: myId,
    onMemberJoined: handleMemberJoinedToast,
    onJoinRequest: handleJoinRequestToast,
    onVoiceReplaced: () => voiceReplacedRef.current(),
    onVoiceHostMuted: (muted) => voiceHostMutedRef.current(muted),
  });

  const frameRef = useRef<HTMLDivElement>(null);
  const chatLogRef = useRef<HTMLDivElement>(null);
  const hiddenPickerWrapRef = useRef<HTMLDivElement>(null);
  /** Whether the reader is at the newest messages; reading back, new ones don't yank them down. */
  const chatAtBottomRef = useRef(true);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  /** Toggled at least once: on a phone the panel springs up only when asked, not on load. */
  const [sidebarToggled, setSidebarToggled] = useState(false);
  const toggleSidebar = useCallback(() => {
    setSidebarOpen((open) => !open);
    setSidebarToggled(true);
  }, []);
  /** Phone portrait moves the room heading below the video (YouTube-style) and left-aligns the logo. */
  const [isPhonePortrait, setIsPhonePortrait] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 767.98px)").matches : false,
  );
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767.98px)");
    const sync = () => setIsPhonePortrait(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  const [tab, setTab] = useState<SidebarTab>("chat");
  const [tabDir, setTabDir] = useState<"left" | "right" | "none">("none");
  const [expanded, setExpanded] = useExpandedPlayer();
  const [nativeFullscreen, setNativeFullscreen] = useState(false);
  const inFullscreen = nativeFullscreen || expanded;
  useEffect(() => {
    const syncFs = () => {
      setNativeFullscreen(Boolean(frameRef.current && document.fullscreenElement === frameRef.current));
    };
    syncFs();
    document.addEventListener("fullscreenchange", syncFs);
    return () => document.removeEventListener("fullscreenchange", syncFs);
  }, []);

  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  const voice = useRoomVoice({
    roomId,
    members: watch.members,
    myId,
    isHost: watch.isHost,
    isGuest,
    allowGuestMic: watch.room?.allow_guest_mic ?? true,
    roomConnected: watch.status === "admitted",
    wsOpen: watch.wsOpen,
    selfVoiceResume: watch.selfVoiceResume,
    clearSelfVoiceResume: watch.clearSelfVoiceResume,
    sendVoiceJoin: watch.sendVoiceJoin,
    sendVoiceLeave: watch.sendVoiceLeave,
    sendVoiceState: watch.sendVoiceState,
    sendVoiceHostMute: watch.sendVoiceHostMute,
    videoEl,
    vi,
  });
  voiceReplacedRef.current = voice.handleServerVoiceReplaced;
  voiceHostMutedRef.current = voice.handleServerVoiceHostMuted;
  const setVoiceAllowGuestMic = voice.onSetAllowGuestMic;
  const serverAllowGuestMic = watch.room?.allow_guest_mic;
  useEffect(() => {
    if (serverAllowGuestMic !== undefined) {
      setVoiceAllowGuestMic(serverAllowGuestMic);
    }
  }, [serverAllowGuestMic, setVoiceAllowGuestMic]);
  // Inside Zalo nothing plays until the viewer picks Safari or Zalo: Zalo forces full screen.
  const [askSafari, setAskSafari] = useState(() => fullScreenOnlyBrowser && !stayedInApp());
  // Room settings are the host's; a guest from the link only chats.
  const tabs: SidebarTab[] = isGuest ? ["chat"] : watch.isHost ? ["chat", "people", "room"] : ["chat", "people"];
  const canClose = !isGuest && (watch.isHost || can("manage_rooms"));
  const shownTab: SidebarTab = tabs.includes(tab) ? tab : "chat";
  const tabIndex = Math.max(0, tabs.indexOf(shownTab));
  const handleSelectTab = (next: SidebarTab) => {
    const nextIdx = tabs.indexOf(next);
    if (nextIdx > tabIndex) setTabDir("right");
    else if (nextIdx < tabIndex) setTabDir("left");
    setTab(next);
  };
  const retriedMediaRef = useRef<Set<string>>(new Set());
  const [retriedMediaId, setRetriedMediaId] = useState<string | null>(null);

  const [chatInput, setChatInput] = useState("");
  const [sendKick, setSendKick] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);

  const friends = useFriends(watch.isHost && tab === "room" && !isGuest).overview?.friends ?? [];
  const [friendCode, setFriendCode] = useState("");
  const [editingRoom, setEditingRoom] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftVisibility, setDraftVisibility] = useState<RoomVisibility>("public");
  const [draftGuestControl, setDraftGuestControl] = useState(false);
  const [draftGuestMic, setDraftGuestMic] = useState(true);
  const [draftNewHostId, setDraftNewHostId] = useState("");
  const [roomActionMsg, setRoomActionMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState(false);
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
    setEditingRoom(false);
    setDraftNewHostId("");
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
      log.scrollTo({ top: log.scrollHeight, behavior: newest && watch.messageJustArrived(newest.id) ? "smooth" : "auto" });
      chatAtBottomRef.current = true;
    }
  }, [watch.messages, shownTab, myId]);

  const lastToastRef = useRef<string | null>(null);
  useEffect(() => {
    if (!watch.lastNotice) {
      lastToastRef.current = null;
      return;
    }
    if (lastToastRef.current === watch.lastNotice) return;
    lastToastRef.current = watch.lastNotice;
    toast(watch.lastNotice);
  }, [watch.lastNotice]);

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
      setSendKick(true);
      window.setTimeout(() => setSendKick(false), 320);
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
  acceptRequestRef.current = handleAcceptRequest;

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
  declineRequestRef.current = handleDeclineRequest;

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

  const handlePatchSettings = async (patch: UpdateRoomRequest): Promise<boolean> => {
    setBusyAction(true);
    setRoomActionMsg(null);
    try {
      await watch.updateSettings(patch);
      setRoomActionMsg({
        ok: true,
        text: vi ? "Đã lưu cài đặt phòng." : "Room settings saved.",
      });
      return true;
    } catch (cause) {
      setRoomActionMsg({ ok: false, text: roomError(cause, vi) });
      return false;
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
    const waitingHostName = watch.room?.host_name;
    return (
      <section
        className={styles.waitingWrap}
        style={{ "--room-accent": roomTheme.accent } as CSSProperties}
        aria-live="polite"
        data-testid="room-waiting-lobby"
      >
        <RoomAmbientBackdrop theme={roomTheme} />
        <div className={styles.waitingCard}>
          {watch.room && (
            <span className={styles.waitingHostRing} aria-hidden>
              <span className={styles.waitingHostAvatar}>
                <UserAvatar userId={watch.room.host_user_id} name={watch.room.host_name} />
              </span>
            </span>
          )}
          <h1 className={styles.waitingTitle}>
            {watch.waitingRoomName ?? watch.room?.name ?? (vi ? "Phòng xem chung" : "Watch Room")}
          </h1>
          {waitingHostName && (
            <p className={styles.waitingHost}>
              {vi ? "Chủ phòng" : "Host"} · <strong>{waitingHostName}</strong>
            </p>
          )}
          <div className={styles.waitingStatusPill}>
            <span>
              {watch.hostOnlineWhileWaiting === false
                ? vi
                  ? "Chủ phòng đang tạm vắng"
                  : "Host is briefly away"
                : vi
                  ? "Chờ chủ phòng duyệt"
                  : "Waiting for host approval"}
            </span>
            <span className={styles.ambientDots} aria-hidden>
              <span />
              <span />
              <span />
            </span>
          </div>
          {!isGuest && (
            <div className={styles.waitingFooter}>
              <ButtonLink block to={paths.rooms} variant="secondary" icon={ArrowLeft}>
                Back to Rooms
              </ButtonLink>
            </div>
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
      { title: string; body: string; tone: RoomStatusTone; icon: ReactNode }
    > = {
      declined: {
        title: vi ? "Yêu cầu vào phòng bị từ chối" : "Request declined",
        body: vi ? "Chủ phòng không duyệt yêu cầu tham gia của bạn." : "The room host did not approve your join request.",
        tone: "warning",
        icon: <ShieldX aria-hidden />,
      },
      kicked: {
        title: vi ? "Bạn đã bị mời ra khỏi phòng" : "Removed from this room",
        body: vi ? "Chủ phòng đã mời bạn ra khỏi buổi xem chung này." : "The room host removed you from this watch session.",
        tone: "danger",
        icon: <UserX aria-hidden />,
      },
      closed: {
        title: vi ? "Phòng xem đã đóng" : "This watch room has closed",
        body: vi ? "Chủ phòng đã kết thúc buổi xem hoặc phòng không còn tồn tại." : watch.errorMessage ?? "The host ended the session or the room no longer exists.",
        tone: "muted",
        icon: <Film aria-hidden />,
      },
      needs_invite: {
        title: vi ? "Phòng chỉ dành cho người được mời" : "Invite required",
        body: vi ? "Hãy xin chủ phòng liên kết mời hoặc lời mời bạn bè để tham gia." : watch.errorMessage ?? "This room is invite-only. Ask the host for an invite link or friend invite.",
        tone: "accent",
        icon: <Lock aria-hidden />,
      },
      error: {
        title: vi ? "Không thể kết nối vào phòng" : "Could not join watch room",
        body: vi ? "Kết nối bị gián đoạn. Hãy kiểm tra mạng và thử lại." : watch.errorMessage ?? "Please check your connection and try again.",
        tone: "warning",
        icon: <WifiOff aria-hidden />,
      },
    };
    const info = copy[watch.status];
    return (
      <RoomStatusCard
        tone={info.tone}
        icon={info.icon}
        roomLabel={watch.room?.name ?? watch.waitingRoomName}
        title={info.title}
        body={info.body}
        actions={
          isGuest ? undefined : (
            <ButtonLink block to={paths.rooms} variant="secondary" icon={ArrowLeft}>
              Back to Rooms
            </ButtonLink>
          )
        }
      />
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
      title={vi ? "Độ trễ tới máy chủ" : "Delay to the server"}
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
  const inviteLabel = vi ? "Chia sẻ liên kết phòng" : "Share room link";
  const inviteControl = inviteLink && (
    <button
      type="button"
      className={styles.shareAction}
      aria-label={inviteLabel}
      aria-haspopup="dialog"
      title={inviteLabel}
      onClick={() => setInviteOpen(true)}
    >
      <Link2 aria-hidden />
      <span>{vi ? "Chia sẻ" : "Share"}</span>
    </button>
  );
  const sidebarLabel = vi ? "Ẩn hoặc hiện bảng bên" : "Toggle room sidebar";
  const sidebarTitle = sidebarOpen ? (vi ? "Ẩn bảng" : "Hide panel") : vi ? "Hiện bảng" : "Show panel";

  const memberIds = new Set(watch.members.map((m) => m.user_id));
  const invitableFriends = friends.filter((f) => !memberIds.has(f.user_id));
  const transferableMembers = watch.members.filter((m) => !m.is_host && !isLinkGuest(m.user_id));

  const beginEditRoom = () => {
    if (!room) return;
    setDraftName(room.name);
    setDraftVisibility(room.visibility);
    setDraftGuestControl(room.allow_guest_control);
    setDraftGuestMic(room.allow_guest_mic);
    setDraftNewHostId("");
    setRoomActionMsg(null);
    setEditingRoom(true);
  };

  const cancelEditRoom = () => {
    setEditingRoom(false);
    setDraftNewHostId("");
  };

  const saveEditRoom = (event: FormEvent) => {
    event.preventDefault();
    if (!room || busyAction) return;
    const trimmed = draftName.trim();
    if (!trimmed) return;
    const patch: UpdateRoomRequest = {};
    if (trimmed !== room.name) patch.name = trimmed;
    if (draftVisibility !== room.visibility) patch.visibility = draftVisibility;
    if (draftGuestControl !== room.allow_guest_control) patch.allow_guest_control = draftGuestControl;
    if (draftGuestMic !== room.allow_guest_mic) patch.allow_guest_mic = draftGuestMic;
    const hasPatch = Object.keys(patch).length > 0;
    const nextHost = transferableMembers.find((m) => String(m.user_id) === draftNewHostId);

    const runSave = async (transferUserId?: UserId) => {
      if (hasPatch) {
        const ok = await handlePatchSettings(patch);
        if (!ok) return;
      }
      if (transferUserId !== undefined) {
        await handleTransferHost(transferUserId);
      }
      setEditingRoom(false);
      setDraftNewHostId("");
    };

    if (nextHost) {
      setPendingAction({
        title: vi ? "Chuyển quyền chủ phòng?" : "Transfer host controls?",
        message: vi
          ? `${nextHost.username} sẽ trở thành chủ phòng. Bạn sẽ trở thành thành viên.`
          : `${nextHost.username} will become the host and you will be a member.`,
        label: vi ? "Chuyển quyền" : "Transfer",
        onConfirm: () => void runSave(nextHost.user_id),
      });
      return;
    }

    if (!hasPatch) {
      setEditingRoom(false);
      return;
    }
    void runSave();
  };

  return (
    <div className={styles.page}>

      {headerSlot && createPortal(
        <>
          {!isPhonePortrait && roomHeading}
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

      <div
        ref={frameRef}
        className={cx(
          styles.workspace,
          !sidebarOpen && styles.workspaceFull,
          inFullscreen && styles.workspaceFullscreen,
          expanded && styles.workspaceExpanded,
        )}
      >
        <div className={styles.stageColumn}>
          <div className={styles.playerFrame}>
            <RoomFloatingVoice
              vi={vi}
              myId={myId}
              members={watch.members}
              voice={voice}
              sidebarOpen={sidebarOpen}
              inFullscreen={inFullscreen}
              onOpenSidebar={() => {
                setSidebarOpen(true);
                setSidebarToggled(true);
              }}
            />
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
                theater={!sidebarOpen}
                onToggleTheater={toggleSidebar}
                expanded={expanded}
                onExpandedChange={setExpanded}
                roomSync={roomSync}
                onVideoElement={setVideoEl}
              />
            ) : !activeMediaId ? (
              <div
                className={styles.standbyStage}
                style={{ "--room-accent": roomTheme.accent } as CSSProperties}
                data-testid="room-standby-stage"
              >
                <RoomAmbientBackdrop theme={roomTheme} />
                <div className={styles.standbyControls}>
                  {room && (
                    <span className={styles.standbyPill}>
                      <span className={styles.standbyPillDot} aria-hidden />
                      {room.name}
                    </span>
                  )}
                  {!watch.canControl ? (
                    <div className={styles.waitingForHost} role="status">
                      <span>{vi ? "Chờ chủ phòng chọn phim" : "Waiting for the host to pick a title"}</span>
                      <span className={styles.ambientDots} aria-hidden="true">
                        <span /><span /><span />
                      </span>
                    </div>
                  ) : libraryItems.length > 0 ? (
                    <div className={styles.standbyActions}>
                      <RoomMediaPicker
                        items={libraryItems}
                        progressById={library?.progressById}
                        allowClear={false}
                        standbyCta="stage"
                        onChange={chooseMedia}
                      />
                      {inviteLink && (
                        <Button
                          variant="secondary"
                          icon={Share2}
                          aria-haspopup="dialog"
                          onClick={() => setInviteOpen(true)}
                        >
                          {vi ? "Chia sẻ liên kết" : "Share link"}
                        </Button>
                      )}
                    </div>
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
          </button>

          {isPhonePortrait && !inFullscreen && room && (
            <div className={styles.mobileRoomMeta}>
              <div className={styles.mobileRoomCopy}>
                <h1 className={styles.mobileRoomTitle} title={room.name}>
                  {room.name}
                </h1>
                <div className={styles.mobileRoomSub}>
                  {nowShowing && <span className={styles.mobileRoomShowing}>{nowShowing}</span>}
                  {nowShowing && <span aria-hidden>·</span>}
                  <span>{hostLabel}</span>
                </div>
              </div>
              <span className={styles.hostFrame} role="img" aria-label={hostLabel} title={hostLabel}>
                <span className={styles.hostAvatar}>
                  <UserAvatar userId={room.host_user_id} name={room.host_name} />
                </span>
              </span>
            </div>
          )}
        </div>

        {/* Stays mounted when hidden, so it can spring out as it springs in. */}
        <aside
          id="room-sidebar"
          className={cx(styles.sidebar, !sidebarOpen && styles.sidebarClosed, sidebarToggled && styles.sidebarToggled)}
          aria-label={vi ? "Bảng bên của phòng" : "Room sidebar"}
          inert={!sidebarOpen}
          data-testid="room-sidebar"
        >
          <RoomVoiceDock
            vi={vi}
            myId={myId}
            members={watch.members}
            voice={voice}
            inFullscreen={inFullscreen}
            onCollapseSidebar={toggleSidebar}
          />
          {tabs.length > 1 && (
            <div
              className={styles.tabBar}
              role="tablist"
              aria-label={vi ? "Các mục trong phòng" : "Room sections"}
              style={
                {
                  "--tab-count": tabs.length,
                  "--tab-index": tabIndex,
                } as CSSProperties
              }
            >
              <button
                type="button"
                role="tab"
                aria-selected={shownTab === "chat"}
                aria-label={vi ? "Trò chuyện" : "Chat"}
                className={cx(styles.tabBtn, shownTab === "chat" && styles.tabBtnActive)}
                onClick={() => handleSelectTab("chat")}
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
                onClick={() => handleSelectTab("people")}
              >
                <Users aria-hidden />
                <span>{vi ? "Thành viên" : "People"}</span>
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
                  onClick={() => handleSelectTab("room")}
                >
                  <Settings aria-hidden />
                  <span>{vi ? "Phòng" : "Room"}</span>
                </button>
              )}
              <span className={styles.tabIndicator} aria-hidden />
            </div>
          )}

          {shownTab === "chat" && (
            <div
              key="panel-chat"
              className={cx(
                styles.panelBody,
                tabDir === "right" && styles.tabEnterRight,
                tabDir === "left" && styles.tabEnterLeft,
              )}
              role="tabpanel"
              aria-label={vi ? "Trò chuyện" : "Chat"}
            >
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
                  watch.messages.map((msg, idx) => {
                    const own = msg.user_id === myId;
                    const prevMsg = watch.messages[idx - 1];
                    const nextMsg = watch.messages[idx + 1];
                    const sameAsPrev = prevMsg?.user_id === msg.user_id;
                    const sameAsNext = nextMsg?.user_id === msg.user_id;
                    const palette = senderPalette(msg.user_id);
                    const initial = Array.from(msg.username)[0]?.toUpperCase() ?? "?";
                    const justArrived = watch.messageJustArrived(msg.id);
                    return (
                      <div
                        key={msg.id}
                        className={cx(
                          styles.chatRow,
                          own && styles.chatRowOwn,
                          !sameAsPrev && idx > 0 && styles.chatRowNew,
                        )}
                      >
                        {!own && (
                          <div className={styles.chatAvatarSlot} aria-hidden>
                            {!sameAsNext && (
                              <span
                                className={cx(styles.chatAvatar, justArrived && styles.chatAvatarPop)}
                                style={{ background: palette.bg }}
                              >
                                {initial}
                              </span>
                            )}
                          </div>
                        )}
                        <div
                          className={cx(
                            styles.chatBubble,
                            own && styles.chatBubbleOwn,
                            sameAsPrev && styles.chatBubbleGrouped,
                            justArrived && (own ? styles.chatBubblePopOwn : styles.chatBubblePopIn),
                          )}
                        >
                          {!own && !sameAsPrev && (
                            <div className={styles.chatSender}>
                              <span className={styles.chatAuthor} style={{ color: palette.name }}>
                                {msg.username}
                              </span>
                              {isLinkGuest(msg.user_id) && (
                                <span className={styles.guestTag}>{vi ? "khách" : "guest"}</span>
                              )}
                            </div>
                          )}
                          <p className={styles.chatText}>
                            {msg.text}
                            <span className={styles.chatTime}>{formatShortTime(msg.sent_at_ms)}</span>
                          </p>
                        </div>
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

              <form className={styles.tgComposer} onSubmit={handleSendChat}>
                <input
                  type="text"
                  className={styles.tgInput}
                  value={chatInput}
                  maxLength={500}
                  placeholder={vi ? "Nhập tin nhắn…" : "Message…"}
                  aria-label={vi ? "Tin nhắn" : "Chat message"}
                  onChange={(e) => setChatInput(e.target.value)}
                />
                <button
                  type="submit"
                  className={cx(styles.tgSend, sendKick && styles.tgSendKick)}
                  aria-label={vi ? "Gửi tin nhắn" : "Send message"}
                  title={vi ? "Gửi" : "Send"}
                  disabled={!chatInput.trim()}
                >
                  <Send aria-hidden />
                </button>
              </form>
            </div>
          )}

          {shownTab === "people" && (
            <div
              key="panel-people"
              className={cx(
                styles.scrollPanel,
                tabDir === "right" && styles.tabEnterRight,
                tabDir === "left" && styles.tabEnterLeft,
              )}
              role="tabpanel"
              aria-label={vi ? "Thành viên" : "People"}
            >
              {watch.isHost && watch.pendingRequests.length > 0 && (
                <section className={styles.sideSection} aria-label={vi ? "Yêu cầu vào phòng" : "Join requests"}>
                  <div className={styles.sideLabel}>
                    <span>{vi ? "Yêu cầu vào phòng" : "Join Requests"}</span>
                    <Badge tone="warning">{watch.pendingRequests.length}</Badge>
                  </div>
                  <ul className={styles.memberList}>
                    {watch.pendingRequests.map((req) => {
                      const reqGuest = isLinkGuest(req.user_id);
                      const reqRoleLabel = reqGuest ? (vi ? "Khách" : "Guest") : vi ? "Thành viên" : "Member";
                      return (
                        <li key={req.user_id} className={styles.memberRow}>
                          <div className={styles.memberIdentity}>
                            <span
                              className={cx(styles.roleFrame, reqGuest ? styles.roleFrameGuest : styles.roleFrameMember)}
                              role="img"
                              aria-label={reqRoleLabel}
                              title={reqRoleLabel}
                            >
                              <span className={styles.roleFrameInner}>
                                {reqGuest ? (
                                  Array.from(req.username)[0]?.toUpperCase() ?? "?"
                                ) : (
                                  <UserAvatar userId={req.user_id} name={req.username} />
                                )}
                              </span>
                            </span>
                            <div className={styles.memberCopy}>
                              <span className={styles.memberName}>{req.username}</span>
                              <span className={cx(styles.memberRoleSub, reqGuest && styles.memberRoleSubGuest)}>
                                {reqRoleLabel}
                              </span>
                            </div>
                          </div>
                          <div className={styles.memberActions}>
                            <button
                              type="button"
                              className={cx(styles.reqIconBtn, styles.reqIconAccept)}
                              disabled={busyAction}
                              title={vi ? `Duyệt ${req.username}` : `Accept ${req.username}`}
                              aria-label={vi ? `Duyệt ${req.username}` : `Accept ${req.username}`}
                              onClick={() => void handleAcceptRequest(req.user_id)}
                            >
                              <Check aria-hidden />
                            </button>
                            <button
                              type="button"
                              className={cx(styles.reqIconBtn, styles.reqIconDecline)}
                              disabled={busyAction}
                              title={vi ? `Từ chối ${req.username}` : `Decline ${req.username}`}
                              aria-label={vi ? `Từ chối ${req.username}` : `Decline ${req.username}`}
                              onClick={() => void handleDeclineRequest(req.user_id)}
                            >
                              <X aria-hidden />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              <section className={styles.sideSection} aria-label={vi ? "Thành viên trong phòng" : "Participants"}>
                <div className={styles.sideLabel}>
                  <span>{vi ? "Đang trong phòng" : "Connected"}</span>
                  <Badge tone="neutral">{watch.members.length}</Badge>
                </div>
                <ul className={styles.memberList}>
                  {watch.members.map((member) => {
                    const memberGuest = isLinkGuest(member.user_id);
                    const isSelf = member.user_id === myId;
                    const peerVoice = voice.peers[member.user_id];
                    const inVoice = Boolean(peerVoice?.joined);
                    const isSpeaking = Boolean(inVoice && peerVoice?.speaking && !peerVoice?.muted && !peerVoice?.hostMuted);
                    const isVoiceMuted = Boolean(inVoice && (peerVoice?.muted || peerVoice?.hostMuted || peerVoice?.listenOnly));
                    const memberRoleLabel = member.is_host
                      ? vi
                        ? "Chủ phòng"
                        : "Host"
                      : memberGuest
                        ? vi
                          ? "Khách"
                          : "Guest"
                        : vi
                          ? "Thành viên"
                          : "Member";
                    return (
                      <li key={member.user_id} className={styles.memberRow}>
                        <div className={styles.memberIdentity}>
                          <span
                            className={cx(
                              styles.roleFrame,
                              member.is_host
                                ? styles.roleFrameHost
                                : memberGuest
                                  ? styles.roleFrameGuest
                                  : styles.roleFrameMember,
                              isSpeaking && styles.roleFrameSpeaking,
                            )}
                            role="img"
                            aria-label={memberRoleLabel}
                            title={memberRoleLabel}
                          >
                            <span className={styles.roleFrameInner}>
                              {memberGuest ? (
                                Array.from(member.username)[0]?.toUpperCase() ?? "?"
                              ) : (
                                <UserAvatar userId={member.user_id} name={member.username} />
                              )}
                            </span>
                            {inVoice ? (
                              peerVoice?.listenOnly ? (
                                <span className={styles.voicePipListen} aria-hidden title={vi ? "Chỉ nghe" : "Listen only"}>
                                  <Headphones />
                                </span>
                              ) : isVoiceMuted ? (
                                <span className={styles.voicePipMuted} aria-hidden title={vi ? "Tắt mic" : "Muted"}>
                                  <MicOff />
                                </span>
                              ) : (
                                <span className={styles.voicePipLive} aria-hidden title={vi ? "Mic đang mở" : "Mic live"}>
                                  <Mic />
                                </span>
                              )
                            ) : (
                              member.is_host && (
                                <span className={styles.roleHostPip} aria-hidden>
                                  <Crown />
                                </span>
                              )
                            )}
                          </span>
                          <div className={styles.memberCopy}>
                            <span className={styles.memberName}>
                              {member.username}
                              {isSelf ? (vi ? " (bạn)" : " (you)") : ""}
                            </span>
                            <span
                              className={cx(
                                styles.memberRoleSub,
                                member.is_host && styles.memberRoleSubHost,
                                memberGuest && styles.memberRoleSubGuest,
                              )}
                            >
                              {memberRoleLabel}
                            </span>
                          </div>
                        </div>
                        <div className={styles.memberActions}>
                          <VoiceHostMuteButton
                            vi={vi}
                            member={member}
                            isSelf={isSelf}
                            isHost={watch.isHost}
                            peerState={peerVoice}
                            onToggleHostMute={() => voice.onToggleHostMutePeer(member.user_id, member.username)}
                          />
                          {watch.isHost && !member.is_host && (
                            <button
                              type="button"
                              className={styles.evictBtn}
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
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
              {!watch.isHost && closeRoomControl}
            </div>
          )}

          {shownTab === "room" && room && (
            <div
              key="panel-room"
              className={cx(
                styles.scrollPanel,
                tabDir === "right" && styles.tabEnterRight,
                tabDir === "left" && styles.tabEnterLeft,
              )}
              role="tabpanel"
              aria-label={vi ? "Tùy chọn phòng" : "Room controls"}
            >
              {watch.canControl && libraryItems.length > 0 && (
                <section className={styles.sideSection}>
                  <span className={styles.sideLabel}>
                    {activeMediaId
                      ? vi ? "Đổi phim hoặc tập phim" : "Switch movie or episode"
                      : vi ? "Chế độ chờ" : "Standby mode"}
                  </span>
                  {libraryItem ? (
                    <>
                      <div className={styles.mediaSwitchCard}>
                        <div className={styles.mediaSwitchArt}>
                          <PosterArt
                            ratio="wide"
                            seed={headline(libraryItem)}
                            src={widePictureOf(libraryItem) ?? posterOf(libraryItem)}
                          />
                        </div>
                        <div className={styles.mediaSwitchFooter}>
                          <div className={styles.mediaSwitchCopy}>
                            <strong>{headline(libraryItem)}</strong>
                            <span>
                              {(libraryItem.kind === "episode"
                                ? [
                                    libraryItem.episodeCode,
                                    vi && libraryItem.name === `Episode ${libraryItem.episode}`
                                      ? `Tập ${libraryItem.episode}`
                                      : libraryItem.name,
                                    libraryItem.quality,
                                  ]
                                : [vi ? "Phim lẻ" : "Movie", libraryItem.year, libraryItem.quality]
                              )
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          </div>
                          <div className={styles.mediaSwitchActions}>
                            <button
                              type="button"
                              className={styles.mediaSpinBtn}
                              title={vi ? "Chọn phim khác để đổi" : "Switch movie or episode"}
                              aria-label={vi ? "Chọn phim khác để đổi" : "Switch movie or episode"}
                              aria-haspopup="dialog"
                              onClick={() => hiddenPickerWrapRef.current?.querySelector("button")?.click()}
                            >
                              <RefreshCw aria-hidden />
                            </button>
                            <button
                              type="button"
                              className={styles.mediaClearBtn}
                              title={vi ? "Chuyển phòng sang chế độ chờ" : "Put room on standby"}
                              aria-label={vi ? "Chuyển phòng sang chế độ chờ" : "Put room on standby"}
                              onClick={() => chooseMedia("")}
                            >
                              <X aria-hidden />
                            </button>
                          </div>
                        </div>
                      </div>
                      <div ref={hiddenPickerWrapRef} className="visually-hidden" aria-hidden>
                        <RoomMediaPicker
                          key={activeMediaId}
                          items={libraryItems}
                          selected={libraryItem}
                          progressById={library?.progressById}
                          inRoom
                          allowClear={false}
                          onChange={chooseMedia}
                        />
                      </div>
                    </>
                  ) : (
                    <RoomMediaPicker
                      key={activeMediaId}
                      items={libraryItems}
                      selected={undefined}
                      progressById={library?.progressById}
                      inRoom
                      standbyCta="compact"
                      onChange={chooseMedia}
                    />
                  )}
                </section>
              )}

              <section className={styles.sideSection}>
                <div className={styles.stageHeadRow}>
                  <span className={styles.sideLabel}>{vi ? "Cài đặt phòng" : "Room settings"}</span>
                  {watch.isHost && !editingRoom && (
                    <button
                      type="button"
                      className={styles.stageEditBtn}
                      onClick={beginEditRoom}
                      disabled={busyAction}
                      aria-label={vi ? "Chỉnh sửa cài đặt phòng" : "Edit room settings"}
                    >
                      <Pencil aria-hidden />
                      <span>{vi ? "Sửa" : "Edit"}</span>
                    </button>
                  )}
                </div>

                {!editingRoom ? (
                  <div key="room-view" className={cx(styles.stageCard, styles.stageCardView)}>
                    <div className={styles.stageInfoRow}>
                      <span className={styles.stageInfoKey}>{vi ? "Tên phòng" : "Room name"}</span>
                      <span className={styles.stageInfoVal} title={room.name}>
                        {room.name}
                      </span>
                    </div>
                    <div className={styles.stageInfoRow}>
                      <span className={styles.stageInfoKey}>{vi ? "Quyền truy cập" : "Visibility"}</span>
                      <span className={styles.stageInfoPill}>
                        {room.visibility === "public" ? <Globe aria-hidden /> : <Lock aria-hidden />}
                        {visibilityLabel}
                      </span>
                    </div>
                    <div className={styles.stageInfoRow}>
                      <span className={styles.stageInfoKey}>{vi ? "Điều khiển phát" : "Playback control"}</span>
                      <span className={cx(styles.stageInfoPill, room.allow_guest_control && styles.stageInfoPillOn)}>
                        {room.allow_guest_control
                          ? vi
                            ? "Mọi người"
                            : "Anyone"
                          : vi
                            ? "Chỉ chủ phòng"
                            : "Host only"}
                      </span>
                    </div>
                    <div className={styles.stageInfoRow}>
                      <span className={styles.stageInfoKey}>{vi ? "Khách bật mic" : "Guest voice mic"}</span>
                      <span className={cx(styles.stageInfoPill, voice.allowGuestMic && styles.stageInfoPillOn)}>
                        <Headphones aria-hidden />
                        {voice.allowGuestMic ? (vi ? "Cho phép" : "Allowed") : vi ? "Chỉ nghe" : "Listen only"}
                      </span>
                    </div>
                    <div className={styles.stageInfoRow}>
                      <span className={styles.stageInfoKey}>{vi ? "Chủ phòng" : "Host"}</span>
                      <span className={cx(styles.stageInfoPill, styles.stageInfoPillGold)}>
                        <Crown aria-hidden />
                        {room.host_name}
                      </span>
                    </div>
                  </div>
                ) : (
                  <form key="room-edit" className={cx(styles.stageCard, styles.stageCardEdit)} onSubmit={saveEditRoom}>
                    <div className={styles.stageItem}>
                      <label htmlFor="room-name" className={styles.stageItemLabel}>
                        {vi ? "Tên phòng" : "Room name"}
                      </label>
                      <input
                        id="room-name"
                        className={styles.chatInput}
                        value={draftName}
                        maxLength={80}
                        autoComplete="off"
                        autoFocus
                        disabled={busyAction}
                        onChange={(event) => setDraftName(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Escape") cancelEditRoom();
                        }}
                      />
                    </div>

                    <div className={styles.stageItem}>
                      <span className={styles.stageItemLabel}>{vi ? "Quyền truy cập" : "Visibility"}</span>
                      <div className={styles.stageVisSeg} role="radiogroup" aria-label={vi ? "Quyền truy cập phòng" : "Room visibility"}>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={draftVisibility === "public"}
                          disabled={busyAction}
                          className={cx(styles.stageVisBtn, draftVisibility === "public" && styles.stageVisBtnActive)}
                          onClick={() => setDraftVisibility("public")}
                        >
                          <Globe aria-hidden />
                          <span>{vi ? "Công khai" : "Public"}</span>
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={draftVisibility === "invite"}
                          disabled={busyAction}
                          className={cx(styles.stageVisBtn, draftVisibility === "invite" && styles.stageVisBtnActive)}
                          onClick={() => setDraftVisibility("invite")}
                        >
                          <Lock aria-hidden />
                          <span>{vi ? "Riêng tư" : "Invite only"}</span>
                        </button>
                      </div>
                    </div>

                    <div className={styles.stageItemRow}>
                      <div>
                        <div className={styles.stageItemLabel}>{vi ? "Cho phép mọi người điều khiển" : "Anyone can control"}</div>
                        <div className={styles.stageItemHint}>
                          {vi ? "Thành viên có thể phát, dừng, tua và đổi phim." : "Members can play, pause, seek, and switch titles."}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={draftGuestControl}
                        aria-label={vi ? "Cho phép mọi người điều khiển" : "Anyone can control playback"}
                        disabled={busyAction}
                        className={styles.stageSwitch}
                        onClick={() => setDraftGuestControl((v) => !v)}
                      />
                    </div>

                    <div className={styles.stageItemRow}>
                      <div>
                        <div className={styles.stageItemLabel}>{vi ? "Cho phép khách qua link bật mic" : "Allow link guests to talk"}</div>
                        <div className={styles.stageItemHint}>
                          {vi ? "Tắt đi để khách qua link chỉ nghe thoại." : "Turn off to keep link guests listen-only."}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={draftGuestMic}
                        aria-label={vi ? "Cho phép khách qua link bật mic" : "Allow link guests to talk"}
                        disabled={busyAction}
                        className={styles.stageSwitch}
                        onClick={() => setDraftGuestMic((v) => !v)}
                      />
                    </div>

                    <div className={styles.stageItem}>
                      <label htmlFor="room-transfer-host" className={styles.stageItemLabel}>
                        {vi ? "Chuyển quyền chủ phòng" : "Transfer host"}
                      </label>
                      {transferableMembers.length > 0 ? (
                        <select
                          id="room-transfer-host"
                          className={styles.stageSelect}
                          value={draftNewHostId}
                          disabled={busyAction}
                          onChange={(event) => setDraftNewHostId(event.target.value)}
                        >
                          <option value="">
                            {vi ? `Giữ nguyên (${room.host_name})` : `Keep current (${room.host_name})`}
                          </option>
                          {transferableMembers.map((m) => (
                            <option key={m.user_id} value={String(m.user_id)}>
                              {vi ? `Chuyển cho ${m.username}` : `Transfer to ${m.username}`}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <p className={styles.mutedText}>
                          {vi
                            ? "Chưa có thành viên có tài khoản nào khác trong phòng."
                            : "No other account members in the room yet."}
                        </p>
                      )}
                    </div>

                    <div className={styles.stageEditFooter}>
                      <Button type="button" size="sm" variant="ghost" disabled={busyAction} onClick={cancelEditRoom}>
                        {vi ? "Hủy" : "Cancel"}
                      </Button>
                      <Button type="submit" size="sm" variant="primary" disabled={busyAction || !draftName.trim()}>
                        {vi ? "Lưu" : "Save"}
                      </Button>
                    </div>
                  </form>
                )}
              </section>

              {roomActionMsg && (
                <p className={roomActionMsg.ok ? styles.feedbackOk : styles.feedbackErr} role="status">
                  {roomActionMsg.text}
                </p>
              )}

              {inviteLink && (
                <section className={styles.sideSection}>
                  <span className={styles.sideLabel}>{vi ? "Liên kết mời" : "Invite link"}</span>
                  <div className={styles.settingCard}>
                    <p className={styles.mutedText}>
                      {vi
                        ? "Chia sẻ mã QR hoặc liên kết để mời bạn bè cùng vào phòng xem."
                        : "Share the QR code or invite link so friends can join the room."}
                    </p>
                    <Button
                      size="sm"
                      variant="primary"
                      block
                      icon={Share2}
                      aria-haspopup="dialog"
                      onClick={() => setInviteOpen(true)}
                    >
                      {vi ? "Chia sẻ liên kết" : "Share link"}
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
                            <div className={styles.memberIdentity}>
                              <span className={cx(styles.roleFrame, styles.roleFrameMember)} aria-hidden>
                                <span className={styles.roleFrameInner}>
                                  <UserAvatar userId={friend.user_id} name={friend.username} />
                                </span>
                              </span>
                              <span className={styles.memberName}>{friend.username}</span>
                            </div>
                            <button
                              type="button"
                              className={styles.roomInviteIconBtn}
                              disabled={busyAction}
                              title={vi ? `Mời ${friend.username} vào phòng` : `Invite ${friend.username} to room`}
                              aria-label={vi ? `Mời ${friend.username} vào phòng` : `Invite ${friend.username} to room`}
                              onClick={() => void handleInvite(friend.user_id)}
                            >
                              <UserPlus aria-hidden />
                            </button>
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
                      <button
                        type="submit"
                        className={styles.roomInviteIconBtn}
                        disabled={busyAction || !friendCode.trim()}
                        title={vi ? "Mời bằng mã bạn bè" : "Invite by friend code"}
                        aria-label={vi ? "Mời bằng mã bạn bè" : "Invite by friend code"}
                      >
                        <UserPlus aria-hidden />
                      </button>
                    </form>
                  </div>
                </section>
              )}

              {closeRoomControl}
            </div>
          )}
        </aside>
        <RoomToaster inFullscreen={inFullscreen} />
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
