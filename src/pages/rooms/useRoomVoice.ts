import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { toast } from "sonner";
import { ApiError, api, type RoomParticipant, type UserId, type VoiceParticipantState } from "@/api";
import { roomError } from "./roomHelpers";
import {
  VoiceAudioGraph,
  computeDuckedVolume,
  detectIOSDevice,
  initialAutoDuckState,
  stepAutoDuck,
  type AutoDuckState,
} from "./voiceAudioGraph";
import {
  VoiceLivekitSession,
  decideVoiceResume,
  decideWsReadyAction,
  nextPendingIntentOnJoinSend,
  nextPendingIntentOnLeaveSend,
  nextPendingIntentOnStateSend,
  type MicFailureReason,
  type PendingVoiceIntent,
  type WireVoiceState,
} from "./voiceLivekit";
import {
  gainToPct,
  pctToGain,
  readPeerVoicePrefs,
  readVoicePrefs,
  resetPeerVoicePrefs,
  writePeerVoicePref,
  writeVoicePrefs,
  type PeerVoicePref,
} from "./voicePrefs";

export type VoiceJoinState = "idle" | "connecting" | "joined";
export type VoiceInputMode = "vad" | "ptt";

export interface VoiceDeviceOption {
  deviceId: string;
  label: string;
}

export interface VoicePeerState {
  joined: boolean;
  muted: boolean;
  listenOnly?: boolean;
  hostMuted?: boolean;
  speaking?: boolean;
  localVolume: number;
  localMuted: boolean;
}

export interface RoomVoiceController {
  joinState: VoiceJoinState;
  selfMuted: boolean;
  selfDeafened: boolean;
  selfListenOnly: boolean;
  selfHostMuted: boolean;
  selfSpeaking: boolean;
  inputMode: VoiceInputMode;
  pttHolding: boolean;
  voiceVolume: number;
  autoDuck: boolean;
  autoDuckSupported: boolean;
  playbackBlocked: boolean;
  micDeviceId: string;
  availableMics: VoiceDeviceOption[];
  allowGuestMic: boolean;
  settingsOpen: boolean;
  peers: Record<number, VoicePeerState>;
  micLevelRef: RefObject<number>;
  onJoin: () => void;
  onLeave: () => void;
  onToggleMic: () => void;
  onToggleDeafen: () => void;
  onUnlockPlaybackAudio: () => void;
  onToggleSettings: () => void;
  onSetSettingsOpen: (open: boolean) => void;
  onChangeVoiceVolume: (vol: number) => void;
  onToggleAutoDuck: () => void;
  onChangeInputMode: (mode: VoiceInputMode) => void;
  onChangeMicDevice: (deviceId: string) => void;
  onChangePeerVolume: (userId: UserId, vol: number) => void;
  onTogglePeerLocalMute: (userId: UserId) => void;
  onToggleHostMutePeer: (userId: UserId, username: string) => void;
  onResetPeerVolumes: () => void;
  onSetAllowGuestMic: (allowed: boolean) => void;
  onPttDown: () => void;
  onPttUp: () => void;
  handleServerVoiceReplaced: () => void;
  handleServerVoiceHostMuted: (muted: boolean) => void;
}

interface UseRoomVoiceOptions {
  roomId: string;
  members: RoomParticipant[];
  myId: UserId | null;
  isHost: boolean;
  isGuest: boolean;
  allowGuestMic?: boolean;
  roomConnected?: boolean;
  wsOpen?: boolean;
  selfVoiceResume?: VoiceParticipantState | null;
  clearSelfVoiceResume?: () => void;
  sendVoiceJoin?: (state: { muted: boolean; deafened: boolean; listen_only: boolean }) => boolean;
  sendVoiceLeave?: () => boolean;
  sendVoiceState?: (state: { muted: boolean; deafened: boolean; listen_only: boolean }) => boolean;
  sendVoiceHostMute?: (targetUserId: UserId, muted: boolean) => boolean;
  videoEl?: HTMLVideoElement | null;
  vi: boolean;
}

const DEFAULT_MIC_ID = "default";

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

function micFailureToast(reason: MicFailureReason | undefined, vi: boolean): string {
  switch (reason) {
    case "insecure":
      return vi
        ? "HTTP LAN chỉ hỗ trợ nghe · Hãy dùng HTTPS để bật micro"
        : "HTTP connection is listen-only · Use HTTPS to enable mic";
    case "denied":
      return vi ? "Không có quyền micro · Đang chỉ nghe" : "No mic access · Listen only";
    case "not_found":
      return vi ? "Không tìm thấy micro · Đang chỉ nghe" : "No microphone found · Listen only";
    default:
      return vi ? "Không bật được micro · Đang chỉ nghe" : "Could not open mic · Listen only";
  }
}

/**
 * Coordinates LiveKit SFU WebRTC audio, Web Audio mixing, auto-ducking,
 * tiered local/session volume preferences, and 15s refresh auto-rejoin.
 */
