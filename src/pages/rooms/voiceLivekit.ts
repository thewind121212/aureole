/**
 * Lazy-loaded LiveKit SFU client adapter and pure voice session helpers.
 *
 * Keeps `livekit-client` behind dynamic `import()` so the main app bundle never pulls
 * WebRTC/LiveKit code until a user joins voice or auto-rejoins after a page refresh.
 */

import type {
  AudioCaptureOptions,
  DisconnectReason,
  LocalParticipant,
  Participant,
  RemoteParticipant,
  RemoteTrack,
  RemoteTrackPublication,
  Room,
  TrackPublishOptions,
} from "livekit-client";
import type { UserId, VoiceParticipantState } from "../../api/types.ts";

/** Target bitrate for voice channels: Opus mono speech @ 32 kbps (with DTX + RED). */
export const VOICE_PUBLISH_BITRATE = 32_000;

/** livekit.TrackSource.MICROPHONE protobuf enum value. */
const TRACK_SOURCE_MICROPHONE = 2;

export type MicFailureReason = "insecure" | "denied" | "not_found" | "failed";

export interface VoiceResumeDecision {
  canPublish: boolean;
  hostMuted: boolean;
  listenOnly: boolean;
  deafened: boolean;
  /** Leave LiveKit mic unpublished/muted on initial connect. */
  startMuted: boolean;
  /** Attempt publishing/enabling mic right after connecting. */
  tryEnableMic: boolean;
  /** Local `selfMuted` state to initialize UI with. */
  selfMuted: boolean;
}

export interface LiveKitConnectOptions {
  url: string;
  token: string;
  canPublish: boolean;
  micDeviceId: string;
  /** When true, connect without requesting `getUserMedia` / unmuting local mic. */
  startMuted: boolean;
  /** True during F5 auto-rejoin so blocked Safari `getUserMedia` stays mutable on click instead of locking listen-only. */
  isResumeAttempt?: boolean;
  /** Shared AudioContext created in the user gesture so LiveKit skips false Safari playback-blocked detection. */
  audioContext?: AudioContext | null;
}

export interface WireVoiceState {
  muted: boolean;
  deafened: boolean;
  listen_only: boolean;
}

export type PendingVoiceIntent =
  | { type: "join"; state: WireVoiceState }
  | { type: "state"; state: WireVoiceState }
  | { type: "leave" }
  | null;

export type WsReadyVoiceAction =
  | { action: "none" }
  | { action: "send_leave" }
  | { action: "send_join"; wireState: WireVoiceState }
  | { action: "send_state"; wireState: WireVoiceState }
  | { action: "start_resume" };

export interface SetMicResult {
  enabled: boolean;
  listenOnly: boolean;
  reason?: MicFailureReason;
  track: MediaStreamTrack | null;
}

export interface LiveKitConnectResult {
  canPublish: boolean;
  micEnabled: boolean;
  listenOnly: boolean;
  micFailureReason?: MicFailureReason;
  localTrack: MediaStreamTrack | null;
  canPlaybackAudio: boolean;
}

export interface LiveKitSessionCallbacks {
  onRemoteTrackAdded: (userId: UserId, trackKey: string, mediaTrack: MediaStreamTrack) => void;
  onRemoteTrackRemoved: (trackKey: string) => void;
  onActiveSpeakersChanged: (speakerIds: Set<UserId>) => void;
  onAudioPlaybackChanged: (canPlayback: boolean) => void;
  onLocalPermissionsChanged: (canPublish: boolean) => void;
  onConnectionStateChange: (state: "connected" | "reconnecting") => void;
  onDisconnected: (info: {
    unexpected: boolean;
    replacedByAnotherTab: boolean;
    removedByServer: boolean;
    reasonName: string;
  }) => void;
}

/**
 * Parses backend LiveKit participant identities (`"u:{user_id}"`) strictly into numeric `UserId`s.
 */
export function parseParticipantIdentity(identity: string): UserId | null {
  if (!identity.startsWith("u:")) return null;
  const suffix = identity.slice(2);
  if (!/^-?\d+$/.test(suffix)) return null;
  const parsed = Number(suffix);
  if (!Number.isSafeInteger(parsed)) return null;
  return Object.is(parsed, -0) ? 0 : parsed;
}

