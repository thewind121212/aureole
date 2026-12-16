import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Crown,
  Film,
  Globe,
  Link2,
  Lock,
  MessageSquare,
  MicOff,
  PanelRightClose,
  PanelRightOpen,
  Send,
  Settings,
  Sparkles,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import {
  api,
  ROOM_REACTION_EMOJIS,
  type FriendSummary,
  type MediaId,
  type RoomVisibility,
  type UserId,
} from "@/api";
import { useCurrentUser } from "@/app/CurrentUser";
import { useLanguage } from "@/app/Language";
import { paths } from "@/app/paths";
import { FullPageLoader } from "@/components/feedback/FullPageLoader";
import { Notice } from "@/components/feedback/Notice";
import { useExpandedPlayer } from "@/components/player/landscape";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { useLibrary } from "@/hooks/useLibrary";
import { cx } from "@/lib/cx";
import { episodeAfter, episodeBefore, showKey } from "@/lib/library";
import { Player, type RoomSyncBridge } from "@/pages/watch/Player";
import { RoomMediaPicker } from "./RoomMediaPicker";
import { RoomStandbyArt } from "./RoomStandbyArt";
import { isNearBottom } from "./roomHelpers";
import { projectTargetPosition } from "./syncEngine";
import { useWatchRoom } from "./useWatchRoom";
import styles from "./RoomWatchPage.module.scss";