export function useRoomVoice({
  roomId,
  members,
  myId,
  isHost,
  isGuest,
  allowGuestMic: serverAllowGuestMic,
  roomConnected = false,
  wsOpen = roomConnected,
  selfVoiceResume = null,
  clearSelfVoiceResume,
  sendVoiceJoin,
  sendVoiceLeave,
  sendVoiceState,
  sendVoiceHostMute,
  videoEl = null,
  vi,
}: UseRoomVoiceOptions): RoomVoiceController {
  const initialPrefs = useRef(readVoicePrefs()).current;
  const isIOS = useMemo(() => detectIOSDevice(), []);

  const [joinState, setJoinState] = useState<VoiceJoinState>("idle");
  const [selfMuted, setSelfMuted] = useState(false);
  const [selfDeafened, setSelfDeafened] = useState(false);
  const [selfListenOnly, setSelfListenOnly] = useState(false);
  const [selfSpeaking, setSelfSpeaking] = useState(false);
  const [inputMode, setInputMode] = useState<VoiceInputMode>(initialPrefs.inputMode);
  const [pttHolding, setPttHolding] = useState(false);
  const [voiceVolume, setVoiceVolume] = useState(() => gainToPct(initialPrefs.volume));
  const [autoDuck, setAutoDuck] = useState(initialPrefs.autoDuck);
  const [localAllowGuestMic, setLocalAllowGuestMic] = useState(serverAllowGuestMic ?? true);
  const allowGuestMic = serverAllowGuestMic ?? localAllowGuestMic;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [micDeviceId, setMicDeviceId] = useState(initialPrefs.micDeviceId || DEFAULT_MIC_ID);
  const [availableMics, setAvailableMics] = useState<VoiceDeviceOption[]>([]);
  const [peerPrefs, setPeerPrefs] = useState<Record<number, PeerVoicePref>>({});
  // The voice server's list is late and leaves out quiet microphones, so it only
  // backs up what this device hears in the incoming voices.
  const [serverSpeakers, setServerSpeakers] = useState<Set<UserId>>(() => new Set());
  const [heardSpeakers, setHeardSpeakers] = useState<Set<UserId>>(() => new Set());
  const remoteSpeakers = useMemo(
    () => new Set([...serverSpeakers, ...heardSpeakers]),
    [serverSpeakers, heardSpeakers],
  );
  const [lkCanPublish, setLkCanPublish] = useState(true);
  const [lkCanPlayback, setLkCanPlayback] = useState(true);
  const [ctxRunning, setCtxRunning] = useState(true);

  const micLevelRef = useRef<number>(0);
  const audioGraphRef = useRef<VoiceAudioGraph | null>(null);
  if (!audioGraphRef.current) {
    audioGraphRef.current = new VoiceAudioGraph();
  }
  const sessionRef = useRef<VoiceLivekitSession | null>(null);
  const sessionEpochRef = useRef(0);
  const unexpectedReconnectTriedRef = useRef(false);
  const deviceListenOnlyRef = useRef(false);
  const joinInFlightRef = useRef(false);
  const pendingIntentRef = useRef<PendingVoiceIntent>(null);

  // Refs synced each render for async handlers & LiveKit event listeners without re-binding.
  const membersRef = useRef(members);
  membersRef.current = members;
  const myIdRef = useRef(myId);
  myIdRef.current = myId;
  const isHostRef = useRef(isHost);
  isHostRef.current = isHost;
  const isGuestRef = useRef(isGuest);
  isGuestRef.current = isGuest;
  const allowGuestMicRef = useRef(allowGuestMic);
  allowGuestMicRef.current = allowGuestMic;
  const roomIdRef = useRef(roomId);
  roomIdRef.current = roomId;
  const roomConnectedRef = useRef(roomConnected);
  roomConnectedRef.current = roomConnected;
  const wsOpenRef = useRef(wsOpen);
  wsOpenRef.current = wsOpen;
  const viRef = useRef(vi);
  viRef.current = vi;
  const joinStateRef = useRef(joinState);
  joinStateRef.current = joinState;
  const selfMutedRef = useRef(selfMuted);
  selfMutedRef.current = selfMuted;
  const selfDeafenedRef = useRef(selfDeafened);
  selfDeafenedRef.current = selfDeafened;
  const selfListenOnlyRef = useRef(selfListenOnly);
  selfListenOnlyRef.current = selfListenOnly;
  const inputModeRef = useRef(inputMode);
  inputModeRef.current = inputMode;
  const pttHoldingRef = useRef(pttHolding);
  pttHoldingRef.current = pttHolding;
  const micDeviceIdRef = useRef(micDeviceId);
  micDeviceIdRef.current = micDeviceId;
  const voiceVolumeRef = useRef(voiceVolume);
  voiceVolumeRef.current = voiceVolume;
  const autoDuckRef = useRef(autoDuck);
  autoDuckRef.current = autoDuck;
  const lkCanPublishRef = useRef(lkCanPublish);
  lkCanPublishRef.current = lkCanPublish;
  const peerPrefsRef = useRef(peerPrefs);
  peerPrefsRef.current = peerPrefs;

  const sendVoiceJoinRef = useRef(sendVoiceJoin);
  sendVoiceJoinRef.current = sendVoiceJoin;
  const sendVoiceLeaveRef = useRef(sendVoiceLeave);
  sendVoiceLeaveRef.current = sendVoiceLeave;
  const sendVoiceStateRef = useRef(sendVoiceState);
  sendVoiceStateRef.current = sendVoiceState;
  const sendVoiceHostMuteRef = useRef(sendVoiceHostMute);
  sendVoiceHostMuteRef.current = sendVoiceHostMute;
  const clearSelfVoiceResumeRef = useRef(clearSelfVoiceResume);
  clearSelfVoiceResumeRef.current = clearSelfVoiceResume;

  const setJoinStateSync = useCallback((next: VoiceJoinState) => {
    joinStateRef.current = next;
    setJoinState(next);
  }, []);
  const setSelfMutedSync = useCallback((next: boolean) => {
    selfMutedRef.current = next;
    setSelfMuted(next);
  }, []);
  const setSelfDeafenedSync = useCallback((next: boolean) => {
    selfDeafenedRef.current = next;
    setSelfDeafened(next);
  }, []);
  const setSelfListenOnlySync = useCallback((next: boolean) => {
    selfListenOnlyRef.current = next;
    setSelfListenOnly(next);
  }, []);
  const setPttHoldingSync = useCallback((next: boolean) => {
    pttHoldingRef.current = next;
    setPttHolding(next);
  }, []);
  const setInputModeSync = useCallback((next: VoiceInputMode) => {
    inputModeRef.current = next;
    setInputMode(next);
  }, []);

  const myMember = useMemo(
    () => (myId !== null ? members.find((m) => m.user_id === myId) : undefined),
    [members, myId],
  );
  const serverSelfHostMuted = Boolean(myMember?.voice?.host_muted);
  const guestMicBanned = !isHost && isGuest && !allowGuestMic;
  // Treat `!lkCanPublish && !guestMicBanned` as host mute so joining while already
  // host-muted immediately shows host-muted rather than locking the user into listen-only.
  const selfHostMuted = serverSelfHostMuted || (joinState === "joined" && !lkCanPublish && !guestMicBanned);
  const selfHostMutedRef = useRef(selfHostMuted);
  selfHostMutedRef.current = selfHostMuted;
  const guestMicBannedRef = useRef(guestMicBanned);
  guestMicBannedRef.current = guestMicBanned;

  const computeCurrentWireState = useCallback((): WireVoiceState => {
    const listenOnly = deviceListenOnlyRef.current || selfListenOnlyRef.current || guestMicBannedRef.current;
    const deafened = selfDeafenedRef.current;
    const muted =
      selfMutedRef.current ||
      deafened ||
      listenOnly ||
      selfHostMutedRef.current ||
      (inputModeRef.current === "ptt" && !pttHoldingRef.current);
    return {
      muted,
      deafened,
      listen_only: listenOnly,
    };
  }, []);

  const sendVoiceJoinOrQueue = useCallback((state: WireVoiceState) => {
    const sent = wsOpenRef.current ? (sendVoiceJoinRef.current?.(state) ?? false) : false;
    pendingIntentRef.current = nextPendingIntentOnJoinSend(pendingIntentRef.current, state, sent);
  }, []);

  const sendVoiceStateOrQueue = useCallback((state: WireVoiceState) => {
    const sent = wsOpenRef.current ? (sendVoiceStateRef.current?.(state) ?? false) : false;
    pendingIntentRef.current = nextPendingIntentOnStateSend(pendingIntentRef.current, state, sent);
  }, []);

  const sendVoiceLeaveOrQueue = useCallback(() => {
    const sent = wsOpenRef.current ? (sendVoiceLeaveRef.current?.() ?? false) : false;
    pendingIntentRef.current = nextPendingIntentOnLeaveSend(sent);
  }, []);

  // Persist global prefs whenever user settings change.
  const persistGlobalPrefs = useCallback(
    (overrides?: { volume?: number; autoDuck?: boolean; inputMode?: VoiceInputMode; micDeviceId?: string }) => {
      writeVoicePrefs({
        volume: overrides?.volume ?? pctToGain(voiceVolumeRef.current),
        autoDuck: overrides?.autoDuck ?? autoDuckRef.current,
        inputMode: overrides?.inputMode ?? inputModeRef.current,
        micDeviceId: overrides?.micDeviceId ?? micDeviceIdRef.current,
      });
    },
    [],
  );

  // Sync per-peer volume preferences with storage + Web Audio buses when entering a room.
  useEffect(() => {
    if (!roomId) {
      setPeerPrefs({});
      return;
    }
    const loaded = readPeerVoicePrefs(roomId);
    setPeerPrefs(loaded);
    const graph = audioGraphRef.current;
    if (graph) {
      for (const [uidStr, pref] of Object.entries(loaded)) {
        graph.setPeerOutput(Number(uidStr), pref.volume, pref.muted);
      }
    }
  }, [roomId]);

  // Keep AudioGraph master output synced with slider & deafen state.
  useEffect(() => {
    audioGraphRef.current?.setMasterOutput(pctToGain(voiceVolume), selfDeafened);
  }, [voiceVolume, selfDeafened]);

  // Track Web Audio AudioContext running/suspended/interrupted transitions for autoplay-unlock UI.
  useEffect(() => {
    const graph = audioGraphRef.current;
    if (!graph) return;
    graph.setPlaybackStateListener((running) => {
      setCtxRunning(running);
    });
    graph.setSpeakersListener(setHeardSpeakers);
    return () => {
      graph.setPlaybackStateListener(null);
      graph.setSpeakersListener(null);
    };
  }, []);

  const refreshDevices = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      // Ignore pre-permission empty-deviceId entries so saved real deviceIds are preserved.
      const mics = devices
        .filter((d) => d.kind === "audioinput" && d.deviceId.trim().length > 0)
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || (viRef.current ? `Micro ${idx + 1}` : `Microphone ${idx + 1}`),
        }));
      setAvailableMics(mics);
      if (mics.length > 0) {
        setMicDeviceId((cur) => {
          if (cur === DEFAULT_MIC_ID || mics.some((m) => m.deviceId === cur)) return cur;
          return mics[0]!.deviceId;
        });
      }
    } catch {
      // Device enumeration unavailable in restricted environments.
    }
  }, []);

  useEffect(() => {
    void refreshDevices();
    const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    if (!md?.addEventListener) return;
    const onDeviceChange = () => void refreshDevices();
    md.addEventListener("devicechange", onDeviceChange);
    return () => md.removeEventListener("devicechange", onDeviceChange);
  }, [refreshDevices]);

  const attachLocalMeter = useCallback((track: MediaStreamTrack | null) => {
    const graph = audioGraphRef.current;
    if (!graph) return;
    graph.attachLocalMicMeter(track, {
      micLevelRef,
      isMicActive: () =>
        joinStateRef.current === "joined" &&
        !selfMutedRef.current &&
        !selfDeafenedRef.current &&
        !selfListenOnlyRef.current &&
        !selfHostMutedRef.current &&
        !guestMicBannedRef.current &&
        (inputModeRef.current === "vad" || pttHoldingRef.current),
      onSpeakingChange: setSelfSpeaking,
    });
  }, []);

  const teardownLocalAudio = useCallback(async () => {
    const sess = sessionRef.current;
    sessionRef.current = null;
    if (sess) {
      await sess.disconnect();
    }
    audioGraphRef.current?.destroy();
    micLevelRef.current = 0;
    setSelfSpeaking(false);
    setServerSpeakers(new Set());
    setLkCanPublish(true);
    setLkCanPlayback(true);
    setCtxRunning(true);
    deviceListenOnlyRef.current = false;
  }, []);

  const connectSession = useCallback(
    async (
      epoch: number,
      targetRoomId: string,
      opts: {
        mode: "join" | "resume" | "reconnect";
        resumeState?: VoiceParticipantState;
      },
    ) => {
      if (joinInFlightRef.current) return;
      joinInFlightRef.current = true;
      setJoinStateSync("connecting");

      try {
        const grant = await api.roomVoiceToken(targetRoomId);
        if (epoch !== sessionEpochRef.current) return;

        const graph = audioGraphRef.current!;
        const sharedCtx = graph.ensureContext();
        setCtxRunning(graph.isPlaybackRunning());

        const me = membersRef.current.find((m) => m.user_id === myIdRef.current);
        const guestBlocked = !isHostRef.current && isGuestRef.current && !allowGuestMicRef.current;
        const curInputMode = inputModeRef.current;

        let startMuted: boolean;
        let canPublish: boolean;
        let targetDeafened = false;
        let isResumeAttempt = false;
        let resumeSelfMuted = false;

        if (opts.mode === "resume" && opts.resumeState) {
          const plan = decideVoiceResume({
            resume: opts.resumeState,
            serverCanPublish: grant.can_publish,
            myPresenceVoice: me?.voice,
            isHost: isHostRef.current,
            isGuest: isGuestRef.current,
            allowGuestMic: allowGuestMicRef.current,
            inputMode: curInputMode,
          });
          canPublish = plan.canPublish;
          targetDeafened = plan.deafened;
          startMuted = plan.startMuted;
          resumeSelfMuted = plan.selfMuted;
          isResumeAttempt = true;
        } else if (opts.mode === "reconnect") {
          canPublish = grant.can_publish && !guestBlocked && !selfHostMutedRef.current;
          targetDeafened = selfDeafenedRef.current;
          const wantMic =
            canPublish &&
            !deviceListenOnlyRef.current &&
            !selfListenOnlyRef.current &&
            !selfMutedRef.current &&
            !targetDeafened &&
            (curInputMode === "vad" || pttHoldingRef.current);
          startMuted = !wantMic;
          resumeSelfMuted = !wantMic;
        } else {
          canPublish = grant.can_publish && !guestBlocked;
          startMuted = !canPublish || curInputMode === "ptt";
        }

        const session = new VoiceLivekitSession({
          onRemoteTrackAdded: (userId, trackKey, mediaTrack) => {
            if (epoch !== sessionEpochRef.current) return;
            graph.addRemoteTrack(userId, trackKey, mediaTrack);
            setCtxRunning(graph.isPlaybackRunning());
          },
          onRemoteTrackRemoved: (trackKey) => {
            if (epoch !== sessionEpochRef.current) return;
            graph.removeRemoteTrack(trackKey);
            setCtxRunning(graph.isPlaybackRunning());
          },
          onActiveSpeakersChanged: (ids) => {
            if (epoch !== sessionEpochRef.current) return;
            setServerSpeakers(ids);
          },
          onAudioPlaybackChanged: (playing) => {
            if (epoch !== sessionEpochRef.current) return;
            setLkCanPlayback(playing);
          },
          onLocalPermissionsChanged: (nextCanPublish) => {
            if (epoch !== sessionEpochRef.current) return;
            lkCanPublishRef.current = nextCanPublish;
            setLkCanPublish(nextCanPublish);
            if (!nextCanPublish) {
              setPttHoldingSync(false);
              setSelfMutedSync(true);
              attachLocalMeter(null);
            }
          },
          onConnectionStateChange: () => {
            // LiveKit keeps connection alive internally while reconnecting media/ICE.
          },
          onDisconnected: (info) => {
            if (epoch !== sessionEpochRef.current) return;
            if (sessionRef.current === session) {
              sessionRef.current = null;
            }
            graph.destroy();
            micLevelRef.current = 0;
            setSelfSpeaking(false);
            setServerSpeakers(new Set());
            setSettingsOpen(false);
            setPttHoldingSync(false);

            if (info.replacedByAnotherTab) {
              pendingIntentRef.current = null;
              setJoinStateSync("idle");
              setSelfDeafenedSync(false);
              setSelfListenOnlySync(false);
              toast(
                viRef.current
                  ? "Kênh thoại đã chuyển sang tab khác"
                  : "Voice moved to another tab",
              );
              return;
            }

            if (info.removedByServer) {
              pendingIntentRef.current = null;
              setJoinStateSync("idle");
              setSelfDeafenedSync(false);
              setSelfListenOnlySync(false);
              return;
            }

            if (
              info.unexpected &&
              roomConnectedRef.current &&
              !unexpectedReconnectTriedRef.current
            ) {
              unexpectedReconnectTriedRef.current = true;
              const nextEpoch = (sessionEpochRef.current += 1);
              setJoinStateSync("idle");
              window.setTimeout(() => {
                if (nextEpoch !== sessionEpochRef.current || !roomConnectedRef.current) return;
                void connectSession(nextEpoch, targetRoomId, { mode: "reconnect" });
              }, 300);
              return;
            }

            if (roomConnectedRef.current) {
              sendVoiceLeaveOrQueue();
            }
            setJoinStateSync("idle");
            setSelfDeafenedSync(false);
            setSelfListenOnlySync(false);
            if (info.unexpected) {
              toast(
                viRef.current
                  ? "Mất kết nối kênh thoại"
                  : "Disconnected from voice chat",
              );
            }
          },
        });

        sessionRef.current = session;
        const result = await session.connect({
          url: grant.url,
          token: grant.token,
          canPublish,
          micDeviceId: micDeviceIdRef.current,
          startMuted,
          isResumeAttempt,
          audioContext: sharedCtx,
        });

        if (epoch !== sessionEpochRef.current) {
          if (sessionRef.current === session) {
            sessionRef.current = null;
          }
          await session.disconnect();
          return;
        }

        if (opts.mode !== "reconnect") {
          unexpectedReconnectTriedRef.current = false;
        }

        lkCanPublishRef.current = result.canPublish;
        setLkCanPublish(result.canPublish);
        setLkCanPlayback(result.canPlaybackAudio);
        setCtxRunning(graph.isPlaybackRunning());
        graph.setMasterOutput(pctToGain(voiceVolumeRef.current), targetDeafened);
        setSelfDeafenedSync(targetDeafened);
        setPttHoldingSync(false);

        let finalListenOnly = result.listenOnly || guestBlocked;
        let finalSelfMuted: boolean;

        if (opts.mode === "resume" && opts.resumeState) {
          if (!startMuted && result.canPublish && !result.micEnabled) {
            if (result.micFailureReason === "insecure" || result.micFailureReason === "not_found") {
              deviceListenOnlyRef.current = true;
              finalListenOnly = true;
              finalSelfMuted = true;
              toast(micFailureToast(result.micFailureReason, viRef.current));
            } else {
              // Safari/iOS may block getUserMedia on F5 auto-rejoin without a user gesture;
              // keep listenOnly = false so the user can tap Mic right away.
              deviceListenOnlyRef.current = false;
              finalListenOnly = guestBlocked;
              finalSelfMuted = true;
              toast(
                viRef.current
                  ? "Đã nối lại thoại — nhấn Mic để nói tiếp"
                  : "Reconnected to voice — tap Mic to speak",
              );
            }
          } else {
            deviceListenOnlyRef.current = Boolean(opts.resumeState.listen_only) && !guestBlocked;
            finalListenOnly = finalListenOnly || deviceListenOnlyRef.current;
            finalSelfMuted = resumeSelfMuted || finalListenOnly || !result.canPublish;
          }
        } else {
          const micHardwareBlocked =
            result.canPublish && !guestBlocked && !startMuted && !result.micEnabled;
          deviceListenOnlyRef.current =
            micHardwareBlocked || (opts.mode === "reconnect" && deviceListenOnlyRef.current);
          finalListenOnly = finalListenOnly || deviceListenOnlyRef.current;
          if (curInputMode === "ptt") {
            finalSelfMuted = finalListenOnly || !result.canPublish;
          } else {
            finalSelfMuted = startMuted || finalListenOnly || !result.canPublish || !result.micEnabled;
          }

          if (micHardwareBlocked) {
            toast(micFailureToast(result.micFailureReason, viRef.current));
          } else if (opts.mode === "join" && !result.canPublish) {
            toast(
              guestBlocked
                ? viRef.current
                  ? "Đã vào thoại (chỉ nghe)"
                  : "Joined voice (listen only)"
                : viRef.current
                  ? "Đã vào thoại (chủ phòng đang khóa mic)"
                  : "Joined voice (host muted)",
            );
          }
        }

        const wsMuted =
          finalSelfMuted ||
          targetDeafened ||
          finalListenOnly ||
          !result.canPublish ||
          curInputMode === "ptt";

        setSelfListenOnlySync(finalListenOnly);
        setSelfMutedSync(finalSelfMuted);
        setJoinStateSync("joined");
        attachLocalMeter(result.localTrack);
        void refreshDevices();

        sendVoiceJoinOrQueue({
          muted: wsMuted,
          deafened: targetDeafened,
          listen_only: finalListenOnly,
        });
      } catch (err) {
        if (epoch !== sessionEpochRef.current) return;
        await teardownLocalAudio();
        setJoinStateSync("idle");
        setSelfDeafenedSync(false);
        setSelfListenOnlySync(false);
        if (opts.mode === "reconnect" && roomConnectedRef.current) {
          sendVoiceLeaveOrQueue();
        }
        if (err instanceof ApiError && err.code === "voice_unavailable") {
          toast(
            viRef.current
              ? "Kênh thoại chưa được bật trên máy chủ."
              : "Voice chat is not enabled on this server.",
          );
        } else {
          toast(roomError(err, viRef.current));
        }
      } finally {
        if (epoch === sessionEpochRef.current) {
          joinInFlightRef.current = false;
        }
      }
    },
    [
      attachLocalMeter,
      refreshDevices,
      sendVoiceJoinOrQueue,
      sendVoiceLeaveOrQueue,
      setJoinStateSync,
      setPttHoldingSync,
      setSelfDeafenedSync,
      setSelfListenOnlySync,
      setSelfMutedSync,
      teardownLocalAudio,
    ],
  );

  // Flush queued voice intents on WS reconnect, suppress resume after pending leave,
  // re-bind voice_connection_id if LiveKit is already joined, or start F5 auto-rejoin.
  useEffect(() => {
    if (!roomId || !wsOpen) return;

    const decision = decideWsReadyAction({
      pending: pendingIntentRef.current,
      joinState,
      selfVoiceResume,
      currentWireState: computeCurrentWireState(),
    });

    switch (decision.action) {
      case "send_leave": {
        if (sendVoiceLeaveRef.current?.()) {
          pendingIntentRef.current = null;
        }
        if (selfVoiceResume) {
          clearSelfVoiceResumeRef.current?.();
        }
        break;
      }
      case "send_join": {
        if (sendVoiceJoinRef.current?.(decision.wireState)) {
          pendingIntentRef.current = null;
          if (selfVoiceResume) {
            clearSelfVoiceResumeRef.current?.();
          }
        }
        break;
      }
      case "send_state": {
        if (sendVoiceStateRef.current?.(decision.wireState)) {
          pendingIntentRef.current = null;
        }
        break;
      }
      case "start_resume": {
        if (joinInFlightRef.current || !selfVoiceResume) break;
        const resumeCopy = selfVoiceResume;
        clearSelfVoiceResumeRef.current?.();
        audioGraphRef.current?.ensureContext();
        setCtxRunning(audioGraphRef.current?.isPlaybackRunning() ?? true);
        const epoch = (sessionEpochRef.current += 1);
        void connectSession(epoch, roomId, { mode: "resume", resumeState: resumeCopy });
        break;
      }
      case "none":
        break;
    }
  }, [roomId, wsOpen, selfVoiceResume, joinState, computeCurrentWireState, connectSession]);

  // Reset voice connection whenever the room itself terminates (kick/close) or leaves admitted status.
  useEffect(() => {
    if (roomConnected) return;
    pendingIntentRef.current = null;
    if (joinStateRef.current === "idle" && !sessionRef.current) return;
    sessionEpochRef.current += 1;
    joinInFlightRef.current = false;
    void teardownLocalAudio();
    setJoinStateSync("idle");
    setSettingsOpen(false);
    setPttHoldingSync(false);
    setSelfDeafenedSync(false);
    setSelfListenOnlySync(false);
  }, [
    roomConnected,
    teardownLocalAudio,
    setJoinStateSync,
    setPttHoldingSync,
    setSelfDeafenedSync,
    setSelfListenOnlySync,
  ]);

  useEffect(() => {
    return () => {
      sessionEpochRef.current += 1;
      joinInFlightRef.current = false;
      pendingIntentRef.current = null;
      const sess = sessionRef.current;
      sessionRef.current = null;
      if (sess) {
        void sess.disconnect();
      }
      audioGraphRef.current?.destroy();
    };
  }, [roomId]);

  // Reconcile server-enforced host mutes & allow_guest_mic transitions while joined.
  useEffect(() => {
    if (joinState !== "joined") return;

    if (serverSelfHostMuted || guestMicBanned || !lkCanPublish) {
      setPttHoldingSync(false);
      setSelfMutedSync(true);
      if (guestMicBanned) {
        setSelfListenOnlySync(true);
      } else if (!deviceListenOnlyRef.current && selfListenOnlyRef.current) {
        setSelfListenOnlySync(false);
      }
      void sessionRef.current?.setMicEnabled(false).then(() => {
        attachLocalMeter(null);
      });
      return;
    }

    if (selfListenOnlyRef.current && !deviceListenOnlyRef.current && !guestMicBanned) {
      setSelfListenOnlySync(false);
      setSelfMutedSync(true);
      if (myMember?.voice?.joined && !myMember.voice.host_muted) {
        toast(
          viRef.current
            ? "Chủ phòng đã cho phép khách bật mic"
            : "Host allowed link guests to use mic",
        );
      }
    }
  }, [
    joinState,
    serverSelfHostMuted,
    guestMicBanned,
    lkCanPublish,
    myMember?.voice?.joined,
    myMember?.voice?.host_muted,
    attachLocalMeter,
    setPttHoldingSync,
    setSelfMutedSync,
    setSelfListenOnlySync,
  ]);

  // Keep local mic meter alive whenever a local track exists and state allows transmission.
  useEffect(() => {
    if (joinState !== "joined") {
      attachLocalMeter(null);
      return;
    }
    const track = sessionRef.current?.getLocalAudioTrack() ?? null;
    attachLocalMeter(track);
  }, [
    joinState,
    selfMuted,
    selfDeafened,
    selfListenOnly,
    selfHostMuted,
    guestMicBanned,
    inputMode,
    pttHolding,
    attachLocalMeter,
  ]);

  const playbackBlocked = joinState === "joined" && !(lkCanPlayback && ctxRunning);

  const onUnlockPlaybackAudio = useCallback(() => {
    const graph = audioGraphRef.current;
    if (graph) {
      graph.ensureContext();
      void graph.resumeContext().then((running) => {
        setCtxRunning(running);
      });
    }
    const sess = sessionRef.current;
    if (sess) {
      void sess.startAudio().then((playing) => {
        setLkCanPlayback(playing);
      });
    }
  }, []);

  // Any tap or click anywhere while playback is blocked unlocks Web Audio + LiveKit audio seamlessly.
  useEffect(() => {
    if (!playbackBlocked || typeof document === "undefined") return;
    const unlock = () => {
      onUnlockPlaybackAudio();
    };
    document.addEventListener("pointerdown", unlock, { capture: true });
    return () => document.removeEventListener("pointerdown", unlock, { capture: true });
  }, [playbackBlocked, onUnlockPlaybackAudio]);

  const onJoin = useCallback(() => {
    if (joinStateRef.current !== "idle" || joinInFlightRef.current) return;
    if (!roomIdRef.current || !roomConnectedRef.current) return;

    pendingIntentRef.current = null;
    // Must run synchronously inside click gesture so Safari opens AudioContext in "running".
    audioGraphRef.current?.ensureContext();
    setCtxRunning(audioGraphRef.current?.isPlaybackRunning() ?? true);

    const epoch = (sessionEpochRef.current += 1);
    void connectSession(epoch, roomIdRef.current, { mode: "join" });
  }, [connectSession]);

  const onLeave = useCallback(() => {
    sessionEpochRef.current += 1;
    joinInFlightRef.current = false;
    sendVoiceLeaveOrQueue();
    void teardownLocalAudio();
    setJoinStateSync("idle");
    setSettingsOpen(false);
    setPttHoldingSync(false);
    setSelfDeafenedSync(false);
    setSelfListenOnlySync(false);
  }, [
    sendVoiceLeaveOrQueue,
    teardownLocalAudio,
    setJoinStateSync,
    setPttHoldingSync,
    setSelfDeafenedSync,
    setSelfListenOnlySync,
  ]);

  const applyMicAndNotify = useCallback(
    async (opts: {
      nextMuted: boolean;
      nextDeafened: boolean;
      nextMode?: VoiceInputMode;
      nextPtt?: boolean;
    }) => {
      const sess = sessionRef.current;
      const mode = opts.nextMode ?? inputModeRef.current;
      const ptt = opts.nextPtt ?? pttHoldingRef.current;
      const blocked =
        deviceListenOnlyRef.current ||
        selfListenOnlyRef.current ||
        selfHostMutedRef.current ||
        guestMicBannedRef.current ||
        !lkCanPublishRef.current;
      const wantLiveTrack = !blocked && !opts.nextMuted && !opts.nextDeafened && (mode === "vad" || ptt);

      if (!sess || joinStateRef.current !== "joined") return;

      if (wantLiveTrack) {
        const res = await sess.setMicEnabled(true, { deviceId: micDeviceIdRef.current });
        if (!res.enabled) {
          deviceListenOnlyRef.current = true;
          setSelfListenOnlySync(true);
          setSelfMutedSync(true);
          setPttHoldingSync(false);
          attachLocalMeter(null);
          sendVoiceStateOrQueue({
            muted: true,
            deafened: opts.nextDeafened,
            listen_only: true,
          });
          toast(micFailureToast(res.reason, viRef.current));
          return;
        }
        deviceListenOnlyRef.current = false;
        attachLocalMeter(res.track);
        sendVoiceStateOrQueue({
          muted: false,
          deafened: opts.nextDeafened,
          listen_only: false,
        });
        return;
      }

      await sess.setMicEnabled(false);
      attachLocalMeter(sess.getLocalAudioTrack());
      sendVoiceStateOrQueue({
        muted: true,
        deafened: opts.nextDeafened,
        listen_only: selfListenOnlyRef.current || guestMicBannedRef.current,
      });
    },
    [attachLocalMeter, sendVoiceStateOrQueue, setPttHoldingSync, setSelfListenOnlySync, setSelfMutedSync],
  );

  const onToggleMic = useCallback(() => {
    if (
      selfListenOnlyRef.current ||
      selfHostMutedRef.current ||
      guestMicBannedRef.current ||
      !lkCanPublishRef.current
    ) {
      return;
    }
    if (selfDeafenedRef.current) {
      setSelfDeafenedSync(false);
      setSelfMutedSync(false);
      void applyMicAndNotify({ nextMuted: false, nextDeafened: false });
      return;
    }
    const nextMuted = !selfMutedRef.current;
    setSelfMutedSync(nextMuted);
    void applyMicAndNotify({ nextMuted, nextDeafened: false });
  }, [applyMicAndNotify, setSelfDeafenedSync, setSelfMutedSync]);

  const onToggleDeafen = useCallback(() => {
    const nextDeafened = !selfDeafenedRef.current;
    setSelfDeafenedSync(nextDeafened);
    if (nextDeafened) {
      setPttHoldingSync(false);
    }
    void applyMicAndNotify({
      nextMuted: selfMutedRef.current,
      nextDeafened,
      nextPtt: nextDeafened ? false : pttHoldingRef.current,
    });
  }, [applyMicAndNotify, setPttHoldingSync, setSelfDeafenedSync]);

  const onChangeVoiceVolume = useCallback(
    (vol: number) => {
      const clamped = Math.min(150, Math.max(0, Math.round(vol)));
      setVoiceVolume(clamped);
      persistGlobalPrefs({ volume: pctToGain(clamped) });
    },
    [persistGlobalPrefs],
  );

  const onToggleAutoDuck = useCallback(() => {
    setAutoDuck((cur) => {
      const next = !cur;
      persistGlobalPrefs({ autoDuck: next });
      return next;
    });
  }, [persistGlobalPrefs]);

  const onChangeInputMode = useCallback(
    (mode: VoiceInputMode) => {
      setInputModeSync(mode);
      setPttHoldingSync(false);
      const blocked =
        deviceListenOnlyRef.current ||
        selfListenOnlyRef.current ||
        selfHostMutedRef.current ||
        guestMicBannedRef.current ||
        selfDeafenedRef.current;
      // Switching to PTT lets Spacebar transmit cleanly even if Open Mic had been muted.
      if (mode === "ptt" && !blocked) {
        setSelfMutedSync(false);
      }
      persistGlobalPrefs({ inputMode: mode });
      if (joinStateRef.current === "joined") {
        void applyMicAndNotify({
          nextMuted: selfMutedRef.current,
          nextDeafened: selfDeafenedRef.current,
          nextMode: mode,
          nextPtt: false,
        });
      }
    },
    [applyMicAndNotify, persistGlobalPrefs, setInputModeSync, setPttHoldingSync, setSelfMutedSync],
  );

  const onChangeMicDevice = useCallback(
    (deviceId: string) => {
      setMicDeviceId(deviceId);
      persistGlobalPrefs({ micDeviceId: deviceId });
      if (
        joinStateRef.current === "joined" &&
        !selfListenOnlyRef.current &&
        !selfHostMutedRef.current &&
        !guestMicBannedRef.current
      ) {
        const sess = sessionRef.current;
        if (sess) {
          void sess.switchMic(deviceId).then((track) => {
            if (track) attachLocalMeter(track);
          });
        }
      }
    },
    [attachLocalMeter, persistGlobalPrefs],
  );

  const onPttDown = useCallback(() => {
    if (pttHoldingRef.current) return;
    if (
      joinStateRef.current !== "joined" ||
      selfListenOnlyRef.current ||
      selfHostMutedRef.current ||
      guestMicBannedRef.current ||
      !lkCanPublishRef.current ||
      selfDeafenedRef.current ||
      selfMutedRef.current
    ) {
      return;
    }
    setPttHoldingSync(true);
    void applyMicAndNotify({
      nextMuted: false,
      nextDeafened: false,
      nextMode: "ptt",
      nextPtt: true,
    });
  }, [applyMicAndNotify, setPttHoldingSync]);

  const onPttUp = useCallback(() => {
    if (!pttHoldingRef.current) return;
    setPttHoldingSync(false);
    if (joinStateRef.current === "joined") {
      void applyMicAndNotify({
        nextMuted: selfMutedRef.current,
        nextDeafened: selfDeafenedRef.current,
        nextMode: "ptt",
        nextPtt: false,
      });
    }
  }, [applyMicAndNotify, setPttHoldingSync]);

  const onChangePeerVolume = useCallback((userId: UserId, vol: number) => {
    const clampedPct = Math.min(150, Math.max(0, Math.round(vol)));
    const nextMuted = clampedPct === 0;
    const gain = pctToGain(clampedPct);
    const entry = roomIdRef.current
      ? writePeerVoicePref(userId, roomIdRef.current, { volume: gain, muted: nextMuted })
      : { volume: gain, muted: nextMuted, t: Date.now() };
    audioGraphRef.current?.setPeerOutput(userId, gain, nextMuted);
    setPeerPrefs((prev) => ({
      ...prev,
      [userId]: entry,
    }));
  }, []);

  const onTogglePeerLocalMute = useCallback((userId: UserId) => {
    const cur = peerPrefsRef.current[userId] ?? { volume: 1.0, muted: false, t: 0 };
    const nextMuted = !cur.muted;
    const nextGain = !nextMuted && cur.volume === 0 ? 1.0 : cur.volume;
    const entry = roomIdRef.current
      ? writePeerVoicePref(userId, roomIdRef.current, { volume: nextGain, muted: nextMuted })
      : { volume: nextGain, muted: nextMuted, t: Date.now() };
    audioGraphRef.current?.setPeerOutput(userId, nextGain, nextMuted);
    setPeerPrefs((prev) => ({
      ...prev,
      [userId]: entry,
    }));
  }, []);

  const onToggleHostMutePeer = useCallback((userId: UserId, username: string) => {
    const target = membersRef.current.find((m) => m.user_id === userId);
    const curHostMuted = Boolean(target?.voice?.host_muted);
    const nextHostMuted = !curHostMuted;
    if (!sendVoiceHostMuteRef.current?.(userId, nextHostMuted)) {
      toast(viRef.current ? "Không gửi được lệnh tắt mic" : "Could not send host mute");
      return;
    }
    toast(
      nextHostMuted
        ? viRef.current
          ? `Đã tắt mic của ${username}`
          : `Muted ${username}`
        : viRef.current
          ? `Đã mở lại quyền mic cho ${username}`
          : `Allowed ${username} to unmute`,
    );
  }, []);

  const onResetPeerVolumes = useCallback(() => {
    const ids = membersRef.current.map((m) => m.user_id);
    if (roomIdRef.current) {
      resetPeerVoicePrefs(roomIdRef.current, ids);
    }
    audioGraphRef.current?.resetPeerOutputs();
    setPeerPrefs({});
  }, []);

  const handleServerVoiceReplaced = useCallback(() => {
    if (joinStateRef.current === "idle" && !sessionRef.current) return;
    sessionEpochRef.current += 1;
    joinInFlightRef.current = false;
    pendingIntentRef.current = null;
    void teardownLocalAudio();
    setJoinStateSync("idle");
    setSettingsOpen(false);
    setPttHoldingSync(false);
    setSelfDeafenedSync(false);
    setSelfListenOnlySync(false);
    toast(
      viRef.current
        ? "Kênh thoại đã chuyển sang tab khác"
        : "Voice moved to another tab",
    );
  }, [teardownLocalAudio, setJoinStateSync, setPttHoldingSync, setSelfDeafenedSync, setSelfListenOnlySync]);

  const handleServerVoiceHostMuted = useCallback(
    (muted: boolean) => {
      if (muted) {
        setPttHoldingSync(false);
        setSelfMutedSync(true);
        void sessionRef.current?.setMicEnabled(false).then(() => {
          attachLocalMeter(sessionRef.current?.getLocalAudioTrack() ?? null);
        });
        toast(
          viRef.current
            ? "Chủ phòng đã tắt mic của bạn"
            : "Host muted your microphone",
        );
      } else {
        setSelfListenOnlySync(deviceListenOnlyRef.current || guestMicBannedRef.current);
        setSelfMutedSync(true);
        toast(
          viRef.current
            ? "Chủ phòng đã cho phép bạn bật lại mic"
            : "Host allowed you to unmute",
        );
      }
    },
    [attachLocalMeter, setPttHoldingSync, setSelfListenOnlySync, setSelfMutedSync],
  );

  // Keyboard shortcuts: Shift+M = toggle mic (avoids Player's M movie mute), Space = PTT when in PTT mode
  useEffect(() => {
    if (joinState !== "joined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      if ((e.key === "M" || e.key === "m") && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        onToggleMic();
        return;
      }
      if (
        e.code === "Space" &&
        inputMode === "ptt" &&
        !selfListenOnly &&
        !selfHostMuted &&
        !guestMicBanned &&
        !selfDeafened &&
        !selfMuted
      ) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) {
          onPttDown();
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space" && inputMode === "ptt") {
        onPttUp();
      }
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    window.addEventListener("keyup", onKeyUp, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true });
      window.removeEventListener("keyup", onKeyUp, { capture: true });
    };
  }, [
    joinState,
    inputMode,
    selfListenOnly,
    selfHostMuted,
    guestMicBanned,
    selfDeafened,
    selfMuted,
    onToggleMic,
    onPttDown,
    onPttUp,
  ]);

  // Auto-duck the movie <video> element (desktop/Android only; Safari iOS video.volume is read-only).
  const isAnyoneRemoteSpeaking = useMemo(() => {
    if (joinState !== "joined" || selfDeafened || voiceVolume <= 0) return false;
    for (const uid of remoteSpeakers) {
      if (uid === myId) continue;
      if (peerPrefs[uid]?.muted) continue;
      const member = members.find((m) => m.user_id === uid);
      if (!member?.voice?.joined || member.voice.muted || member.voice.host_muted || member.voice.listen_only) {
        continue;
      }
      return true;
    }
    return false;
  }, [joinState, selfDeafened, voiceVolume, remoteSpeakers, myId, peerPrefs, members]);

  const duckStateRef = useRef<AutoDuckState>(initialAutoDuckState());
  const restoredVideoVolRef = useRef<number | null>(null);
  const expectedDuckWriteRef = useRef<number | null>(null);
  const duckReleaseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!videoEl || isIOS) return;

    const clearDuckTimer = () => {
      if (duckReleaseTimerRef.current !== null) {
        window.clearTimeout(duckReleaseTimerRef.current);
        duckReleaseTimerRef.current = null;
      }
    };

    const writeVideoVolume = (next: number) => {
      const clamped = Math.min(1, Math.max(0, next));
      try {
        videoEl.volume = clamped;
        expectedDuckWriteRef.current = videoEl.volume;
      } catch {
        // Ignore read-only volume implementations.
      }
    };

    const restoreVolume = () => {
      clearDuckTimer();
      duckStateRef.current = initialAutoDuckState();
      if (restoredVideoVolRef.current !== null) {
        const restoreTo = restoredVideoVolRef.current;
        restoredVideoVolRef.current = null;
        writeVideoVolume(restoreTo);
      }
    };

    const onVideoVolumeChange = () => {
      const cur = videoEl.volume;
      if (expectedDuckWriteRef.current !== null && Math.abs(cur - expectedDuckWriteRef.current) < 0.001) {
        if (!duckStateRef.current.active) {
          expectedDuckWriteRef.current = null;
        }
        return;
      }
      expectedDuckWriteRef.current = null;
      restoredVideoVolRef.current = cur;
      if (duckStateRef.current.active) {
        writeVideoVolume(computeDuckedVolume(cur));
      }
    };

    videoEl.addEventListener("volumechange", onVideoVolumeChange);
    return () => {
      videoEl.removeEventListener("volumechange", onVideoVolumeChange);
      restoreVolume();
    };
  }, [videoEl, isIOS]);

  useEffect(() => {
    if (!videoEl || isIOS) return;
    const duckEnabled = joinState === "joined" && autoDuck;

    const applyDuckStep = () => {
      if (duckReleaseTimerRef.current !== null) {
        window.clearTimeout(duckReleaseTimerRef.current);
        duckReleaseTimerRef.current = null;
      }
      const next = stepAutoDuck(duckStateRef.current, {
        enabled: duckEnabled,
        anyoneSpeaking: isAnyoneRemoteSpeaking,
        nowMs: Date.now(),
      });
      const wasActive = duckStateRef.current.active;
      duckStateRef.current = next.state;

      if (!wasActive && next.state.active) {
        const orig = videoEl.volume;
        restoredVideoVolRef.current = orig;
        try {
          videoEl.volume = computeDuckedVolume(orig);
          expectedDuckWriteRef.current = videoEl.volume;
        } catch {
          // Ignore.
        }
      } else if (wasActive && !next.state.active && restoredVideoVolRef.current !== null) {
        const restoreTo = restoredVideoVolRef.current;
        restoredVideoVolRef.current = null;
        try {
          videoEl.volume = restoreTo;
          expectedDuckWriteRef.current = videoEl.volume;
        } catch {
          // Ignore.
        }
      }

      if (next.scheduleReleaseInMs !== null) {
        duckReleaseTimerRef.current = window.setTimeout(applyDuckStep, next.scheduleReleaseInMs);
      }
    };

    applyDuckStep();

    return () => {
      if (duckReleaseTimerRef.current !== null) {
        window.clearTimeout(duckReleaseTimerRef.current);
        duckReleaseTimerRef.current = null;
      }
    };
  }, [videoEl, isIOS, joinState, autoDuck, isAnyoneRemoteSpeaking]);

  const peers = useMemo(() => {
    const map: Record<number, VoicePeerState> = {};
    for (const m of members) {
      if (m.user_id === myId) {
        const effectivelyMuted =
          selfMuted ||
          selfDeafened ||
          selfListenOnly ||
          selfHostMuted ||
          guestMicBanned ||
          (inputMode === "ptt" && !pttHolding);
        map[m.user_id] = {
          joined: joinState === "joined",
          muted: effectivelyMuted,
          listenOnly: selfListenOnly || guestMicBanned,
          hostMuted: selfHostMuted,
          speaking: joinState === "joined" && selfSpeaking && !effectivelyMuted,
          localVolume: 100,
          localMuted: false,
        };
      } else {
        const pref = peerPrefs[m.user_id];
        const peerMuted = Boolean(m.voice?.muted || m.voice?.host_muted || m.voice?.deafened);
        const peerListenOnly = Boolean(m.voice?.listen_only);
        map[m.user_id] = {
          joined: Boolean(m.voice?.joined),
          muted: peerMuted,
          listenOnly: peerListenOnly,
          hostMuted: Boolean(m.voice?.host_muted),
          speaking: Boolean(
            m.voice?.joined &&
              remoteSpeakers.has(m.user_id) &&
              !peerMuted &&
              !peerListenOnly,
          ),
          localVolume: gainToPct(pref?.volume ?? 1.0),
          localMuted: Boolean(pref?.muted),
        };
      }
    }
    return map;
  }, [
    members,
    myId,
    joinState,
    selfMuted,
    selfDeafened,
    selfListenOnly,
    selfHostMuted,
    guestMicBanned,
    inputMode,
    pttHolding,
    selfSpeaking,
    peerPrefs,
    remoteSpeakers,
  ]);

  return {
    joinState,
    selfMuted,
    selfDeafened,
    selfListenOnly: selfListenOnly || guestMicBanned,
    selfHostMuted,
    selfSpeaking,
    inputMode,
    pttHolding,
    voiceVolume,
    autoDuck: !isIOS && autoDuck,
    autoDuckSupported: !isIOS,
    playbackBlocked,
    micDeviceId,
    availableMics,
    allowGuestMic,
    settingsOpen,
    peers,
    micLevelRef,
    onJoin,
    onLeave,
    onToggleMic,
    onToggleDeafen,
    onUnlockPlaybackAudio,
    onToggleSettings: useCallback(() => setSettingsOpen((v) => !v), []),
    onSetSettingsOpen: setSettingsOpen,
    onChangeVoiceVolume,
    onToggleAutoDuck,
    onChangeInputMode,
    onChangeMicDevice,
    onChangePeerVolume,
    onTogglePeerLocalMute,
    onToggleHostMutePeer,
    onResetPeerVolumes,
    onSetAllowGuestMic: setLocalAllowGuestMic,
    onPttDown,
    onPttUp,
    handleServerVoiceReplaced,
    handleServerVoiceHostMuted,
  };
}