export function classifyMicError(
  error: unknown,
  env?: { isSecureContext?: boolean; hasMediaDevices?: boolean },
): MicFailureReason {
  if (env?.isSecureContext === false) return "insecure";

  const errObj = error as { name?: unknown; message?: unknown } | null;
  const name = typeof errObj?.name === "string" ? errObj.name : "";
  const message = typeof errObj?.message === "string" ? errObj.message.toLowerCase() : "";

  if (name === "SecurityError" || message.includes("secure context") || message.includes("only secure origins")) {
    return "insecure";
  }
  if (
    name === "NotAllowedError" ||
    name === "PermissionDeniedError" ||
    message.includes("permission denied") ||
    message.includes("not allowed")
  ) {
    return "denied";
  }
  if (
    name === "NotFoundError" ||
    name === "DevicesNotFoundError" ||
    name === "OverconstrainedError" ||
    message.includes("requested device not found") ||
    env?.hasMediaDevices === false
  ) {
    return "not_found";
  }
  return "failed";
}

export function decideVoiceResume(params: {
  resume: VoiceParticipantState;
  serverCanPublish: boolean;
  myPresenceVoice?: VoiceParticipantState | null;
  isHost: boolean;
  isGuest: boolean;
  allowGuestMic: boolean;
  inputMode: "vad" | "ptt";
}): VoiceResumeDecision {
  const hostMuted = Boolean(params.resume.host_muted || params.myPresenceVoice?.host_muted);
  const guestBlocked = !params.isHost && params.isGuest && !params.allowGuestMic;
  const canPublish = params.serverCanPublish && !hostMuted && !guestBlocked;
  // Match backend `VoiceParticipantState::joined_with`: host_muted mutes the participant
  // without converting them into listen-only.
  const listenOnly = Boolean(params.resume.listen_only) || guestBlocked;
  const deafened = Boolean(params.resume.deafened);

  if (params.inputMode === "ptt") {
    return {
      canPublish,
      hostMuted,
      listenOnly,
      deafened,
      startMuted: true,
      tryEnableMic: false,
      selfMuted: !canPublish || listenOnly || hostMuted,
    };
  }

  const startMuted = Boolean(params.resume.muted || deafened || listenOnly || hostMuted || !canPublish);
  return {
    canPublish,
    hostMuted,
    listenOnly,
    deafened,
    startMuted,
    tryEnableMic: !startMuted && canPublish,
    selfMuted: startMuted,
  };
}

export function nextPendingIntentOnJoinSend(
  _current: PendingVoiceIntent,
  state: WireVoiceState,
  sent: boolean,
): PendingVoiceIntent {
  return sent ? null : { type: "join", state };
}

export function nextPendingIntentOnStateSend(
  current: PendingVoiceIntent,
  state: WireVoiceState,
  sent: boolean,
): PendingVoiceIntent {
  if (sent) return null;
  if (current?.type === "leave") return current;
  if (current?.type === "join") return { type: "join", state };
  return { type: "state", state };
}

export function nextPendingIntentOnLeaveSend(sent: boolean): PendingVoiceIntent {
  return sent ? null : { type: "leave" };
}

export function decideWsReadyAction(params: {
  pending: PendingVoiceIntent;
  joinState: "idle" | "connecting" | "joined";
  selfVoiceResume: VoiceParticipantState | null;
  currentWireState: WireVoiceState;
}): WsReadyVoiceAction {
  if (params.pending?.type === "leave") {
    return { action: "send_leave" };
  }
  if (params.joinState === "joined") {
    if (params.pending?.type === "join" || params.selfVoiceResume !== null) {
      return { action: "send_join", wireState: params.currentWireState };
    }
    if (params.pending?.type === "state") {
      return { action: "send_state", wireState: params.currentWireState };
    }
    return { action: "none" };
  }
  if (params.joinState === "idle" && params.selfVoiceResume !== null) {
    return { action: "start_resume" };
  }
  return { action: "none" };
}

let livekitPromise: Promise<typeof import("livekit-client")> | null = null;

async function loadLiveKit(): Promise<typeof import("livekit-client")> {
  if (!livekitPromise) {
    livekitPromise = import("livekit-client").catch((err) => {
      livekitPromise = null;
      throw err;
    });
  }
  return livekitPromise;
}

