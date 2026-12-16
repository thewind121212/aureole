/**
 * Pure, deterministic playback synchronization engine for Watch Rooms.
 *
 * Zero DOM or framework imports so every network condition (RTT spikes, clock
 * skew, HLS buffering, seek cooldowns, echo suppression) can be unit-tested
 * deterministically.
 */

export interface SyncPlaybackState {
  media_id: string;
  position_secs: number;
  paused: boolean;
  playback_rate: number;
  updated_at_ms: number;
  seq: number;
  /** Length of the title once a player reported it; the room clock stops there. */
  duration_secs?: number | null;
}

export interface VideoSnapshot {
  currentTime: number;
  paused: boolean;
  readyState: number;
  playbackRate: number;
  duration?: number;
  seeking?: boolean;
  /** The video played to its end. Calling play() on it would restart it from 0:00. */
  ended?: boolean;
}

export interface EvaluateDriftOptions {
  isHost?: boolean;
}

export type SyncAction = "none" | "play" | "pause" | "seek" | "rate";

export interface SyncDecision {
  action: SyncAction;
  targetSecs?: number;
  paused?: boolean;
  playbackRate?: number;
  needsSeek?: boolean;
  driftSecs?: number;
  reason?: string;
}

export const NTP_WINDOW_SIZE = 7;
export const NTP_MAX_RTT_MS = 10_000;
export const DRIFT_DEADZONE_SECS = 0.5;
export const DRIFT_RESTORE_SECS = 0.2;
export const DRIFT_GENTLE_MAX_SECS = 1.2;
export const DRIFT_HARD_SEEK_SECS = 2.5;
export const RATE_GENTLE_DELTA = 0.04;
export const RATE_FAST_DELTA = 0.08;
export const SEEK_COOLDOWN_MS = 2_500;
export const SEEK_IN_FLIGHT_TIMEOUT_MS = 12_000;
export const MAX_RTT_LEAD_SECS = 0.35;
export const DEFAULT_REMOTE_SUPPRESS_MS = 700;
/** A host this far off the room clock (a stall, the lock screen, a slow seek) follows it like a guest. */
export const HOST_DIVERGE_SECS = 1.5;
/**
 * ...until it is back within this, and plays: then it is the room's clock again. Same as
 * the guests' dead zone, so its next heartbeat moves the room too little to nudge anyone.
 */
export const HOST_RELEASE_SECS = DRIFT_DEADZONE_SECS;
export const HAVE_METADATA = 1;
export const HAVE_FUTURE_DATA = 3;

interface NtpSample {
  rttMs: number;
  offsetMs: number;
  recordedAtMs: number;
}

/**
 * NTP-style clock offset estimator using a sliding window lowest-RTT filter.
 *
 * Selecting the minimum-RTT sample over the last 7 probes prevents asymmetric
 * queueing/jitter spikes from poisoning the server clock estimate.
 */
export class ClockOffsetEstimator {
  private samples: NtpSample[] = [];
  private fallbackOffsetMs = 0;

  recordSample(clientSendMs: number, serverMs: number, clientRecvMs: number): boolean {
    if (
      !Number.isFinite(clientSendMs) ||
      !Number.isFinite(serverMs) ||
      !Number.isFinite(clientRecvMs)
    ) {
      return false;
    }
    const rttMs = clientRecvMs - clientSendMs;
    if (rttMs < 0 || rttMs > NTP_MAX_RTT_MS) {
      return false;
    }
    const midpoint = (clientSendMs + clientRecvMs) / 2;
    const offsetMs = serverMs - midpoint;
    this.samples.push({ rttMs, offsetMs, recordedAtMs: clientRecvMs });
    if (this.samples.length > NTP_WINDOW_SIZE) {
      this.samples.shift();
    }
    return true;
  }

  /**
   * Optional coarse clock seed from an initial server snapshot before the
   * first NTP ping/pong completes. Replaced automatically as soon as any valid
   * NTP sample is recorded.
   */
  seedFromServerTime(serverMs: number, clientNowMs: number): void {
    if (!Number.isFinite(serverMs) || !Number.isFinite(clientNowMs)) return;
    if (this.samples.length === 0) {
      this.fallbackOffsetMs = serverMs - clientNowMs;
    }
  }

  private bestSample(): NtpSample | null {
    if (this.samples.length === 0) return null;
    let best = this.samples[0]!;
    for (let i = 1; i < this.samples.length; i += 1) {
      const candidate = this.samples[i]!;
      // Prefer strictly lower RTT; on tie, prefer the newer sample.
      if (candidate.rttMs <= best.rttMs) {
        best = candidate;
      }
    }
    return best;
  }