type SidebarTab = "chat" | "people" | "room";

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
  const { user } = useCurrentUser();
  const vi = useLanguage().language === "vi";
  const { status: libraryStatus, error: libraryError, reload: reloadLibrary, library } = useLibrary({ playback: true });

  const watch = useWatchRoom({
    roomId,
    inviteCode,
    currentUserId: user?.id ?? null,
  });

  const frameRef = useRef<HTMLDivElement>(null);
  const chatLogRef = useRef<HTMLDivElement>(null);
  /** Whether the reader is at the newest messages; reading back, new ones don't yank them down. */
  const chatAtBottomRef = useRef(true);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [tab, setTab] = useState<SidebarTab>("chat");
  const [expanded, setExpanded] = useExpandedPlayer();
  const retriedMediaRef = useRef<Set<string>>(new Set());
  const [retriedMediaId, setRetriedMediaId] = useState<string | null>(null);

  const [chatInput, setChatInput] = useState("");
  const [copiedInvite, setCopiedInvite] = useState(false);

  const [friends, setFriends] = useState<FriendSummary[]>([]);
  const [inviteIdInput, setInviteIdInput] = useState("");
  const [roomActionMsg, setRoomActionMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [selectedMediaId, setSelectedMediaId] = useState<MediaId>("");
  const [confirmClose, setConfirmClose] = useState(false);

  const libraryItems = useMemo(
    () => (library?.items ?? []).filter((item) => !item.explore),
    [library?.items],
  );

  const selectedItem = useMemo(
    () => libraryItems.find((item) => item.id === selectedMediaId),
    [libraryItems, selectedMediaId],
  );

  const activeMediaId = watch.playback?.media_id ?? watch.room?.media_id ?? "";

  const currentItem = useMemo(
    () => libraryItems.find((item) => item.id === activeMediaId) ?? null,
    [libraryItems, activeMediaId],
  );

  useEffect(() => {
    if ((watch.status === "admitted" || watch.status === "waiting") && inviteCode && roomId) {
      navigate(paths.room(roomId), { replace: true });
    }
  }, [watch.status, inviteCode, roomId, navigate]);

  useEffect(() => {
    if (
      libraryStatus === "success" &&
      activeMediaId &&
      !currentItem &&
      !retriedMediaRef.current.has(activeMediaId)
    ) {
      retriedMediaRef.current.add(activeMediaId);
      setRetriedMediaId(activeMediaId);
      reloadLibrary();
    }
  }, [libraryStatus, activeMediaId, currentItem, reloadLibrary]);

  useEffect(() => {
    setSelectedMediaId(activeMediaId);
  }, [activeMediaId]);

  useEffect(() => {
    if (tab !== "chat") return;
    const log = chatLogRef.current;
    if (!log) return;
    const newest = watch.messages[watch.messages.length - 1];
    // Scroll the log itself, never the page: on a phone that would pull the player away.
    if (chatAtBottomRef.current || newest?.user_id === user?.id) {
      log.scrollTop = log.scrollHeight;
      chatAtBottomRef.current = true;
    }
  }, [watch.messages, tab, user?.id]);

  // A line the server never got goes back into the box instead of vanishing.
  const unsentChat = watch.unsentChat;
  const pushNotice = watch.pushNotice;
  useEffect(() => {
    if (!unsentChat) return;
    setChatInput((current) => (current.trim() ? `${unsentChat.text} ${current}` : unsentChat.text));
    pushNotice("Your message didn't send. It's back in the box.");
  }, [unsentChat, pushNotice]);

  useEffect(() => {
    if (!watch.isHost || tab !== "room") return;
    const controller = new AbortController();
    api
      .listFriends(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setFriends(res.friends);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [watch.isHost, tab]);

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
      onLocalPlay: watch.sendPlay,
      onLocalPause: watch.sendPause,
      onLocalSeek: watch.sendSeek,
      onHostHeartbeat: watch.sendHeartbeat,
      onEnded: watch.sendEnded,
      onRequestMediaChange: (mediaId) => watch.sendChangeMedia(mediaId, 0),
      onSyncStatusChange: watch.setSyncStatus,
    }),
    [
      roomId,
      watch.canControl,
      watch.isSyncLeader,
      watch.playback,
      watch.lastSyncReason,
      watch.lastSyncActorId,
      watch.lastSyncFromMe,
      watch.syncController,
      watch.clockEstimator,
      watch.sendPlay,
      watch.sendPause,
      watch.sendSeek,
      watch.sendHeartbeat,
      watch.sendEnded,
      watch.sendChangeMedia,
      watch.setSyncStatus,
    ],
  );

  const handleCopyInvite = useCallback(async () => {
    if (!watch.room) return;
    const link = `${window.location.origin}${paths.room(watch.room.id, watch.room.invite_code)}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 1_800);
    } catch {
      watch.pushNotice(vi ? "Không thể sao chép liên kết mời." : "Could not copy invite link");
    }
  }, [watch, vi]);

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
      watch.pushNotice(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeclineRequest = async (userId: UserId) => {
    setBusyAction(true);
    try {
      await api.declineRoomRequest(roomId, userId);
    } catch (cause) {
      watch.pushNotice(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusyAction(false);
    }
  };

  const handleKickMember = async (userId: UserId) => {
    setBusyAction(true);
    try {
      await api.kickRoomMember(roomId, userId);
    } catch (cause) {
      watch.pushNotice(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusyAction(false);
    }
  };

  const handleTransferHost = async (userId: UserId) => {
    setBusyAction(true);
    try {
      const updated = await api.transferRoomHost(roomId, userId);
      watch.setRoom(updated);
      watch.pushNotice(`Transferred host to ${updated.host_name}`);
    } catch (cause) {
      watch.pushNotice(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusyAction(false);
    }
  };

  const handlePatchSettings = async (patch: {
    visibility?: RoomVisibility;
    require_approval?: boolean;
    allow_guest_control?: boolean;
  }) => {
    setBusyAction(true);
    setRoomActionMsg(null);
    try {
      const updated = await api.updateRoom(roomId, patch);
      watch.setRoom(updated);
      setRoomActionMsg({ ok: true, text: vi ? "Đã cập nhật cài đặt phòng." : "Room settings updated." });
    } catch (cause) {
      setRoomActionMsg({ ok: false, text: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setBusyAction(false);
    }
  };

  const handleInviteUserIds = async (userIds: UserId[]) => {
    if (userIds.length === 0) return;
    setBusyAction(true);
    setRoomActionMsg(null);
    try {
      await api.inviteToRoom(roomId, userIds);
      setRoomActionMsg({ ok: true, text: vi ? "Đã gửi lời mời." : "Invitation sent." });
    } catch (cause) {
      setRoomActionMsg({ ok: false, text: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setBusyAction(false);
    }
  };

  const handleInviteByIdSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(inviteIdInput.trim().replace(/^#/, ""), 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setRoomActionMsg({ ok: false, text: vi ? "Vui lòng nhập ID người dùng hợp lệ." : "Enter a valid numeric User ID." });
      return;
    }
    await handleInviteUserIds([parsed]);
    setInviteIdInput("");
  };

  const handleCloseRoom = async () => {
    setBusyAction(true);
    try {
      await api.closeRoom(roomId);
      navigate(paths.rooms, { replace: true });
    } catch (cause) {
      setRoomActionMsg({ ok: false, text: cause instanceof Error ? cause.message : String(cause) });
      setBusyAction(false);
    }
  };

  if (watch.status === "connecting") {
    return <FullPageLoader label="Connecting to watch room" />;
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
          <h1 className={styles.waitingTitle}>{watch.waitingRoomName ?? watch.room?.name ?? "Watch Room"}</h1>
          <p className={styles.waitingText}>
            {watch.hostOnlineWhileWaiting === false
              ? "The host isn't in the room right now. You'll get in as soon as they let you in."
              : "Waiting for host to accept your request… You will enter the theater automatically once admitted."}
          </p>
          <ButtonLink to={paths.rooms} variant="secondary" icon={ArrowLeft}>
            Back to Rooms
          </ButtonLink>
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
        title: "Your request to join was declined.",
        body: "The room host did not approve your join request.",
        kind: "empty",
      },
      kicked: {
        title: "You were removed from this room.",
        body: "The room host removed you from the watch session.",
        kind: "empty",
      },
      closed: {
        title: "This watch room has closed.",
        body: watch.errorMessage ?? "The host ended the session or the room no longer exists.",
        kind: "empty",
      },
      needs_invite: {
        title: "Invite required",
        body: watch.errorMessage ?? "This room is invite-only. Ask the host for an invite link or friend invite.",
        kind: "empty",
      },
      error: {
        title: "Could not join watch room.",
        body: watch.errorMessage ?? "Please check your connection and try again.",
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
            <ButtonLink to={paths.rooms} variant="secondary" icon={ArrowLeft}>
              Back to Rooms
            </ButtonLink>
          }
        >
          {info.body}
        </Notice>
      </div>
    );
  }

  const room = watch.room;
  const visibilityLabel = room?.visibility === "public"
    ? (vi ? "Công khai" : "Public")
    : (vi ? "Chỉ người được mời" : "Invite only");
  const key = currentItem ? showKey(currentItem) : null;
  const show = key && library ? (library.shows.find((s) => s.key === key) ?? null) : null;
  const prev = currentItem && library ? episodeBefore(library.items, currentItem) : null;
  const next = currentItem && library ? episodeAfter(library.items, currentItem) : null;
  const saved = currentItem && library ? library.progressById.get(currentItem.id) : undefined;

  const syncLabel = watch.reconnecting
    ? "Reconnecting…"
    : watch.syncStatus === "seeking"
      ? "Syncing…"
      : watch.syncStatus === "catching_up"
        ? "Catching up…"
        : watch.rttMs !== null
          ? `Synced · ${watch.rttMs}ms`
          : "Synced";

  const memberIds = new Set(watch.members.map((m) => m.user_id));
  const invitableFriends = friends.filter((f) => !memberIds.has(f.user_id));

  return (
    <div className={styles.page}>
      <header className={styles.topBar}>
        <div className={styles.topLeft}>
          <Link to={paths.rooms} className={styles.backLink} aria-label="Back to rooms">
            <ArrowLeft aria-hidden />
          </Link>
          <div className={styles.roomHeading}>
            <h1 className={styles.roomTitle}>{room?.name ?? "Watch Room"}</h1>
            {watch.isHost && (
              <Badge tone="accent" icon={Crown}>
                Host
              </Badge>
            )}
          </div>
          <span
            className={styles.syncPill}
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
            <span className={styles.syncText}>{syncLabel}</span>
          </span>
          <span className={styles.viewerPill} aria-label={`${watch.members.length} watching`}>
            <Users aria-hidden />
            {watch.members.length} watching
          </span>
        </div>

        <div className={styles.topRight}>
          {room?.invite_code && (
            <Button
              size="sm"
              variant="secondary"
              className={styles.topAction}
              icon={copiedInvite ? Check : Link2}
              aria-label="Copy invite link"
              onClick={() => void handleCopyInvite()}
            >
              {copiedInvite ? "Copied link" : "Copy invite"}
            </Button>
          )}
          <button
            type="button"
            className={styles.sidebarToggle}
            aria-label="Toggle room sidebar"
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen((open) => !open)}
          >
            {sidebarOpen ? <PanelRightClose aria-hidden /> : <PanelRightOpen aria-hidden />}
            <span className={styles.toggleText}>{sidebarOpen ? "Hide panel" : "Show panel"}</span>
            {!sidebarOpen && watch.isHost && watch.pendingRequests.length > 0 && (
              <span className={styles.pendingDot}>{watch.pendingRequests.length}</span>
            )}
          </button>
        </div>
      </header>

      {!watch.hostPresent && (
        <div className={styles.hostAway} role="status" data-testid="room-host-away">
          <Crown aria-hidden />
          <span>
            The host disconnected. The room plays on; if they aren't back within 2 minutes, the member who's been
            here longest becomes host.
          </span>
        </div>
      )}

      <div className={cx(styles.workspace, !sidebarOpen && styles.workspaceFull)}>
        <div className={styles.stageColumn}>
          <div ref={frameRef} className={cx(styles.playerFrame, expanded && styles.playerFrameExpanded)}>
            {currentItem && library ? (
              <Player
                key={currentItem.id}
                item={currentItem}
                show={show}
                progressById={library.progressById}
                startSecs={initialStartSecs}
                savedAudioTrack={saved?.audio_track ?? null}
                savedSubtitleTrack={saved?.subtitle_track ?? null}
                prev={prev}
                next={next}
                backTo={paths.rooms}
                frameRef={frameRef}
                theater={false}
                onToggleTheater={() => setSidebarOpen((open) => !open)}
                expanded={expanded}
                onExpandedChange={setExpanded}
                roomSync={roomSync}
              />
            ) : !activeMediaId ? (
              <div className={styles.standbyStage} data-testid="room-standby-stage">
                <RoomStandbyArt className={styles.standbyBg} />
                <div className={styles.standbyOverlay}>
                  <div className={styles.standbyCard}>
                    <span className={styles.standbyEyebrow}>
                      <Sparkles aria-hidden />
                      {vi ? "Chế độ chờ" : "Standby mode"}
                    </span>
                    <h2 className={styles.standbyTitle}>
                      {room?.name ?? (vi ? "Phòng xem chung" : "Watch Room")}
                    </h2>
                    <p className={styles.standbyText}>
                      {watch.canControl
                        ? vi
                          ? "Phòng đang ở chế độ chờ. Chọn phim hoặc tập phim bất cứ lúc nào để phát đồng bộ cho mọi người."
                          : "This room is on standby. Choose any movie or episode whenever everyone is ready to watch."
                        : vi
                          ? "Đang chờ chủ phòng chọn phim. Bạn có thể trò chuyện và thả cảm xúc cùng mọi người trong lúc chờ!"
                          : "Waiting for the host to pick a title. Chat and send live reactions while everyone gathers!"}
                    </p>
                    {watch.canControl && libraryItems.length > 0 && (
                      <div className={styles.standbyPickerWrap}>
                        <RoomMediaPicker
                          items={libraryItems}
                          progressById={library?.progressById}
                          allowClear={false}
                          standbyCta
                          onChange={(id) => {
                            setSelectedMediaId(id);
                            if (id) watch.sendChangeMedia(id, 0);
                          }}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : libraryError ? (
              <div className={styles.missingMedia}>
                <Notice
                  kind="error"
                  title="Could not load library"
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
                  title="This title is no longer in the library"
                  action={
                    <Button size="sm" variant="secondary" onClick={reloadLibrary}>
                      Refresh library
                    </Button>
                  }
                >
                  The media file for this watch room could not be found in your library.
                </Notice>
              </div>
            ) : (
              <div className={styles.missingMedia}>
                <Notice title="Loading media from library…">
                  Waiting for title metadata for this watch room.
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
        </div>

        {sidebarOpen && (
          <aside className={styles.sidebar} aria-label="Room sidebar">
            <div className={styles.tabBar} role="tablist" aria-label="Room sections">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "chat"}
                aria-label="Chat"
                className={cx(styles.tabBtn, tab === "chat" && styles.tabBtnActive)}
                onClick={() => setTab("chat")}
              >
                <MessageSquare aria-hidden />
                <span>Chat</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "people"}
                aria-label="People"
                className={cx(styles.tabBtn, tab === "people" && styles.tabBtnActive)}
                onClick={() => setTab("people")}
              >
                <Users aria-hidden />
                <span>People</span>
                <span className={styles.tabCount}>{watch.members.length}</span>
                {watch.isHost && watch.pendingRequests.length > 0 && (
                  <span className={styles.pendingDot} data-testid="pending-requests-badge">
                    {watch.pendingRequests.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "room"}
                className={cx(styles.tabBtn, tab === "room" && styles.tabBtnActive)}
                onClick={() => setTab("room")}
              >
                <Settings aria-hidden />
                <span>{vi ? "Phòng" : "Room"}</span>
              </button>
            </div>

            {tab === "chat" && (
              <div className={styles.panelBody} role="tabpanel" aria-label="Chat">
                <div
                  ref={chatLogRef}
                  className={styles.chatLog}
                  role="log"
                  aria-live="polite"
                  aria-label="Chat messages"
                  onScroll={(e) => {
                    chatAtBottomRef.current = isNearBottom(e.currentTarget);
                  }}
                >
                  {watch.messages.length === 0 ? (
                    <p className={styles.chatEmpty}>
                      No messages yet. Say hi or send a reaction below!
                    </p>
                  ) : (
                    watch.messages.map((msg) => {
                      const own = msg.user_id === user?.id;
                      return (
                        <div key={msg.id} className={cx(styles.chatMsg, own && styles.chatMsgOwn)}>
                          <div className={styles.chatMeta}>
                            <span className={styles.chatAuthor}>{msg.username}</span>
                            <span className={styles.chatTime}>{formatShortTime(msg.sent_at_ms)}</span>
                          </div>
                          <p className={styles.chatText}>{msg.text}</p>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className={styles.reactionBar} role="group" aria-label="Quick reactions">
                  {ROOM_REACTION_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      className={styles.reactionBtn}
                      aria-label={`React ${emoji}`}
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
                    placeholder="Send a message…"
                    aria-label="Chat message"
                    onChange={(e) => setChatInput(e.target.value)}
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="primary"
                    className={styles.sendBtn}
                    icon={Send}
                    aria-label="Send message"
                    disabled={!chatInput.trim()}
                  >
                    Send
                  </Button>
                </form>
              </div>
            )}

            {tab === "people" && (
              <div className={styles.scrollPanel} role="tabpanel" aria-label="People">
                {watch.isHost && watch.pendingRequests.length > 0 && (
                  <section className={styles.sideSection} aria-label="Join requests">
                    <div className={styles.sideLabel}>
                      <span>Join Requests</span>
                      <Badge tone="warning">{watch.pendingRequests.length}</Badge>
                    </div>
                    <ul className={styles.memberList}>
                      {watch.pendingRequests.map((req) => (
                        <li key={req.user_id} className={styles.memberRow}>
                          <div className={styles.memberIdentity}>
                            <span className={styles.memberName}>{req.username}</span>
                          </div>
                          <div className={styles.memberActions}>
                            <Button
                              size="sm"
                              variant="primary"
                              icon={Check}
                              disabled={busyAction}
                              aria-label={`Accept ${req.username}`}
                              onClick={() => void handleAcceptRequest(req.user_id)}
                            >
                              Accept
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              icon={X}
                              disabled={busyAction}
                              aria-label={`Decline ${req.username}`}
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

                <section className={styles.sideSection} aria-label="Participants">
                  <div className={styles.sideLabel}>
                    <span>Connected</span>
                    <span>{watch.members.length}</span>
                  </div>
                  <ul className={styles.memberList}>
                    {watch.members.map((member) => (
                      <li key={member.user_id} className={styles.memberRow}>
                        <div className={styles.memberIdentity}>
                          <span className={styles.onlineDot} aria-hidden />
                          <span className={styles.memberName}>
                            {member.username}
                            {member.user_id === user?.id ? " (you)" : ""}
                          </span>
                          {member.is_host && (
                            <Badge tone="accent" icon={Crown}>
                              Host
                            </Badge>
                          )}
                        </div>
                        <div className={styles.memberActions}>
                          <span
                            className={styles.voiceSlot}
                            title={member.voice.joined ? (member.voice.muted ? "Voice muted" : "Voice active") : "Voice off"}
                            aria-label="Voice status"
                          >
                            <MicOff aria-hidden />
                          </span>
                          {watch.isHost && !member.is_host && (
                            <>
                              <button
                                type="button"
                                className={styles.miniIconBtn}
                                title={`Make ${member.username} host`}
                                aria-label={`Make ${member.username} host`}
                                disabled={busyAction}
                                onClick={() => void handleTransferHost(member.user_id)}
                              >
                                <Crown aria-hidden />
                              </button>
                              <button
                                type="button"
                                className={cx(styles.miniIconBtn, styles.miniDangerBtn)}
                                title={`Kick ${member.username}`}
                                aria-label={`Kick ${member.username}`}
                                disabled={busyAction}
                                onClick={() => void handleKickMember(member.user_id)}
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
              </div>
            )}

            {tab === "room" && room && (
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

                {watch.isHost && (
                  <section className={styles.sideSection}>
                    <span className={styles.sideLabel}>{vi ? "Mời bạn bè" : "Invite friends"}</span>
                    <div className={styles.settingCard}>
                      {invitableFriends.length > 0 ? (
                        <ul className={styles.memberList}>
                          {invitableFriends.map((friend) => (
                            <li key={friend.user_id} className={styles.memberRow}>
                              <span className={styles.memberName}>
                                {friend.username} (#{friend.user_id})
                              </span>
                              <Button
                                size="sm"
                                variant="secondary"
                                icon={UserPlus}
                                disabled={busyAction}
                                aria-label={vi ? `Mời ${friend.username} vào phòng` : `Invite ${friend.username} to room`}
                                onClick={() => void handleInviteUserIds([friend.user_id])}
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

                      <form className={styles.inlineRow} onSubmit={(e) => void handleInviteByIdSubmit(e)}>
                        <input
                          type="number"
                          min={1}
                          step={1}
                          className={styles.chatInput}
                          value={inviteIdInput}
                          onChange={(e) => setInviteIdInput(e.target.value)}
                          placeholder={vi ? "ID người dùng" : "User ID"}
                          aria-label={vi ? "Mời bằng ID người dùng" : "Invite user by ID"}
                          disabled={busyAction}
                        />
                        <Button type="submit" size="sm" variant="primary" disabled={busyAction}>
                          {vi ? "Mời" : "Invite"}
                        </Button>
                      </form>
                    </div>
                  </section>
                )}

                <section className={styles.sideSection}>
                  <span className={styles.sideLabel}>{vi ? "Cài đặt phòng" : "Room settings"}</span>
                  <div className={styles.settingCard}>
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

                {watch.canControl && libraryItems.length > 0 && (
                  <section className={styles.sideSection}>
                    <span className={styles.sideLabel}>{vi ? "Đổi phim hoặc tập phim" : "Switch movie or episode"}</span>
                    <div className={styles.settingCard}>
                      <RoomMediaPicker
                        items={libraryItems}
                        selected={selectedItem}
                        progressById={library?.progressById}
                        onChange={setSelectedMediaId}
                        onClear={() => {
                          setSelectedMediaId("");
                          if (activeMediaId) watch.sendChangeMedia("", 0);
                        }}
                      />
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={Film}
                        disabled={!selectedItem || selectedMediaId === activeMediaId}
                        onClick={() => watch.sendChangeMedia(selectedMediaId, 0)}
                      >
                        {vi ? "Chuyển sang phim đã chọn" : "Switch title"}
                      </Button>
                    </div>
                  </section>
                )}

                {roomActionMsg && (
                  <p className={roomActionMsg.ok ? styles.feedbackOk : styles.feedbackErr} role="status">
                    {roomActionMsg.text}
                  </p>
                )}

                {watch.isHost && (
                  <section className={styles.sideSection}>
                    {!confirmClose ? (
                      <Button
                        size="sm"
                        variant="danger"
                        icon={Trash2}
                        disabled={busyAction}
                        onClick={() => setConfirmClose(true)}
                      >
                        {vi ? "Đóng phòng" : "Close Room"}
                      </Button>
                    ) : (
                      <div className={styles.confirmBox} role="alertdialog" aria-label={vi ? "Xác nhận đóng phòng" : "Confirm close room"}>
                        <span>{vi ? "Đóng phòng ngay cho tất cả mọi người?" : "Close this room for everyone right now?"}</span>
                        <div className={styles.inlineRow}>
                          <Button
                            size="sm"
                            variant="danger"
                            icon={Trash2}
                            disabled={busyAction}
                            onClick={() => void handleCloseRoom()}
                          >
                            {vi ? "Đóng phòng" : "Confirm close"}
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={busyAction}
                            onClick={() => setConfirmClose(false)}
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    )}
                  </section>
                )}
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