function buildCaptureOptions(micDeviceId: string): AudioCaptureOptions {
  return {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    channelCount: 1,
    ...(micDeviceId && micDeviceId !== "default" ? { deviceId: { ideal: micDeviceId } } : {}),
  };
}

const PUBLISH_OPTIONS: TrackPublishOptions = {
  audioPreset: { maxBitrate: VOICE_PUBLISH_BITRATE, priority: "high" },
  dtx: true,
  red: true,
  forceStereo: false,
  stopMicTrackOnMute: false,
};

function trackKeyFor(participant: Participant, pub: RemoteTrackPublication, track: RemoteTrack): string {
  return pub.trackSid || track.sid || `${participant.identity}:${track.mediaStreamTrack.id}`;
}

function canPublishMicrophone(participant: LocalParticipant, fallback: boolean): boolean {
  const perms = participant.permissions;
  if (!perms) return fallback;
  if (!perms.canPublish) return false;
  return perms.canPublishSources.length === 0 || perms.canPublishSources.includes(TRACK_SOURCE_MICROPHONE);
}

export class VoiceLivekitSession {
  private room: Room | null = null;
  private lk: typeof import("livekit-client") | null = null;
  private callbacks: LiveKitSessionCallbacks;
  private canPublishFlag = true;
  private currentDeviceId = "default";
  private clientInitiatedDisconnect = false;
  private hasConnected = false;
  private publishedTrackKeys = new Map<string, string[]>();

  constructor(callbacks: LiveKitSessionCallbacks) {
    this.callbacks = callbacks;
  }

  get canPublish(): boolean {
    return this.canPublishFlag;
  }

  get canPlaybackAudio(): boolean {
    return this.room ? this.room.canPlaybackAudio : true;
  }

  getLocalAudioTrack(): MediaStreamTrack | null {
    if (!this.room || !this.lk) return null;
    const pub = this.room.localParticipant.getTrackPublication(this.lk.Track.Source.Microphone);
    return pub?.track?.mediaStreamTrack ?? null;
  }