  offsetMs(): number {
    return this.bestSample()?.offsetMs ?? this.fallbackOffsetMs;
  }

  rttMs(): number | null {
    return this.bestSample()?.rttMs ?? null;
  }

  sampleCount(): number {
    return this.samples.length;
  }

  estimatedServerNow(clientNowMs: number): number {
    return clientNowMs + this.offsetMs();
  }

  reset(): void {
    this.samples = [];
    this.fallbackOffsetMs = 0;
  }
}

/**
 * Projects the authoritative media position at `serverNowMs`.
 */
export function projectTargetPosition(state: SyncPlaybackState, serverNowMs: number): number {
  const basePos = Number.isFinite(state.position_secs) ? Math.max(0, state.position_secs) : 0;
  if (state.paused) {
    return basePos;
  }
  const elapsedMs = Math.max(0, serverNowMs - state.updated_at_ms);
  const rate =
    Number.isFinite(state.playback_rate) && state.playback_rate > 0 ? state.playback_rate : 1;
  const projected = Math.max(0, basePos + (elapsedMs / 1000) * rate);
  const end = state.duration_secs;
  // Like the server: a finished title stays at its end instead of running on.
  if (typeof end === "number" && Number.isFinite(end) && end > 0 && projected > end) {
    return Math.max(end, basePos);
  }
  return projected;
}

/**
 * Adds one-way RTT lead compensation (capped at 350ms) so that after HLS
 * segment decode completes, the client lands close to the live room playhead.
 */
export function computeLeadCompensatedTarget(
  targetSecs: number,
  rttMs: number | null,
  duration?: number,
): number {
  const leadSecs =
    rttMs !== null && Number.isFinite(rttMs) && rttMs > 0
      ? Math.min(rttMs / 2000, MAX_RTT_LEAD_SECS)
      : 0;
  return clampToDuration(Math.max(0, targetSecs + leadSecs), duration);
}

function clampToDuration(secs: number, duration?: number): number {
  const nonNegative = Number.isFinite(secs) ? Math.max(0, secs) : 0;
  if (duration !== undefined && Number.isFinite(duration) && duration > 0) {
    return Math.min(duration, nonNegative);
  }
  return nonNegative;
}

function normalizeRate(rate: number): number {
  return Number.isFinite(rate) && rate > 0 ? rate : 1;
}

/**
 * Deterministic playback sync state machine for a single Watch Room session.
 *
 * Handles:
 * - Sequence ordering (rejects out-of-order / stale `playback.sync` frames)
 * - Smooth `playbackRate` catch-up (0.5s..2.5s drift) with hysteresis restore (<0.2s)
 * - Hard seeks (>2.5s drift) with RTT lead compensation and 2.5s seek cooldown
 * - HLS buffering protection (`readyState < 3` never loops on drift seeks/rate nudges)
 * - Remote action echo suppression window so applied server events never re-emit
 */
export class SyncController {
  private authoritative: SyncPlaybackState | null = null;
  private lastAppliedSeq = 0;
  private lastSeekAtMs = -Infinity;
  private seekInFlight = false;
  private seekStartedAtMs = -Infinity;
  private isRateAdjusting = false;
  private hostCatchingUp = false;
  private suppressEmitUntilMs = 0;

  reset(snapshot?: SyncPlaybackState | null): void {
    this.authoritative = snapshot ? { ...snapshot } : null;
    this.lastAppliedSeq = snapshot ? snapshot.seq : 0;
    this.lastSeekAtMs = -Infinity;
    this.seekInFlight = false;
    this.seekStartedAtMs = -Infinity;
    this.isRateAdjusting = false;
    this.hostCatchingUp = false;
    this.suppressEmitUntilMs = 0;
  }

  /**
   * Updates the stored authoritative baseline without emitting a playback
   * decision (e.g. when the host receives the echo of its own play/pause/seek/heartbeat).
   */
  acceptAuthoritative(playback: SyncPlaybackState): void {
    if (this.authoritative !== null && playback.seq < this.lastAppliedSeq) {
      return;
    }
    const mediaChanged = this.authoritative !== null && this.authoritative.media_id !== playback.media_id;
    this.lastAppliedSeq = playback.seq;
    this.authoritative = { ...playback };
    if (mediaChanged) {
      this.lastSeekAtMs = -Infinity;
      this.seekInFlight = false;
      this.seekStartedAtMs = -Infinity;
      this.isRateAdjusting = false;
    }
  }

