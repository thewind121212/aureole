/**
 * Web Audio mixer and auto-duck state controller for Watch Room Voice.
 *
 * Audio routing per remote stream:
 *   Remote MediaStream -> hidden <audio autoplay muted playsInline> (Chromium WebRTC decoder quirk)
 *                      -> MediaStreamAudioSourceNode
 *                      -> Peer GainNode (0..1.5, 0 when locally muted)
 *                      -> Master GainNode (0..1.5, 0 when deafened)
 *                      -> DynamicsCompressorNode
 *                      -> AudioContext.destination
 */

export const AUTO_DUCK_FACTOR = 0.35;
export const AUTO_DUCK_RELEASE_MS = 650;
const GAIN_SMOOTH_TAU_SECS = 0.015;
const MAX_VOICE_GAIN = 1.5;

export interface AutoDuckState {
  active: boolean;
  /** Unix ms when remote speakers went silent while ducked, or `null` if speaking/idle. */
  silenceSinceMs: number | null;
}

export interface AutoDuckInput {
  enabled: boolean;
  anyoneSpeaking: boolean;
  nowMs: number;
}

export interface AutoDuckTransition {
  state: AutoDuckState;
  /** Delay in ms before checking/releasing duck, or `null` when no timer is needed. */
  scheduleReleaseInMs: number | null;
}

export function initialAutoDuckState(): AutoDuckState {
  return { active: false, silenceSinceMs: null };
}

/**
 * Pure state machine driving auto-duck hold/release hysteresis:
 * activates immediately when someone speaks and holds for `AUTO_DUCK_RELEASE_MS` (650 ms)
 * of uninterrupted silence before restoring the movie's volume.
 */
export function stepAutoDuck(prev: AutoDuckState, input: AutoDuckInput): AutoDuckTransition {
  if (!input.enabled) {
    return { state: { active: false, silenceSinceMs: null }, scheduleReleaseInMs: null };
  }
  if (input.anyoneSpeaking) {
    return { state: { active: true, silenceSinceMs: null }, scheduleReleaseInMs: null };
  }
  if (!prev.active) {
    return { state: { active: false, silenceSinceMs: null }, scheduleReleaseInMs: null };
  }
  if (prev.silenceSinceMs === null) {
    return {
      state: { active: true, silenceSinceMs: input.nowMs },
      scheduleReleaseInMs: AUTO_DUCK_RELEASE_MS,
    };
  }
  const elapsed = Math.max(0, input.nowMs - prev.silenceSinceMs);
  if (elapsed >= AUTO_DUCK_RELEASE_MS) {
    return { state: { active: false, silenceSinceMs: null }, scheduleReleaseInMs: null };
  }
  return {
    state: prev,
    scheduleReleaseInMs: AUTO_DUCK_RELEASE_MS - elapsed,
  };
}

export function computeDuckedVolume(originalVolume: number): number {
  const safe = Number.isFinite(originalVolume) ? Math.min(1, Math.max(0, originalVolume)) : 1;
  return Math.min(1, Math.max(0, Math.round(safe * AUTO_DUCK_FACTOR * 10_000) / 10_000));
}

export function detectIOSDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent ?? "";
  const platform = navigator.platform ?? "";
  return (
    /iPhone|iPad|iPod/i.test(ua) ||
    (platform === "MacIntel" && (navigator.maxTouchPoints ?? 0) > 1)
  );
}

function clampGain(value: number): number {
  return Number.isFinite(value) ? Math.min(MAX_VOICE_GAIN, Math.max(0, value)) : 1;
}

interface RemoteTrackEntry {
  userId: number;
  trackKey: string;
  audioEl: HTMLAudioElement;
  sourceNode: MediaStreamAudioSourceNode | null;
  stream: MediaStream;
}

interface PeerBus {
  gainNode: GainNode;
  gain: number;
  muted: boolean;
}

export class VoiceAudioGraph {
  private ctx: AudioContext | null = null;
  private masterGainNode: GainNode | null = null;
  private compressorNode: DynamicsCompressorNode | null = null;

  private masterGain = 1.0;
  private deafened = false;

  private peerPrefs = new Map<number, { gain: number; muted: boolean }>();
  private peerBuses = new Map<number, PeerBus>();
  private tracks = new Map<string, RemoteTrackEntry>();

  private localMicSource: MediaStreamAudioSourceNode | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private localRafId: number | null = null;
  private localTrackId: string | null = null;
  private playbackListener: ((running: boolean) => void) | null = null;
  private onContextStateChange = (): void => {
    this.playbackListener?.(this.isPlaybackRunning());
  };

  setPlaybackStateListener(listener: ((running: boolean) => void) | null): void {
    this.playbackListener = listener;
  }

  isPlaybackRunning(): boolean {
    if (!this.ctx) return this.tracks.size === 0;
    return this.ctx.state === "running";
  }