  async connect(opts: LiveKitConnectOptions): Promise<LiveKitConnectResult> {
    await this.disconnect();

    const lk = await loadLiveKit();
    this.lk = lk;
    this.canPublishFlag = opts.canPublish;
    this.currentDeviceId = opts.micDeviceId || "default";
    this.clientInitiatedDisconnect = false;
    this.hasConnected = false;
    this.publishedTrackKeys.clear();

    const room = new lk.Room({
      adaptiveStream: false,
      dynacast: false,
      stopLocalTrackOnUnpublish: true,
      webAudioMix: opts.audioContext ? { audioContext: opts.audioContext } : false,
      // Disconnecting on unload can send `voice.leave` during a refresh, which cancels auto-rejoin.
      // The server removes anyone who does not come back within its reconnect window.
      disconnectOnPageLeave: false,
      audioCaptureDefaults: buildCaptureOptions(this.currentDeviceId),
      publishDefaults: PUBLISH_OPTIONS,
    });
    this.room = room;

    const registerRemoteAudio = (
      track: RemoteTrack,
      pub: RemoteTrackPublication,
      participant: RemoteParticipant,
    ) => {
      if (track.kind !== lk.Track.Kind.Audio) return;
      const userId = parseParticipantIdentity(participant.identity);
      if (userId === null) return;
      const key = trackKeyFor(participant, pub, track);
      const list = this.publishedTrackKeys.get(participant.identity) ?? [];
      if (!list.includes(key)) {
        list.push(key);
        this.publishedTrackKeys.set(participant.identity, list);
      }
      this.callbacks.onRemoteTrackAdded(userId, key, track.mediaStreamTrack);
    };

    const unregisterRemoteAudio = (
      track: RemoteTrack,
      pub: RemoteTrackPublication,
      participant: RemoteParticipant,
    ) => {
      if (track.kind !== lk.Track.Kind.Audio) return;
      const key = trackKeyFor(participant, pub, track);
      const list = this.publishedTrackKeys.get(participant.identity);
      if (list) {
        this.publishedTrackKeys.set(
          participant.identity,
          list.filter((k) => k !== key),
        );
      }
      this.callbacks.onRemoteTrackRemoved(key);
    };

    room
      .on(lk.RoomEvent.TrackSubscribed, registerRemoteAudio)
      .on(lk.RoomEvent.TrackUnsubscribed, unregisterRemoteAudio)
      .on(lk.RoomEvent.ParticipantDisconnected, (participant) => {
        const keys = this.publishedTrackKeys.get(participant.identity) ?? [];
        this.publishedTrackKeys.delete(participant.identity);
        for (const key of keys) {
          this.callbacks.onRemoteTrackRemoved(key);
        }
      })
      .on(lk.RoomEvent.ActiveSpeakersChanged, (speakers) => {
        const ids = new Set<UserId>();
        for (const spk of speakers) {
          const parsed = parseParticipantIdentity(spk.identity);
          if (parsed !== null) ids.add(parsed);
        }
        this.callbacks.onActiveSpeakersChanged(ids);
      })
      .on(lk.RoomEvent.AudioPlaybackStatusChanged, (playing) => {
        this.callbacks.onAudioPlaybackChanged(playing);
      })
      .on(lk.RoomEvent.Reconnecting, () => {
        this.callbacks.onConnectionStateChange("reconnecting");
      })
      .on(lk.RoomEvent.Reconnected, () => {
        this.callbacks.onConnectionStateChange("connected");
      })
      .on(lk.RoomEvent.ParticipantPermissionsChanged, (_prev, participant) => {
        if (!participant.isLocal) return;
        const nextCanPublish = canPublishMicrophone(participant as LocalParticipant, this.canPublishFlag);
        const changed = nextCanPublish !== this.canPublishFlag;
        this.canPublishFlag = nextCanPublish;
        if (!nextCanPublish) {
          void room.localParticipant.setMicrophoneEnabled(false).catch(() => undefined);
        }
        if (changed) {
          this.callbacks.onLocalPermissionsChanged(nextCanPublish);
        }
      })
      .on(lk.RoomEvent.Disconnected, (reason?: DisconnectReason) => {
        const wasConnected = this.hasConnected;
        this.hasConnected = false;
        const byClient =
          this.clientInitiatedDisconnect || reason === lk.DisconnectReason.CLIENT_INITIATED;
        const replaced = reason === lk.DisconnectReason.DUPLICATE_IDENTITY;
        const removed =
          reason === lk.DisconnectReason.PARTICIPANT_REMOVED ||
          reason === lk.DisconnectReason.ROOM_DELETED ||
          reason === lk.DisconnectReason.ROOM_CLOSED;
        const reasonName =
          reason !== undefined ? (lk.DisconnectReason[reason] ?? String(reason)) : "UNKNOWN";
        if (this.room === room) {
          this.room = null;
        }
        this.publishedTrackKeys.clear();
        if (!wasConnected) return;
        this.callbacks.onDisconnected({
          unexpected: !byClient && !replaced && !removed,
          replacedByAnotherTab: replaced,
          removedByServer: removed,
          reasonName,
        });
      });

    try {
      await room.connect(opts.url, opts.token, { autoSubscribe: true });
      if (this.clientInitiatedDisconnect || this.room !== room) {
        await room.disconnect(true).catch(() => undefined);
        throw new Error("Voice connection cancelled");
      }
      this.hasConnected = true;
    } catch (err) {
      this.clientInitiatedDisconnect = true;
      await room.disconnect(true).catch(() => undefined);
      if (this.room === room) this.room = null;
      throw err;
    }

    // Reconcile server-issued permissions from the JWT / live room state.
    this.canPublishFlag = canPublishMicrophone(room.localParticipant, opts.canPublish);

    // Wire any already-subscribed remote audio tracks immediately.
    for (const remote of room.remoteParticipants.values()) {
      for (const pub of remote.audioTrackPublications.values()) {
        if (pub.isSubscribed && pub.track && pub.track.kind === lk.Track.Kind.Audio) {
          registerRemoteAudio(pub.track, pub, remote);
        }
      }
    }

    if (!this.canPublishFlag || opts.startMuted) {
      return {
        canPublish: this.canPublishFlag,
        micEnabled: false,
        listenOnly: false,
        localTrack: null,
        canPlaybackAudio: room.canPlaybackAudio,
      };
    }

    const micRes = await this.setMicEnabled(true, {
      deviceId: this.currentDeviceId,
      isResumeAttempt: opts.isResumeAttempt,
    });
    return {
      canPublish: this.canPublishFlag,
      micEnabled: micRes.enabled,
      listenOnly: micRes.listenOnly,
      micFailureReason: micRes.reason,
      localTrack: micRes.track,
      canPlaybackAudio: room.canPlaybackAudio,
    };
  }