  getAuthoritative(): SyncPlaybackState | null {
    return this.authoritative ? { ...this.authoritative } : null;
  }

  getLastAppliedSeq(): number {
    return this.lastAppliedSeq;
  }

  getIsRateAdjusting(): boolean {
    return this.isRateAdjusting;
  }

  /**
   * The host fell off the room clock for a local reason (stall, lock screen, slow
   * seek) and follows it like a guest. Its heartbeats must wait until this clears,
   * or they would drag every guest back to where the host got stuck.
   */
  isHostCatchingUp(): boolean {
    return this.hostCatchingUp;
  }

  markSeekStart(clientNowMs: number): void {
    if (!Number.isFinite(clientNowMs)) return;
    this.seekInFlight = true;
    this.seekStartedAtMs = clientNowMs;
  }

  markSeekComplete(clientNowMs: number): void {
    if (!Number.isFinite(clientNowMs)) return;
    this.seekInFlight = false;
    this.seekStartedAtMs = -Infinity;
    this.lastSeekAtMs = clientNowMs;
  }

  isSeekInFlight(clientNowMs?: number): boolean {
    if (
      this.seekInFlight &&
      clientNowMs !== undefined &&
      Number.isFinite(clientNowMs) &&
      clientNowMs - this.seekStartedAtMs > SEEK_IN_FLIGHT_TIMEOUT_MS
    ) {
      this.seekInFlight = false;
      this.seekStartedAtMs = -Infinity;
    }
    return this.seekInFlight;
  }

  markRemoteAction(clientNowMs: number, durationMs = DEFAULT_REMOTE_SUPPRESS_MS): void {
    if (!Number.isFinite(clientNowMs) || !Number.isFinite(durationMs)) return;
    this.suppressEmitUntilMs = Math.max(this.suppressEmitUntilMs, clientNowMs + Math.max(0, durationMs));
  }

  shouldSuppressLocalEmit(clientNowMs: number): boolean {
    return clientNowMs < this.suppressEmitUntilMs;
  }

  onServerSync(
    playback: SyncPlaybackState,
    reason: string,
    clientNowMs: number,
    estimator: ClockOffsetEstimator,
    video?: VideoSnapshot | null,
  ): SyncDecision {
    if (this.authoritative !== null && playback.seq < this.lastAppliedSeq) {
      return { action: "none", reason: "stale_seq" };
    }

    const prevMediaId = this.authoritative?.media_id ?? null;
    this.lastAppliedSeq = playback.seq;
    this.authoritative = { ...playback };

    const baseRate = normalizeRate(playback.playback_rate);
    const serverNowMs = estimator.estimatedServerNow(clientNowMs);
    const rawTarget = projectTargetPosition(playback, serverNowMs);
    const mediaChanged = prevMediaId !== null && prevMediaId !== playback.media_id;

    if (mediaChanged) {
      this.lastSeekAtMs = -Infinity;
      this.seekInFlight = false;
      this.seekStartedAtMs = -Infinity;
      this.isRateAdjusting = false;
    }

    if (!video) {
      if (playback.paused) {
        this.isRateAdjusting = false;
        return {
          action: "pause",
          targetSecs: rawTarget,
          paused: true,
          playbackRate: baseRate,
          reason,
        };
      }
      if (reason === "seek" || reason === "media" || mediaChanged) {
        this.lastSeekAtMs = clientNowMs;
        this.isRateAdjusting = false;
        return {
          action: "seek",
          targetSecs: computeLeadCompensatedTarget(rawTarget, estimator.rttMs()),
          paused: false,
          playbackRate: baseRate,
          reason,
        };
      }
      return {
        action: "play",
        targetSecs: rawTarget,
        paused: false,
        playbackRate: baseRate,
        reason,
      };
    }

    // Explicit seek from host/controller jumps right away (ignoring drift cooldown)
    // as long as the video has metadata and is more than the deadzone away.
    const targetSecs = clampToDuration(rawTarget, video.duration);
    const drift = targetSecs - video.currentTime;
    const absDrift = Math.abs(drift);

    if (reason === "seek" && video.readyState >= HAVE_METADATA) {
      if (playback.paused) {
        this.isRateAdjusting = false;
        if (!video.paused) {
          this.lastSeekAtMs = clientNowMs;
          return {
            action: "pause",
            targetSecs,
            paused: true,
            playbackRate: baseRate,
            driftSecs: drift,
            reason,
          };
        }
        if (absDrift > DRIFT_DEADZONE_SECS) {
          this.lastSeekAtMs = clientNowMs;
          return {
            action: "seek",
            targetSecs,
            paused: true,
            playbackRate: baseRate,
            driftSecs: drift,
            reason,
          };
        }
        return { action: "none", driftSecs: drift, reason };
      }

      if (absDrift > DRIFT_DEADZONE_SECS) {
        this.lastSeekAtMs = clientNowMs;
        this.isRateAdjusting = false;
        return {
          action: "seek",
          targetSecs: computeLeadCompensatedTarget(targetSecs, estimator.rttMs(), video.duration),
          paused: false,
          playbackRate: baseRate,
          driftSecs: drift,
          reason,
        };
      }
    }

    return this.evaluateDrift(video, clientNowMs, estimator, reason);
  }

