import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { toast } from "sonner";
import type { RoomParticipant, UserId } from "@/api";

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

interface PeerOverride {
  localVolume: number;
  localMuted: boolean;
  hostMuted?: boolean;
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
}

interface UseRoomVoiceOptions {
  members: RoomParticipant[];
  myId: UserId | null;
  isHost: boolean;
  isGuest: boolean;
  vi: boolean;
}

const DEFAULT_MIC_ID = "default";

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

/**
 * Frontend voice state & local microphone capture for Watch Rooms.
 * Merges server presence voice fields (`member.voice`) with local audio preferences
 * and prepares hooks for WebRTC signaling integration.
 */
export function useRoomVoice({
  members,
  myId,
  isHost,
  isGuest,
  vi,
}: UseRoomVoiceOptions): RoomVoiceController {
  const [joinState, setJoinState] = useState<VoiceJoinState>("idle");
  const [selfMuted, setSelfMuted] = useState(false);
  const [selfDeafened, setSelfDeafened] = useState(false);
  const [selfListenOnly, setSelfListenOnly] = useState(false);
  const [selfSpeaking, setSelfSpeaking] = useState(false);
  const [inputMode, setInputMode] = useState<VoiceInputMode>("vad");
  const [pttHolding, setPttHolding] = useState(false);
  const [voiceVolume, setVoiceVolume] = useState(100);
  const [autoDuck, setAutoDuck] = useState(true);
  const [allowGuestMic, setAllowGuestMic] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [micDeviceId, setMicDeviceId] = useState(DEFAULT_MIC_ID);
  const [availableMics, setAvailableMics] = useState<VoiceDeviceOption[]>([]);
  const [peerOverrides, setPeerOverrides] = useState<Record<number, PeerOverride>>({});

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const micLevelRef = useRef<number>(0);

  const selfHostMuted = !isHost && isGuest && !allowGuestMic;

  const stopCapture = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    micLevelRef.current = 0;
    setSelfSpeaking(false);
  }, []);

  useEffect(() => () => stopCapture(), [stopCapture]);

  const refreshDevices = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices
        .filter((d) => d.kind === "audioinput")
        .map((d, idx) => ({
          deviceId: d.deviceId || `mic-${idx}`,
          label: d.label || (vi ? `Micro ${idx + 1}` : `Microphone ${idx + 1}`),
        }));
      if (mics.length > 0) {
        setAvailableMics(mics);
        setMicDeviceId((cur) => (mics.some((m) => m.deviceId === cur) ? cur : mics[0]!.deviceId));
      }
    } catch {
      // Device enumeration unavailable in this browser context.
    }
  }, [vi]);

  const startCapture = useCallback(
    async (deviceId?: string): Promise<boolean> => {
      stopCapture();
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        return false;
      }
      try {
        const audioConstraint: MediaTrackConstraints | boolean =
          deviceId && deviceId !== DEFAULT_MIC_ID
            ? { deviceId: { ideal: deviceId }, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
            : { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
        const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint, video: false });
        streamRef.current = stream;

        const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.65;
          source.connect(analyser);

          const data = new Uint8Array(analyser.frequencyBinCount);
          let speakingState = false;
          let quietFrames = 0;

          const tick = () => {
            const track = streamRef.current?.getAudioTracks()[0];
            if (!track || !track.enabled) {
              micLevelRef.current = 0;
              if (speakingState) {
                speakingState = false;
                setSelfSpeaking(false);
              }
            } else {
              analyser.getByteFrequencyData(data);
              let sum = 0;
              for (let i = 0; i < data.length; i += 1) sum += data[i]!;
              const avg = sum / data.length;
              const pct = Math.min(100, Math.round((avg / 90) * 100));
              micLevelRef.current = pct;
              if (pct > 18) {
                quietFrames = 0;
                if (!speakingState) {
                  speakingState = true;
                  setSelfSpeaking(true);
                }
              } else if (speakingState) {
                quietFrames += 1;
                if (quietFrames > 14) {
                  speakingState = false;
                  setSelfSpeaking(false);
                }
              }
            }
            rafRef.current = window.requestAnimationFrame(tick);
          };
          rafRef.current = window.requestAnimationFrame(tick);
        }

        void refreshDevices();
        return true;
      } catch {
        return false;
      }
    },
    [refreshDevices, stopCapture],
  );

  // Keep MediaStream audio track enabled state synchronized with mute/PTT/deafen/host-mute.
  useEffect(() => {
    const stream = streamRef.current;
    if (!stream) return;
    const micBlocked = selfListenOnly || selfHostMuted || selfDeafened;
    const enabled = joinState === "joined" && !micBlocked && !selfMuted && (inputMode === "vad" || pttHolding);
    for (const track of stream.getAudioTracks()) {
      track.enabled = enabled;
    }
  }, [joinState, selfListenOnly, selfHostMuted, selfDeafened, selfMuted, inputMode, pttHolding]);

  const onJoin = useCallback(() => {
    if (joinState !== "idle") return;
    setJoinState("connecting");
    void (async () => {
      const wantMic = !(isGuest && !allowGuestMic);
      const gotMic = wantMic ? await startCapture(micDeviceId) : false;
      setJoinState("joined");
      setSelfDeafened(false);
      if (!wantMic) {
        setSelfListenOnly(false);
        setSelfMuted(true);
        toast(vi ? "Đã vào thoại (chỉ nghe)" : "Joined voice (listen only)");
      } else if (!gotMic) {
        setSelfListenOnly(true);
        setSelfMuted(true);
        toast(vi ? "Không có quyền micro · Đang chỉ nghe" : "No mic access · Listen only");
      } else {
        setSelfListenOnly(false);
        setSelfMuted(false);
      }
    })();
  }, [joinState, isGuest, allowGuestMic, startCapture, micDeviceId, vi]);

  const onLeave = useCallback(() => {
    stopCapture();
    setJoinState("idle");
    setSettingsOpen(false);
    setPttHolding(false);
    setSelfDeafened(false);
    setSelfListenOnly(false);
  }, [stopCapture]);

  const onToggleMic = useCallback(() => {
    if (selfListenOnly || selfHostMuted) return;
    if (selfDeafened) {
      setSelfDeafened(false);
      setSelfMuted(false);
      return;
    }
    setSelfMuted((m) => !m);
  }, [selfListenOnly, selfHostMuted, selfDeafened]);

  const onToggleDeafen = useCallback(() => {
    setSelfDeafened((d) => {
      const next = !d;
      if (next) setPttHolding(false);
      return next;
    });
  }, []);

  const onChangeMicDevice = useCallback(
    (deviceId: string) => {
      setMicDeviceId(deviceId);
      if (joinState === "joined" && !selfListenOnly && !selfHostMuted) {
        void startCapture(deviceId);
      }
    },
    [joinState, selfListenOnly, selfHostMuted, startCapture],
  );

  const onChangePeerVolume = useCallback((userId: UserId, vol: number) => {
    setPeerOverrides((prev) => {
      const cur = prev[userId] ?? { localVolume: 100, localMuted: false };
      return { ...prev, [userId]: { ...cur, localVolume: vol, localMuted: vol === 0 } };
    });
  }, []);

  const onTogglePeerLocalMute = useCallback((userId: UserId) => {
    setPeerOverrides((prev) => {
      const cur = prev[userId] ?? { localVolume: 100, localMuted: false };
      const nextMuted = !cur.localMuted;
      return {
        ...prev,
        [userId]: {
          ...cur,
          localMuted: nextMuted,
          localVolume: !nextMuted && cur.localVolume === 0 ? 100 : cur.localVolume,
        },
      };
    });
  }, []);

  const onToggleHostMutePeer = useCallback(
    (userId: UserId, username: string) => {
      setPeerOverrides((prev) => {
        const cur = prev[userId] ?? { localVolume: 100, localMuted: false };
        const nextHostMuted = !cur.hostMuted;
        toast(
          nextHostMuted
            ? vi
              ? `Đã tắt mic của ${username}`
              : `Muted ${username}`
            : vi
              ? `Đã mở lại quyền mic cho ${username}`
              : `Allowed ${username} to unmute`,
        );
        return { ...prev, [userId]: { ...cur, hostMuted: nextHostMuted } };
      });
    },
    [vi],
  );

  const onResetPeerVolumes = useCallback(() => {
    setPeerOverrides((prev) => {
      const next: Record<number, PeerOverride> = {};
      for (const [k, v] of Object.entries(prev)) {
        next[Number(k)] = { ...v, localVolume: 100, localMuted: false };
      }
      return next;
    });
  }, []);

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
        !selfDeafened
      ) {
        e.preventDefault();
        e.stopPropagation();
        setPttHolding(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space" && inputMode === "ptt") {
        setPttHolding(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    window.addEventListener("keyup", onKeyUp, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true });
      window.removeEventListener("keyup", onKeyUp, { capture: true });
    };
  }, [joinState, inputMode, selfListenOnly, selfHostMuted, selfDeafened, onToggleMic]);

  const peers = useMemo(() => {
    const map: Record<number, VoicePeerState> = {};
    for (const m of members) {
      if (m.user_id === myId) {
        map[m.user_id] = {
          joined: joinState === "joined",
          muted: selfMuted || selfDeafened || selfListenOnly || selfHostMuted,
          listenOnly: selfListenOnly,
          hostMuted: selfHostMuted,
          speaking: selfSpeaking && !selfMuted && !selfDeafened && !selfListenOnly && !selfHostMuted,
          localVolume: 100,
          localMuted: false,
        };
      } else {
        const ov = peerOverrides[m.user_id];
        map[m.user_id] = {
          joined: Boolean(m.voice?.joined),
          muted: Boolean(m.voice?.muted) || Boolean(ov?.hostMuted),
          hostMuted: Boolean(ov?.hostMuted),
          speaking: false,
          localVolume: ov?.localVolume ?? 100,
          localMuted: ov?.localMuted ?? false,
        };
      }
    }
    return map;
  }, [members, myId, joinState, selfMuted, selfDeafened, selfListenOnly, selfHostMuted, selfSpeaking, peerOverrides]);

  return {
    joinState,
    selfMuted,
    selfDeafened,
    selfListenOnly,
    selfHostMuted,
    selfSpeaking,
    inputMode,
    pttHolding,
    voiceVolume,
    autoDuck,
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
    onToggleSettings: useCallback(() => setSettingsOpen((v) => !v), []),
    onSetSettingsOpen: setSettingsOpen,
    onChangeVoiceVolume: setVoiceVolume,
    onToggleAutoDuck: useCallback(() => setAutoDuck((v) => !v), []),
    onChangeInputMode: useCallback((mode: VoiceInputMode) => {
      setInputMode(mode);
      setPttHolding(false);
    }, []),
    onChangeMicDevice,
    onChangePeerVolume,
    onTogglePeerLocalMute,
    onToggleHostMutePeer,
    onResetPeerVolumes,
    onSetAllowGuestMic: setAllowGuestMic,
    onPttDown: useCallback(() => setPttHolding(true), []),
    onPttUp: useCallback(() => setPttHolding(false), []),
  };
}