  async setMicEnabled(
    enabled: boolean,
    opts?: { deviceId?: string; isResumeAttempt?: boolean },
  ): Promise<SetMicResult> {
    const room = this.room;
    const lk = this.lk;
    if (!room || !lk) {
      return { enabled: false, listenOnly: false, track: null };
    }
    if (opts?.deviceId) {
      this.currentDeviceId = opts.deviceId;
    }

    if (!enabled) {
      try {
        await room.localParticipant.setMicrophoneEnabled(false);
      } catch {
        // Ignore mute errors when disconnected or unpublishing.
      }
      return {
        enabled: false,
        listenOnly: false,
        track: this.getLocalAudioTrack(),
      };
    }

    if (!this.canPublishFlag) {
      try {
        await room.localParticipant.setMicrophoneEnabled(false);
      } catch {
        // Ignore.
      }
      return { enabled: false, listenOnly: false, track: null };
    }

    const isSecure = typeof window !== "undefined" ? window.isSecureContext : true;
    const hasMedia = typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
    if (!isSecure || !hasMedia) {
      const reason = classifyMicError(null, { isSecureContext: isSecure, hasMediaDevices: hasMedia });
      return {
        enabled: false,
        listenOnly: opts?.isResumeAttempt ? false : true,
        reason,
        track: null,
      };
    }

    try {
      const pub = await room.localParticipant.setMicrophoneEnabled(
        true,
        buildCaptureOptions(this.currentDeviceId),
        {
          ...PUBLISH_OPTIONS,
          source: lk.Track.Source.Microphone,
        },
      );
      if (!pub?.track) {
        const reason = classifyMicError(room.localParticipant.lastMicrophoneError, {
          isSecureContext: isSecure,
          hasMediaDevices: hasMedia,
        });
        return {
          enabled: false,
          listenOnly: opts?.isResumeAttempt ? false : true,
          reason,
          track: null,
        };
      }
      return {
        enabled: true,
        listenOnly: false,
        track: pub.track.mediaStreamTrack,
      };
    } catch (err) {
      const reason = classifyMicError(err ?? room.localParticipant.lastMicrophoneError, {
        isSecureContext: isSecure,
        hasMediaDevices: hasMedia,
      });
      return {
        enabled: false,
        listenOnly: opts?.isResumeAttempt ? false : true,
        reason,
        track: null,
      };
    }
  }

  async switchMic(deviceId: string): Promise<MediaStreamTrack | null> {
    this.currentDeviceId = deviceId || "default";
    const room = this.room;
    if (!room) return null;
    try {
      await room.switchActiveDevice("audioinput", this.currentDeviceId, false);
    } catch {
      // Capture defaults are updated for the next enable cycle even if immediate switch fails.
    }
    return this.getLocalAudioTrack();
  }

  async startAudio(): Promise<boolean> {
    const room = this.room;
    if (!room) return true;
    try {
      await room.startAudio();
    } catch {
      // Browser autoplay restriction still locked without valid gesture.
    }
    return room.canPlaybackAudio;
  }

  async disconnect(): Promise<void> {
    const room = this.room;
    if (!room) return;
    this.room = null;
    this.clientInitiatedDisconnect = true;
    this.hasConnected = false;
    this.publishedTrackKeys.clear();

    const localAudioTracks: MediaStreamTrack[] = [];
    for (const pub of room.localParticipant.audioTrackPublications.values()) {
      const msTrack = pub.track?.mediaStreamTrack;
      if (msTrack) localAudioTracks.push(msTrack);
    }

    room.removeAllListeners();
    try {
      await room.disconnect(true);
    } catch {
      // Ignore disconnect errors on shutdown.
    }

    // Explicitly stop captured mic tracks so Bluetooth headphones (e.g. AirPods on iOS/macOS)
    // immediately return from HFP voice profile back to A2DP stereo playback.
    for (const track of localAudioTracks) {
      try {
        track.stop();
      } catch {
        // Ignore already stopped tracks.
      }
    }
  }
}