  evaluateDrift(
    video: VideoSnapshot,
    clientNowMs: number,
    estimator: ClockOffsetEstimator,
    reason = "drift",
    options?: EvaluateDriftOptions,
  ): SyncDecision {
    const state = this.authoritative;
    if (!state) {
      return { action: "none" };
    }

    const baseRate = normalizeRate(state.playback_rate);
    const serverNowMs = estimator.estimatedServerNow(clientNowMs);
    const rawTarget = projectTargetPosition(state, serverNowMs);
    const targetSecs = clampToDuration(rawTarget, video.duration);
    const drift = targetSecs - video.currentTime;
    const absDrift = Math.abs(drift);
    const wantsHostRole = options?.isHost === true;

    // Safety valve: auto-clear stuck seek-in-flight (e.g. missed seeked event) after 12s.
    if (this.seekInFlight && clientNowMs - this.seekStartedAtMs > SEEK_IN_FLIGHT_TIMEOUT_MS) {
      this.seekInFlight = false;
      this.seekStartedAtMs = -Infinity;
    }

    // Never pile another seek or rate-nudge on top of an active remux/HLS seek,
    // except still pause immediately if the room paused while we were seeking.
    if (this.seekInFlight || video.seeking === true) {
      if (state.paused && !video.paused) {
        this.isRateAdjusting = false;
        return {
          action: "pause",
          targetSecs,
          paused: true,
          playbackRate: baseRate,
          driftSecs: drift,
          reason,
        };
      }
      return { action: "none", driftSecs: drift, reason: "seeking" };
    }

    // A finished title is never play()ed again: that restarts it from 0:00. Stay at
    // the end until the room stops there, unless the room went back into the title.
    if (video.ended === true) {
      const end = video.duration ?? video.currentTime;
      if (targetSecs >= end - DRIFT_HARD_SEEK_SECS) {
        this.isRateAdjusting = false;
        return { action: "none", driftSecs: drift, reason: "ended" };
      }
      this.lastSeekAtMs = clientNowMs;
      this.isRateAdjusting = false;
      return {
        action: state.paused ? "seek" : "play",
        targetSecs,
        paused: state.paused,
        playbackRate: baseRate,
        needsSeek: true,
        driftSecs: drift,
        reason,
      };
    }

    // The host is the room's clock, unless it fell well off it for a local reason:
    // then it follows the clock like a guest until it is back within a second.
    if (!wantsHostRole || state.paused) {
      this.hostCatchingUp = false;
    } else if (this.hostCatchingUp) {
      if (absDrift < HOST_RELEASE_SECS && !video.paused && video.readyState >= HAVE_FUTURE_DATA) {
        this.hostCatchingUp = false;
      }
    } else if (absDrift > HOST_DIVERGE_SECS && video.readyState >= HAVE_METADATA) {
      this.hostCatchingUp = true;
    }
    const isHost = wantsHostRole && !this.hostCatchingUp;

    // 1. Authoritative room is PAUSED.
    if (state.paused) {
      this.isRateAdjusting = false;
      if (!video.paused) {
        // Always enforce pause even if readyState < 3 so a buffering client
        // never starts playing into a paused room.
        return {
          action: "pause",
          targetSecs,
          paused: true,
          playbackRate: baseRate,
          driftSecs: drift,
          reason,
        };
      }
      if (isHost) {
        if (Math.abs(video.playbackRate - baseRate) > 0.001) {
          return {
            action: "rate",
            playbackRate: baseRate,
            paused: true,
            driftSecs: drift,
            reason: "rate_restore",
          };
        }
        return { action: "none", driftSecs: drift };
      }
      if (video.readyState < HAVE_FUTURE_DATA) {
        return { action: "none", driftSecs: drift, reason: "buffering" };
      }
      if (absDrift > DRIFT_DEADZONE_SECS && clientNowMs - this.lastSeekAtMs >= SEEK_COOLDOWN_MS) {
        this.lastSeekAtMs = clientNowMs;
        return {
          action: "seek",
          targetSecs,
          paused: true,
          playbackRate: baseRate,
          driftSecs: drift,
          reason,
        };
      }
      if (Math.abs(video.playbackRate - baseRate) > 0.001) {
        return {
          action: "rate",
          playbackRate: baseRate,
          paused: true,
          driftSecs: drift,
          reason: "rate_restore",
        };
      }
      return { action: "none", driftSecs: drift };
    }

    // 2. Authoritative room is PLAYING, but video is buffering (readyState < 3).
    // Never trigger drift seeks or rate nudges while buffering!
    if (video.readyState < HAVE_FUTURE_DATA) {
      if (video.paused && video.readyState >= HAVE_METADATA) {
        this.isRateAdjusting = false;
        return {
          action: "play",
          targetSecs,
          paused: false,
          playbackRate: baseRate,
          needsSeek: false,
          driftSecs: drift,
          reason,
        };
      }
      return { action: "none", driftSecs: drift, reason: "buffering" };
    }

    // 3. Video is ready (readyState >= 3) and paused while authoritative is PLAYING.
    if (video.paused) {
      this.isRateAdjusting = false;
      if (!isHost && absDrift > DRIFT_HARD_SEEK_SECS) {
        this.lastSeekAtMs = clientNowMs;
        return {
          action: "play",
          targetSecs: computeLeadCompensatedTarget(targetSecs, estimator.rttMs(), video.duration),
          paused: false,
          playbackRate: baseRate,
          needsSeek: true,
          driftSecs: drift,
          reason,
        };
      }
      return {
        action: "play",
        targetSecs,
        paused: false,
        playbackRate: baseRate,
        needsSeek: false,
        driftSecs: drift,
        reason,
      };
    }

    // 4. Both playing and ready: the host is the master clock (and sends 4s heartbeats),
    // so never self-seek or rate-nudge the host on local buffering drift.
    if (isHost) {
      this.isRateAdjusting = false;
      if (Math.abs(video.playbackRate - baseRate) > 0.001) {
        return {
          action: "rate",
          playbackRate: baseRate,
          paused: false,
          driftSecs: drift,
          reason: "rate_restore",
        };
      }
      return { action: "none", driftSecs: drift };
    }
    if (absDrift < DRIFT_DEADZONE_SECS) {
      if (this.isRateAdjusting && absDrift < DRIFT_RESTORE_SECS) {
        this.isRateAdjusting = false;
        return {
          action: "rate",
          playbackRate: baseRate,
          paused: false,
          driftSecs: drift,
          reason: "rate_restore",
        };
      }
      if (!this.isRateAdjusting && Math.abs(video.playbackRate - baseRate) > 0.001) {
        return {
          action: "rate",
          playbackRate: baseRate,
          paused: false,
          driftSecs: drift,
          reason: "rate_restore",
        };
      }
      return { action: "none", driftSecs: drift };
    }

    if (absDrift <= DRIFT_HARD_SEEK_SECS) {
      const delta = absDrift <= DRIFT_GENTLE_MAX_SECS ? RATE_GENTLE_DELTA : RATE_FAST_DELTA;
      const nextRate = Number((baseRate * (drift > 0 ? 1 + delta : 1 - delta)).toFixed(4));
      this.isRateAdjusting = true;
      if (Math.abs(video.playbackRate - nextRate) < 0.001) {
        return { action: "none", driftSecs: drift, reason: "rate_holding" };
      }
      return {
        action: "rate",
        playbackRate: nextRate,
        paused: false,
        driftSecs: drift,
        reason: "drift_rate",
      };
    }

    // Hard seek (> 2.5s drift), protected by cooldown so slow HLS transcodes never seek-loop.
    if (clientNowMs - this.lastSeekAtMs < SEEK_COOLDOWN_MS) {
      return { action: "none", driftSecs: drift, reason: "seek_cooldown" };
    }

    this.lastSeekAtMs = clientNowMs;
    this.isRateAdjusting = false;
    return {
      action: "seek",
      targetSecs: computeLeadCompensatedTarget(targetSecs, estimator.rttMs(), video.duration),
      paused: false,
      playbackRate: baseRate,
      driftSecs: drift,
      reason: "drift_seek",
    };
  }
}
