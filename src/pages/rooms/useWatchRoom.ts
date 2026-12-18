import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import {
  api,
  ApiError,
  type MediaId,
  type PendingJoinRequest,
  type RoomChatMessage,
  type RoomClientMessage,
  type RoomParticipant,
  type RoomPlaybackState,
  type RoomServerEvent,
  type RoomSnapshot,
  type RoomView,
  type UpdateRoomRequest,
  type UserId,
  type VoiceParticipantState,
} from "@/api";
import { useLanguage } from "@/app/Language";
import { stutterOnRateChange } from "@/components/player/iphone";
import { formatClock } from "@/lib/format";
import { isOwnEcho, PendingChat, PongWatchdog, roomError } from "./roomHelpers";
import { ClockOffsetEstimator, SyncController } from "./syncEngine";

export type WatchRoomStatus =
  | "connecting"
  | "waiting"
  | "admitted"
  | "needs_invite"
  | "declined"
  | "kicked"
  | "closed"
  | "error";

export type RoomSyncStatus = "synced" | "catching_up" | "seeking";

export interface FloatingReaction {
  id: string;
  userId: UserId;
  username: string;
  emoji: string;
  /** Horizontal offset percentage (12..88) for floating animation. */
  leftPct: number;
}

export interface HostHeartbeat {
  positionSecs: number;
  mediaId: MediaId;
  /** The newest playback seq this device has applied: older heartbeats are dropped by the server. */
  seenSeq: number;
  durationSecs?: number;
}

export interface WatchRoomOptions {
  roomId: string;
  inviteCode?: string | null;
  currentUserId?: UserId | null;
  onMemberJoined?: (member: RoomParticipant) => void;
  onJoinRequest?: (request: PendingJoinRequest) => void;
  onVoiceReplaced?: () => void;
  onVoiceHostMuted?: (muted: boolean) => void;
  onVoiceSignal?: (signal: {
    from_user_id: UserId;
    to_user_id: UserId;
    kind: string;
    payload: unknown;
  }) => void;
}

const RECONNECT_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 10_000] as const;
const PING_BURST_DELAYS_MS = [0, 400, 800] as const;
const PING_INTERVAL_MS = 25_000;
/** How often a silent socket and unechoed chat lines are checked. */
const WATCHDOG_TICK_MS = 2_000;
/** Pings on waking up (tab shown, network back) are spaced at least this far apart. */
const WAKE_PING_MIN_GAP_MS = 2_000;
const REACTION_TTL_MS = 2_800;
const NOTICE_TTL_MS = 3_500;
const MAX_CHAT_MESSAGES = 200;
/** A message this new pops in; switching back to the chat later shows it still. */
const JUST_ARRIVED_MS = 800;