  async resumeContext(): Promise<boolean> {
    const ctx = this.ensureContext();
    if (!ctx) return true;
    if (ctx.state !== "running") {
      try {
        await ctx.resume();
      } catch {
        // Browsers keep suspended/interrupted until a valid user gesture completes.
      }
    }
    const running = ctx.state === "running";
    this.playbackListener?.(running);
    return running;
  }

  /**
   * Must be called synchronously inside a user gesture handler (e.g. clicking "Vào thoại")
   * so Safari iOS/macOS creates and unlocks the `AudioContext` in `"running"` state.
   */
  ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx || this.ctx.state === "closed") {
      const AudioCtx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      const ctx = new AudioCtx();
      ctx.addEventListener("statechange", this.onContextStateChange);
      const master = ctx.createGain();
      master.gain.value = this.effectiveMasterGain();

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.knee.value = 12;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.2;

      master.connect(compressor);
      compressor.connect(ctx.destination);

      this.ctx = ctx;
      this.masterGainNode = master;
      this.compressorNode = compressor;

      // Wire any remote tracks that arrived before context unlock.
      for (const entry of this.tracks.values()) {
        this.connectTrackToGraph(entry);
      }
    }

    if (this.ctx.state !== "running") {
      void this.ctx.resume().catch(() => undefined);
    }
    this.playbackListener?.(this.ctx.state === "running");
    return this.ctx;
  }

  private effectiveMasterGain(): number {
    return this.deafened ? 0 : clampGain(this.masterGain);
  }

  private applyGainSmoothly(node: GainNode, target: number): void {
    const safe = clampGain(target);
    const ctx = this.ctx;
    if (ctx && typeof node.gain.setTargetAtTime === "function") {
      try {
        node.gain.setTargetAtTime(safe, ctx.currentTime, GAIN_SMOOTH_TAU_SECS);
        return;
      } catch {
        // Fallback below if AudioParam throws on closed context.
      }
    }
    node.gain.value = safe;
  }

  setMasterOutput(gain: number, deafened: boolean): void {
    this.masterGain = clampGain(gain);
    this.deafened = deafened;
    if (this.masterGainNode) {
      this.applyGainSmoothly(this.masterGainNode, this.effectiveMasterGain());
    }
  }

  setPeerOutput(userId: number, gain: number, muted: boolean): void {
    const safeGain = clampGain(gain);
    this.peerPrefs.set(userId, { gain: safeGain, muted });
    const bus = this.peerBuses.get(userId);
    if (bus) {
      bus.gain = safeGain;
      bus.muted = muted;
      this.applyGainSmoothly(bus.gainNode, muted ? 0 : safeGain);
    }
  }

  resetPeerOutputs(): void {
    for (const uid of this.peerPrefs.keys()) {
      this.peerPrefs.set(uid, { gain: 1.0, muted: false });
    }
    for (const bus of this.peerBuses.values()) {
      bus.gain = 1.0;
      bus.muted = false;
      this.applyGainSmoothly(bus.gainNode, 1.0);
    }
  }

  private getOrCreatePeerBus(userId: number, ctx: AudioContext): PeerBus | null {
    const existing = this.peerBuses.get(userId);
    if (existing) return existing;
    if (!this.masterGainNode) return null;

    const saved = this.peerPrefs.get(userId) ?? { gain: 1.0, muted: false };
    const gainNode = ctx.createGain();
    gainNode.gain.value = saved.muted ? 0 : clampGain(saved.gain);
    gainNode.connect(this.masterGainNode);

    const bus: PeerBus = { gainNode, gain: saved.gain, muted: saved.muted };
    this.peerBuses.set(userId, bus);
    return bus;
  }

  private connectTrackToGraph(entry: RemoteTrackEntry): void {
    if (entry.sourceNode) return;
    const ctx = this.ctx;
    if (!ctx || ctx.state === "closed") return;
    const bus = this.getOrCreatePeerBus(entry.userId, ctx);
    if (!bus) return;
    try {
      const source = ctx.createMediaStreamSource(entry.stream);
      source.connect(bus.gainNode);
      entry.sourceNode = source;
    } catch {
      // Ignore tracks without active audio tracks yet.
    }
  }

  addRemoteTrack(userId: number, trackKey: string, mediaTrack: MediaStreamTrack): void {
    if (typeof document === "undefined") return;
    this.removeRemoteTrack(trackKey);

    const stream = new MediaStream([mediaTrack]);
    const audioEl = document.createElement("audio");
    audioEl.autoplay = true;
    audioEl.muted = true;
    audioEl.setAttribute("playsinline", "");
    audioEl.style.display = "none";
    audioEl.setAttribute("data-voice-peer", String(userId));
    audioEl.srcObject = stream;
    document.body.appendChild(audioEl);
    void audioEl.play().catch(() => undefined);

    const entry: RemoteTrackEntry = {
      userId,
      trackKey,
      audioEl,
      sourceNode: null,
      stream,
    };
    this.tracks.set(trackKey, entry);

    if (this.ctx && this.ctx.state !== "closed") {
      this.connectTrackToGraph(entry);
    }
  }

  removeRemoteTrack(trackKey: string): void {
    const entry = this.tracks.get(trackKey);
    if (!entry) return;
    this.tracks.delete(trackKey);

    if (entry.sourceNode) {
      try {
        entry.sourceNode.disconnect();
      } catch {
        // Ignore already disconnected node.
      }
      entry.sourceNode = null;
    }
    try {
      entry.audioEl.pause();
      entry.audioEl.srcObject = null;
      entry.audioEl.remove();
    } catch {
      // Ignore DOM teardown errors.
    }

    // If that peer has no remaining tracks, clean up their PeerBus node too.
    const stillHasTracks = [...this.tracks.values()].some((t) => t.userId === entry.userId);
    if (!stillHasTracks) {
      const bus = this.peerBuses.get(entry.userId);
      if (bus) {
        this.peerBuses.delete(entry.userId);
        try {
          bus.gainNode.disconnect();
        } catch {
          // Ignore already disconnected node.
        }
      }
    }
  }

  /**
   * Meters the local microphone track into `micLevelRef` (`0..100`) without connecting
   * to `AudioContext.destination` (prevents local microphone sidetone/echo).
   */
  attachLocalMicMeter(
    track: MediaStreamTrack | null,
    options: {
      micLevelRef: { current: number };
      isMicActive: () => boolean;
      onSpeakingChange: (speaking: boolean) => void;
    },
  ): void {
    if (!track) {
      this.detachLocalMicMeter(options.micLevelRef, options.onSpeakingChange);
      return;
    }
    if (this.localTrackId === track.id && this.localRafId !== null) {
      return;
    }
    this.detachLocalMicMeter(options.micLevelRef, options.onSpeakingChange);

    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      const stream = new MediaStream([track]);
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.65;
      // Intentionally NOT connected to destination — analysis-only node.
      source.connect(analyser);

      this.localMicSource = source;
      this.localAnalyser = analyser;
      this.localTrackId = track.id;

      const data = new Uint8Array(analyser.frequencyBinCount);
      let speakingState = false;
      let quietFrames = 0;

      const tick = () => {
        if (!this.localAnalyser || track.readyState === "ended") {
          options.micLevelRef.current = 0;
          if (speakingState) {
            speakingState = false;
            options.onSpeakingChange(false);
          }
          this.localRafId = null;
          return;
        }
        if (!track.enabled || !options.isMicActive()) {
          options.micLevelRef.current = 0;
          if (speakingState) {
            speakingState = false;
            options.onSpeakingChange(false);
          }
        } else {
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i += 1) sum += data[i]!;
          const avg = sum / data.length;
          const pct = Math.min(100, Math.round((avg / 90) * 100));
          options.micLevelRef.current = pct;
          if (pct > 18) {
            quietFrames = 0;
            if (!speakingState) {
              speakingState = true;
              options.onSpeakingChange(true);
            }
          } else if (speakingState) {
            quietFrames += 1;
            if (quietFrames > 14) {
              speakingState = false;
              options.onSpeakingChange(false);
            }
          }
        }
        this.localRafId = window.requestAnimationFrame(tick);
      };

      this.localRafId = window.requestAnimationFrame(tick);
    } catch {
      this.detachLocalMicMeter(options.micLevelRef, options.onSpeakingChange);
    }
  }

  detachLocalMicMeter(
    micLevelRef?: { current: number },
    onSpeakingChange?: (speaking: boolean) => void,
  ): void {
    if (this.localRafId !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(this.localRafId);
      this.localRafId = null;
    }
    this.localTrackId = null;
    if (this.localMicSource) {
      try {
        this.localMicSource.disconnect();
      } catch {
        // Ignore disconnect error.
      }
      this.localMicSource = null;
    }
    if (this.localAnalyser) {
      try {
        this.localAnalyser.disconnect();
      } catch {
        // Ignore disconnect error.
      }
      this.localAnalyser = null;
    }
    if (micLevelRef) micLevelRef.current = 0;
    onSpeakingChange?.(false);
  }

  destroy(): void {
    this.detachLocalMicMeter();
    for (const key of [...this.tracks.keys()]) {
      this.removeRemoteTrack(key);
    }
    for (const bus of this.peerBuses.values()) {
      try {
        bus.gainNode.disconnect();
      } catch {
        // Ignore disconnect error.
      }
    }
    this.peerBuses.clear();

    if (this.masterGainNode) {
      try {
        this.masterGainNode.disconnect();
      } catch {
        // Ignore disconnect error.
      }
      this.masterGainNode = null;
    }
    if (this.compressorNode) {
      try {
        this.compressorNode.disconnect();
      } catch {
        // Ignore disconnect error.
      }
      this.compressorNode = null;
    }
    if (this.ctx && this.ctx.state !== "closed") {
      this.ctx.removeEventListener("statechange", this.onContextStateChange);
      void this.ctx.close().catch(() => undefined);
    }
    this.ctx = null;
  }
}