function buildRoomWsUrl(roomId: string): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/api/rooms/${encodeURIComponent(roomId)}/ws`;
}

export function useWatchRoom({
  roomId,
  inviteCode,
  currentUserId,
  onMemberJoined,
  onJoinRequest,
  onVoiceReplaced,
  onVoiceHostMuted,
  onVoiceSignal,
}: WatchRoomOptions) {
  const [status, setStatus] = useState<WatchRoomStatus>("connecting");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [waitingRoomName, setWaitingRoomName] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [room, setRoom] = useState<RoomView | null>(null);
  const [playback, setPlayback] = useState<RoomPlaybackState | null>(null);
  const [lastSyncReason, setLastSyncReason] = useState<string>("snapshot");
  const [lastSyncActorId, setLastSyncActorId] = useState<UserId | null>(null);
  const [members, setMembers] = useState<RoomParticipant[]>([]);
  const [pendingRequests, setPendingRequests] = useState<PendingJoinRequest[]>([]);
  const [messages, setMessages] = useState<RoomChatMessage[]>([]);
  /** When each message came in live (not with the history a join brings), so only those pop in. */
  const liveMessageAtRef = useRef(new Map<number, number>());
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [syncStatus, setSyncStatus] = useState<RoomSyncStatus>("synced");
  const [lastNotice, setLastNotice] = useState<string | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [socketOpen, setSocketOpen] = useState(false);
  const [snapshotReady, setSnapshotReady] = useState(false);
  const [myConnectionId, setMyConnectionId] = useState<number | null>(null);
  const [leaderConnectionId, setLeaderConnectionId] = useState<number | null>(null);
  /** Whether the newest playback change came from this very tab (not just this account). */
  const [lastSyncFromMe, setLastSyncFromMe] = useState(false);
  const [hostOnlineWhileWaiting, setHostOnlineWhileWaiting] = useState<boolean | null>(null);
  /** Chat lines the server never echoed, handed back to the input box. */
  const [unsentChat, setUnsentChat] = useState<{ text: string; nonce: number } | null>(null);
  const [selfVoiceResume, setSelfVoiceResume] = useState<VoiceParticipantState | null>(null);

  const [syncController] = useState(() => new SyncController({ steady: stutterOnRateChange }));
  const syncControllerRef = useRef<SyncController>(syncController);
  const clockEstimatorRef = useRef<ClockOffsetEstimator>(new ClockOffsetEstimator());
  const wsRef = useRef<WebSocket | null>(null);
  const myConnectionIdRef = useRef<number | null>(null);
  const hostUserIdRef = useRef<UserId | null>(null);
  const pendingChatRef = useRef(new PendingChat());
  const unsentNonceRef = useRef(0);
  const membersRef = useRef<RoomParticipant[]>([]);
  const currentUserIdRef = useRef(currentUserId);
  currentUserIdRef.current = currentUserId;
  const onMemberJoinedRef = useRef(onMemberJoined);
  onMemberJoinedRef.current = onMemberJoined;
  const onJoinRequestRef = useRef(onJoinRequest);
  onJoinRequestRef.current = onJoinRequest;
  const onVoiceReplacedRef = useRef(onVoiceReplaced);
  onVoiceReplacedRef.current = onVoiceReplaced;
  const onVoiceHostMutedRef = useRef(onVoiceHostMuted);
  onVoiceHostMutedRef.current = onVoiceHostMuted;
  const onVoiceSignalRef = useRef(onVoiceSignal);
  onVoiceSignalRef.current = onVoiceSignal;

  // Keep the redeemed invite code sticky for this room so stripping `?invite=` from
  // the browser URL after joining/knocking does not tear down the active WebSocket.
  const trimmedInvite = inviteCode?.trim() || null;
  const [inviteForRoom, setInviteForRoom] = useState<{ roomId: string; code: string | null }>(() => ({
    roomId,
    code: trimmedInvite,
  }));
  const effectiveInvite =
    inviteForRoom.roomId === roomId ? (trimmedInvite ?? inviteForRoom.code) : trimmedInvite;
  useEffect(() => {
    if (inviteForRoom.roomId !== roomId || (trimmedInvite && trimmedInvite !== inviteForRoom.code)) {
      setInviteForRoom({ roomId, code: trimmedInvite });
    }
  }, [roomId, trimmedInvite, inviteForRoom.roomId, inviteForRoom.code]);

  const noticeTimerRef = useRef<number | undefined>(undefined);
  const reactionTimersRef = useRef<Map<string, number>>(new Map());
  const reactionSeqRef = useRef(0);

  const pushNotice = useCallback((text: string) => {
    setLastNotice(text);
    window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      setLastNotice(null);
    }, NOTICE_TTL_MS);
  }, []);

  // A language change should not reconnect the room or reset the player.
  const vi = useLanguage().language === "vi";
  const notify = useEffectEvent((english: string, vietnamese: string) => {
    pushNotice(vi ? vietnamese : english);
  });

  const handBackChat = useCallback((lines: string[]) => {
    if (lines.length === 0) return;
    unsentNonceRef.current += 1;
    setUnsentChat({ text: lines.join(" "), nonce: unsentNonceRef.current });
  }, []);

  const sendFrame = useCallback((frame: RoomClientMessage): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify(frame));
      return true;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    if (!roomId) {
      setStatus("error");
      setErrorMessage("Missing room ID.");
      return;
    }

    let cancelled = false;
    let terminal = false;
    let attempt = 0;
    let hasAppliedSnapshot = false;
    let pendingInvite: string | undefined = effectiveInvite ?? undefined;
    let reconnectTimer: number | undefined;
    let reconnectPending = false;
    let pingInterval: number | undefined;
    let burstTimers: number[] = [];
    let lastPingAtMs = 0;
    let serverStartedMs: number | null = null;
    const watchdog = new PongWatchdog();
    const abort = new AbortController();

    const clearPingTimers = () => {
      window.clearInterval(pingInterval);
      pingInterval = undefined;
      for (const timer of burstTimers) window.clearTimeout(timer);
      burstTimers = [];
    };

    const scheduleConnect = (delayMs: number) => {
      window.clearTimeout(reconnectTimer);
      reconnectPending = true;
      reconnectTimer = window.setTimeout(() => {
        reconnectPending = false;
        void connectWithPreflight();
      }, delayMs);
    };

    const closeSocket = () => {
      clearPingTimers();
      setSocketOpen(false);
      setSnapshotReady(false);
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws) {
        // Closed on purpose: it must not schedule a reconnect or clear the next socket's timers.
        ws.onclose = null;
        ws.onmessage = null;
      }
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        try {
          ws.close();
        } catch {
          // Ignore close errors.
        }
      }
    };

    const sendPing = (ws: WebSocket) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const now = Date.now();
      const msg: RoomClientMessage = { v: 1, type: "ping", client_ms: now };
      try {
        ws.send(JSON.stringify(msg));
        lastPingAtMs = now;
        watchdog.notePing(now);
      } catch {
        // Ignore transient write failures.
      }
    };

    /**
     * Gives up on a socket that looks open but delivers nothing (Wi-Fi switch, a
     * sleeping phone): the browser can take minutes to notice on its own.
     */
    const dropDeadSocket = () => {
      const ws = wsRef.current;
      if (!ws || cancelled || terminal) return;
      closeSocket();
      watchdog.reset();
      setReconnecting(true);
      scheduleConnect(0);
    };

    const reportVisibility = () => {
      if (myConnectionIdRef.current !== null) {
        sendFrame({ v: 1, type: "playback.client", active: !document.hidden });
      }
    };
    /** Check the socket on return instead of waiting for the next ping. */
    const wakeUp = () => {
      if (cancelled || terminal || document.hidden) return;
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        if (Date.now() - lastPingAtMs >= WAKE_PING_MIN_GAP_MS) sendPing(ws);
        return;
      }
      if (!ws && reconnectPending) {
        // Skip the rest of the back-off: the network is likely back.
        scheduleConnect(0);
      }
    };

    const watchdogTimer = window.setInterval(() => {
      if (cancelled) return;
      if (watchdog.isDead(Date.now())) dropDeadSocket();
      handBackChat(pendingChatRef.current.takeExpired(Date.now()));
    }, WATCHDOG_TICK_MS);
    document.addEventListener("visibilitychange", reportVisibility);
    document.addEventListener("visibilitychange", wakeUp);
    window.addEventListener("online", wakeUp);
    window.addEventListener("pageshow", wakeUp);

    const applySnapshot = (next: RoomSnapshot) => {
      clockEstimatorRef.current.seedFromServerTime(next.server_ms, Date.now());
      const prevAuth = syncControllerRef.current.getAuthoritative();
      const playbackChanged =
        !hasAppliedSnapshot ||
        next.playback.seq > syncControllerRef.current.getLastAppliedSeq() ||
        next.playback.media_id !== prevAuth?.media_id;
      hasAppliedSnapshot = true;

      if (playbackChanged) {
        syncControllerRef.current.reset(next.playback);
        setPlayback(next.playback);
        setLastSyncReason("snapshot");
        setLastSyncActorId(null);
        setLastSyncFromMe(false);
      }
      hostUserIdRef.current = next.room.host_user_id;
      myConnectionIdRef.current = next.connection_id ?? null;
      reportVisibility();
      setMyConnectionId(next.connection_id ?? null);
      setLeaderConnectionId(next.leader_connection_id ?? null);
      if (
        serverStartedMs !== null &&
        next.server_started_ms !== undefined &&
        next.server_started_ms !== serverStartedMs
      ) {
        notify("The server restarted. You're back in sync.", "Máy chủ đã khởi động lại. Phim đã được đồng bộ.");
      }
      if (next.server_started_ms !== undefined) serverStartedMs = next.server_started_ms;
      // Lines sent on the old socket that never made it into the room's history were lost.
      const me = currentUserIdRef.current;
      for (const message of next.messages) {
        if (message.user_id === me) pendingChatRef.current.confirmed(message.text);
      }
      handBackChat(pendingChatRef.current.takeAll());
      setSnapshot(next);
      setRoom(next.room);
      setSelfVoiceResume(next.self_voice_resume ?? null);
      membersRef.current = next.members;
      setMembers(next.members);
      setPendingRequests(next.pending_requests);
      setMessages(next.messages.slice(-MAX_CHAT_MESSAGES));
      setWaitingRoomName(next.room.name);
      setStatus("admitted");
      setSnapshotReady(true);
      setErrorMessage(null);
      setReconnecting(false);
    };

    const openSocket = () => {
      if (cancelled || terminal) return;
      closeSocket();
      watchdog.reset();
      hasAppliedSnapshot = false;
      const url = buildRoomWsUrl(roomId);
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled || wsRef.current !== ws) {
          ws.close();
          return;
        }
        attempt = 0;
        setSocketOpen(true);
        setReconnecting(false);
        // 3 rapid NTP probes immediately lock in the minimum-RTT clock offset.
        burstTimers = PING_BURST_DELAYS_MS.map((delay) =>
          window.setTimeout(() => sendPing(ws), delay),
        );
        pingInterval = window.setInterval(() => sendPing(ws), PING_INTERVAL_MS);
      };

      ws.onmessage = (event) => {
        if (cancelled || wsRef.current !== ws || typeof event.data !== "string") return;
        // Any frame proves the socket is alive.
        watchdog.notePong();
        let parsed: RoomServerEvent;
        try {
          parsed = JSON.parse(event.data) as RoomServerEvent;
        } catch {
          return;
        }

        switch (parsed.type) {
          case "pong": {
            clockEstimatorRef.current.recordSample(parsed.client_ms, parsed.server_ms, Date.now());
            const rtt = clockEstimatorRef.current.rttMs();
            if (rtt !== null) setRttMs(Math.round(rtt));
            break;
          }
          case "room.waiting": {
            setWaitingRoomName(parsed.room_name);
            setHostOnlineWhileWaiting(parsed.host_online ?? null);
            setStatus("waiting");
            setReconnecting(false);
            break;
          }
          case "room.snapshot": {
            applySnapshot(parsed.snapshot);
            break;
          }
          case "room.admitted": {
            applySnapshot(parsed.snapshot);
            notify("Host admitted you to the room", "Chủ phòng đã duyệt yêu cầu của bạn.");
            break;
          }
          case "room.declined": {
            terminal = true;
            setSelfVoiceResume(null);
            setStatus("declined");
            setReconnecting(false);
            closeSocket();
            break;
          }
          case "room.kicked": {
            terminal = true;
            setSelfVoiceResume(null);
            setStatus("kicked");
            setReconnecting(false);
            closeSocket();
            break;
          }
          case "room.closed": {
            terminal = true;
            setSelfVoiceResume(null);
            setStatus("closed");
            setReconnecting(false);
            closeSocket();
            break;
          }
          case "playback.sync": {
            if (parsed.playback.seq < syncControllerRef.current.getLastAppliedSeq()) break;
            clockEstimatorRef.current.seedFromServerTime(parsed.server_ms, Date.now());
            setLastSyncActorId(parsed.actor_user_id);
            setLastSyncReason(parsed.reason);
            setLastSyncFromMe(
              isOwnEcho(
                parsed.actor_connection_id,
                myConnectionIdRef.current,
                parsed.actor_user_id,
                currentUserIdRef.current,
              ),
            );
            if (parsed.leader_connection_id !== undefined) setLeaderConnectionId(parsed.leader_connection_id);
            setPlayback(parsed.playback);
            setRoom((prev) =>
              prev
                ? {
                    ...prev,
                    media_id: parsed.playback.media_id,
                    paused: parsed.playback.paused,
                    position_secs: parsed.playback.position_secs,
                  }
                : prev,
            );
            if (parsed.actor_user_id !== currentUserIdRef.current && parsed.reason !== "heartbeat") {
              if (parsed.reason === "play" && !parsed.playback.preparing) notify(`${parsed.actor_name} resumed playback`, `${parsed.actor_name} đã phát tiếp`);
              else if (parsed.reason === "pause") notify(`${parsed.actor_name} paused playback`, `${parsed.actor_name} đã tạm dừng`);
              else if (parsed.reason === "seek") {
                notify(`${parsed.actor_name} jumped to ${formatClock(parsed.playback.position_secs)}`, `${parsed.actor_name} đã tua đến ${formatClock(parsed.playback.position_secs)}`);
              } else if (parsed.reason === "media") {
                if (parsed.playback.media_id) {
                  notify(`${parsed.actor_name} switched the title`, `${parsed.actor_name} đã đổi phim`);
                } else {
                  notify(`${parsed.actor_name} put the room on standby`, `${parsed.actor_name} đã đưa phòng về chế độ chờ`);
                }
              }
            }
            break;
          }
          case "presence.update": {
            if (parsed.leader_connection_id !== undefined) setLeaderConnectionId(parsed.leader_connection_id);
            const prevIds = new Set(membersRef.current.map((m) => m.user_id));
            const hostBefore = membersRef.current.find((m) => m.is_host);
            const hostNow = parsed.members.find((m) => m.is_host);
            if (hostBefore && !hostNow) notify(`${hostBefore.username} disconnected`, `${hostBefore.username} đã mất kết nối`);
            if (hasAppliedSnapshot && onMemberJoinedRef.current) {
              for (const member of parsed.members) {
                if (!prevIds.has(member.user_id) && member.user_id !== currentUserIdRef.current) {
                  onMemberJoinedRef.current(member);
                }
              }
            }
            membersRef.current = parsed.members;
            setMembers(parsed.members);
            setRoom((prev) => (prev ? { ...prev, viewer_count: parsed.members.length } : prev));
            break;
          }
          case "request.added": {
            setPendingRequests((prev) => {
              if (prev.some((r) => r.user_id === parsed.request.user_id)) return prev;
              return [...prev, parsed.request];
            });
            if (onJoinRequestRef.current) {
              onJoinRequestRef.current(parsed.request);
            } else {
              notify(`${parsed.request.username} is knocking to join`, `${parsed.request.username} xin vào phòng`);
            }
            break;
          }
          case "request.resolved": {
            setPendingRequests((prev) => prev.filter((r) => r.user_id !== parsed.user_id));
            break;
          }
          case "settings.updated": {
            const nextMembers = membersRef.current.map((m) => ({
              ...m,
              is_host: m.user_id === parsed.host_user_id,
            }));
            const newHost = nextMembers.find((m) => m.user_id === parsed.host_user_id);
            const hostChanged = hostUserIdRef.current !== null && hostUserIdRef.current !== parsed.host_user_id;
            hostUserIdRef.current = parsed.host_user_id;
            if (hostChanged && newHost) {
              if (newHost.user_id === currentUserIdRef.current) {
                notify("You are now the host", "Bạn đã trở thành chủ phòng");
              } else {
                notify(`${newHost.username} is now the host`, `${newHost.username} là chủ phòng mới`);
              }
            }
            membersRef.current = nextMembers;
            setMembers(nextMembers);
            setRoom((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                name: parsed.name,
                visibility: parsed.visibility,
                require_approval: parsed.require_approval,
                allow_guest_control: parsed.allow_guest_control,
                allow_guest_mic: parsed.allow_guest_mic,
                host_user_id: parsed.host_user_id,
                host_name: newHost ? newHost.username : prev.host_name,
              };
            });
            break;
          }
          case "playback.pause_requested":
            notify(`${parsed.username} requested a pause`, `${parsed.username} muốn tạm dừng phim`);
            break;
          case "chat.message": {
            if (parsed.message.user_id === currentUserIdRef.current) {
              pendingChatRef.current.confirmed(parsed.message.text);
            }
            if (!liveMessageAtRef.current.has(parsed.message.id)) {
              liveMessageAtRef.current.set(parsed.message.id, Date.now());
            }
            setMessages((prev) => {
              if (prev.some((m) => m.id === parsed.message.id)) return prev;
              return [...prev, parsed.message].slice(-MAX_CHAT_MESSAGES);
            });
            break;
          }
          case "reaction.burst": {
            reactionSeqRef.current += 1;
            const rid = `rx-${Date.now()}-${reactionSeqRef.current}`;
            const leftPct = 14 + ((reactionSeqRef.current * 29 + parsed.user_id * 17) % 72);
            const item: FloatingReaction = {
              id: rid,
              userId: parsed.user_id,
              username: parsed.username,
              emoji: parsed.emoji,
              leftPct,
            };
            setReactions((prev) => [...prev.slice(-19), item]);
            const timer = window.setTimeout(() => {
              reactionTimersRef.current.delete(rid);
              setReactions((prev) => prev.filter((r) => r.id !== rid));
            }, REACTION_TTL_MS);
            reactionTimersRef.current.set(rid, timer);
            break;
          }
          case "voice.replaced": {
            setSelfVoiceResume(null);
            onVoiceReplacedRef.current?.();
            break;
          }
          case "voice.host_muted": {
            onVoiceHostMutedRef.current?.(parsed.muted);
            break;
          }
          case "voice.resume": {
            setSelfVoiceResume(parsed.voice);
            break;
          }
          case "voice.signal": {
            onVoiceSignalRef.current?.({
              from_user_id: parsed.from_user_id,
              to_user_id: parsed.to_user_id,
              kind: parsed.kind,
              payload: parsed.payload,
            });
            break;
          }
          case "error": {
            if (parsed.code === "room_closed" || parsed.code === "room_not_found") {
              terminal = true;
              setStatus("closed");
              setErrorMessage(parsed.message);
              closeSocket();
            } else if (parsed.code === "invite_required") {
              terminal = true;
              setStatus("needs_invite");
              setErrorMessage(parsed.message);
              closeSocket();
            } else if (parsed.code === "room_kicked") {
              terminal = true;
              setStatus("kicked");
              setErrorMessage(parsed.message);
              closeSocket();
            } else if (parsed.code === "room_declined") {
              terminal = true;
              setStatus("declined");
              setErrorMessage(parsed.message);
              closeSocket();
            } else {
              // Non-fatal command errors ("forbidden", "not_found", "rate_limited",
              // "invalid_input", "not_implemented", "pending_approval", etc.)
              notify(parsed.message, roomError(parsed, true));
            }
            break;
          }
        }
      };

      ws.onclose = (ev) => {
        clearPingTimers();
        if (wsRef.current === ws) wsRef.current = null;
        setSocketOpen(false);
        setSnapshotReady(false);
        if (cancelled || terminal) return;
        // Stop reconnecting on explicit server policy rejections.
        if (ev.code === 4003 || ev.code === 4403) {
          terminal = true;
          setStatus("needs_invite");
          return;
        }
        if (ev.code === 4004 || ev.code === 4010 || ev.code === 4404 || ev.code === 4410) {
          terminal = true;
          setStatus("closed");
          return;
        }
        const delay = RECONNECT_DELAYS_MS[Math.min(attempt, RECONNECT_DELAYS_MS.length - 1)]!;
        attempt += 1;
        setReconnecting(true);
        scheduleConnect(delay);
      };
    };

    const connectWithPreflight = async () => {
      if (cancelled || terminal) return;
      try {
        // Redeem invite codes via POST JSON body so the secret never appears in GET/WS query strings.
        if (pendingInvite) {
          const joined = await api.joinRoom(roomId, pendingInvite);
          if (cancelled || terminal) return;
          pendingInvite = undefined;
          if (joined.status === "pending") {
            setStatus("waiting");
          }
          const fetched = await api.getRoom(roomId, undefined, abort.signal);
          if (cancelled || terminal) return;
          setRoom(fetched);
          setWaitingRoomName(fetched.name);
          if (
            fetched.access_state === "needs_invite" ||
            fetched.access_state === "declined" ||
            fetched.access_state === "kicked" ||
            fetched.access_state === "closed"
          ) {
            terminal = true;
            setStatus(fetched.access_state);
            return;
          }
          if (fetched.access_state === "pending") {
            setStatus("waiting");
          }
          openSocket();
          return;
        }

        const fetched = await api.getRoom(roomId, undefined, abort.signal);
        if (cancelled || terminal) return;
        setRoom(fetched);
        setWaitingRoomName(fetched.name);

        if (
          fetched.access_state === "needs_invite" ||
          fetched.access_state === "declined" ||
          fetched.access_state === "kicked" ||
          fetched.access_state === "closed"
        ) {
          terminal = true;
          setStatus(fetched.access_state);
          return;
        }

        if (fetched.access_state === "can_join") {
          const joined = await api.joinRoom(roomId);
          if (cancelled || terminal) return;
          if (joined.status === "pending") {
            setStatus("waiting");
          }
        } else if (fetched.access_state === "pending") {
          setStatus("waiting");
        }

        openSocket();
      } catch (cause) {
        if (cancelled || abort.signal.aborted) return;
        if (cause instanceof ApiError) {
          if (cause.status === 404 || cause.status === 410) {
            terminal = true;
            setStatus("closed");
            setErrorMessage(cause.message);
            return;
          }
          if (cause.status === 403) {
            terminal = true;
            if (cause.code === "room_kicked") {
              setStatus("kicked");
            } else if (cause.code === "room_declined") {
              setStatus("declined");
            } else {
              setStatus("needs_invite");
            }
            setErrorMessage(cause.message);
            return;
          }
        }
        setErrorMessage(cause instanceof Error ? cause.message : String(cause));
        const delay = RECONNECT_DELAYS_MS[Math.min(attempt, RECONNECT_DELAYS_MS.length - 1)]!;
        attempt += 1;
        setReconnecting(true);
        scheduleConnect(delay);
      }
    };

    setStatus("connecting");
    setErrorMessage(null);
    setReconnecting(false);
    setSelfVoiceResume(null);
    clockEstimatorRef.current.reset();
    syncControllerRef.current.reset(null);
    void connectWithPreflight();

    return () => {
      cancelled = true;
      abort.abort();
      window.clearInterval(watchdogTimer);
      document.removeEventListener("visibilitychange", reportVisibility);
      document.removeEventListener("visibilitychange", wakeUp);
      window.removeEventListener("online", wakeUp);
      window.removeEventListener("pageshow", wakeUp);
      window.clearTimeout(reconnectTimer);
      window.clearTimeout(noticeTimerRef.current);
      for (const timer of reactionTimersRef.current.values()) window.clearTimeout(timer);
      reactionTimersRef.current.clear();
      closeSocket();
    };
  }, [roomId, effectiveInvite, pushNotice, handBackChat, sendFrame]);

  const sendReady = useCallback((state: RoomPlaybackState, ready: boolean, startupMs: number) => {
    return sendFrame({
      v: 1,
      type: "playback.ready",
      ready,
      seq: state.seq,
      media_id: state.media_id,
      rtt_ms: Math.round(Math.max(0, clockEstimatorRef.current.rttMs() ?? 100)),
      startup_ms: startupMs,
    });
  }, [sendFrame]);

  const sendPlay = useCallback(
    (positionSecs: number) => {
      sendFrame({ v: 1, type: "playback.play", position_secs: Math.max(0, positionSecs) });
    },
    [sendFrame],
  );

  const requestPause = useCallback(() => {
    if (!sendFrame({ v: 1, type: "playback.request_pause" })) {
      pushNotice(vi ? "Chưa gửi được yêu cầu tạm dừng" : "Couldn’t send pause request");
    }
  }, [sendFrame, pushNotice, vi]);

  const sendPause = useCallback(
    (positionSecs: number) => {
      sendFrame({ v: 1, type: "playback.pause", position_secs: Math.max(0, positionSecs) });
    },
    [sendFrame],
  );

  const sendSeek = useCallback(
    (positionSecs: number) => {
      sendFrame({ v: 1, type: "playback.seek", position_secs: Math.max(0, positionSecs) });
    },
    [sendFrame],
  );

  const sendHeartbeat = useCallback(
    ({ positionSecs, mediaId, seenSeq, durationSecs }: HostHeartbeat) => {
      sendFrame({
        v: 1,
        type: "playback.heartbeat",
        position_secs: Math.max(0, positionSecs),
        media_id: mediaId,
        seq: seenSeq,
        duration_secs:
          durationSecs !== undefined && Number.isFinite(durationSecs) && durationSecs > 0 ? durationSecs : undefined,
      });
    },
    [sendFrame],
  );

  /** This tab's video played to its end: the room stops there for everyone. */
  const sendEnded = useCallback(
    (mediaId: MediaId, positionSecs: number) => {
      sendFrame({ v: 1, type: "playback.ended", seq: syncControllerRef.current.getLastAppliedSeq(), media_id: mediaId, position_secs: Math.max(0, positionSecs) });
    },
    [sendFrame],
  );

  const sendChangeMedia = useCallback(
    (mediaId: MediaId, positionSecs = 0) => {
      sendFrame({ v: 1, type: "playback.media", media_id: mediaId, position_secs: Math.max(0, positionSecs) });
    },
    [sendFrame],
  );

  const sendChat = useCallback(
    (text: string): boolean => {
      const trimmed = text.trim();
      if (!trimmed) return false;
      const sent = sendFrame({ v: 1, type: "chat.send", text: trimmed });
      if (sent) pendingChatRef.current.sent(trimmed, Date.now());
      return sent;
    },
    [sendFrame],
  );

  const sendReaction = useCallback(
    (emoji: string) => {
      sendFrame({ v: 1, type: "reaction.send", emoji });
    },
    [sendFrame],
  );

  const sendVoiceSignal = useCallback(
    (toUserId: UserId, kind: string, payload: unknown) => {
      sendFrame({ v: 1, type: "voice.signal", to_user_id: toUserId, kind, payload });
    },
    [sendFrame],
  );

  const clearSelfVoiceResume = useCallback(() => {
    setSelfVoiceResume(null);
  }, []);

  const sendVoiceJoin = useCallback(
    (state: { muted: boolean; deafened: boolean; listen_only: boolean }): boolean => {
      const sent = sendFrame({
        v: 1,
        type: "voice.join",
        muted: state.muted,
        deafened: state.deafened,
        listen_only: state.listen_only,
      });
      if (sent) setSelfVoiceResume(null);
      return sent;
    },
    [sendFrame],
  );

  const sendVoiceLeave = useCallback((): boolean => {
    const sent = sendFrame({ v: 1, type: "voice.leave" });
    if (sent) setSelfVoiceResume(null);
    return sent;
  }, [sendFrame]);

  const sendVoiceState = useCallback(
    (state: { muted: boolean; deafened: boolean; listen_only: boolean }): boolean => {
      return sendFrame({
        v: 1,
        type: "voice.state",
        muted: state.muted,
        deafened: state.deafened,
        listen_only: state.listen_only,
      });
    },
    [sendFrame],
  );

  const sendVoiceHostMute = useCallback(
    (targetUserId: UserId, muted: boolean): boolean => {
      return sendFrame({
        v: 1,
        type: "voice.host_mute",
        target_user_id: targetUserId,
        muted,
      });
    },
    [sendFrame],
  );

  const updateSettings = useCallback(
    async (patch: UpdateRoomRequest): Promise<RoomView> => {
      const updated = await api.updateRoom(roomId, patch);
      setRoom(updated);
      return updated;
    },
    [roomId],
  );

  const isHost = Boolean(room && currentUserId != null && room.host_user_id === currentUserId);
  // A link guest (negative id, no account) never drives playback, whatever the room allows.
  const isLinkGuest = currentUserId != null && currentUserId < 0;
  const canControl = Boolean(isHost || (room?.allow_guest_control && !isLinkGuest));
  // A host open on two devices: only one of them (the leader) is the room's clock.
  const isSyncLeader =
    isHost && (leaderConnectionId === null || myConnectionId === null || leaderConnectionId === myConnectionId);
  const hostPresent = members.length === 0 || members.some((m) => m.is_host);
  const messageJustArrived = useCallback((id: number) => {
    const at = liveMessageAtRef.current.get(id);
    return at !== undefined && Date.now() - at < JUST_ARRIVED_MS;
  }, []);

  return {
    status,
    wsOpen: socketOpen && snapshotReady && status === "admitted",
    errorMessage,
    waitingRoomName,
    reconnecting,
    snapshot,
    room,
    setRoom,
    playback,
    lastSyncReason,
    lastSyncActorId,
    lastSyncFromMe,
    myConnectionId,
    hostOnlineWhileWaiting,
    hostPresent,
    unsentChat,
    selfVoiceResume,
    clearSelfVoiceResume,
    members,
    pendingRequests,
    messages,
    messageJustArrived,
    reactions,
    rttMs,
    syncStatus,
    setSyncStatus,
    isHost,
    isSyncLeader,
    canControl,
    lastNotice,
    pushNotice,
    syncController: syncControllerRef.current,
    clockEstimator: clockEstimatorRef.current,
    updateSettings,
    sendReady,
    sendPlay,
    sendPause,
    requestPause,
    sendSeek,
    sendHeartbeat,
    sendEnded,
    sendChangeMedia,
    sendChat,
    sendReaction,
    sendVoiceJoin,
    sendVoiceLeave,
    sendVoiceState,
    sendVoiceHostMute,
    sendVoiceSignal,
  };
}
