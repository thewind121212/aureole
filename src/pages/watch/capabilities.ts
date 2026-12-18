import type { ClientCapabilities } from "@/api";

const HEVC_TYPES = ['video/mp4; codecs="hvc1.1.6.L120.90"', 'video/mp4; codecs="hvc1.2.4.L150.B0"'];

/** What this browser can play, so the server copies a stream instead of converting it when it can. */
export function detectCapabilities(video: HTMLVideoElement, h264Only: boolean): ClientCapabilities {
  const mediaSource = window.MediaSource;
  const hevc =
    !h264Only &&
    (HEVC_TYPES.some((type) => mediaSource?.isTypeSupported(type)) || video.canPlayType(HEVC_TYPES[0] ?? "") === "probably");
  return {
    supported_video_codecs: hevc ? ["H264", "Hevc"] : ["H264"],
    supported_audio_codecs: ["Aac", "Mp3"],
    supported_direct_containers: ["mp4", "m4v"],
    max_resolution: { width: 3840, height: 2160 },
  };
}

const SAMPLE_BYTES = 1024 * 1024;
/** A recovery a moment later reuses the last measurement instead of testing again. */
const REUSE_MS = 2 * 60 * 1000;
/** Cap the speed test so a stalled connection never blocks playback start or recovery. */
const SPEEDTEST_TIMEOUT_MS = 5_000;
/** Used when the speed test fails for non-timeout reasons; the server steps quality from there. */
const FALLBACK_BPS = 6_000_000;
/** Conservative fallback when a speed test times out, so slow links start at a low tier instead of buffering. */
const TIMEOUT_FALLBACK_BPS = 1_200_000;

let lastMeasurement: { bps: number; at: number } | null = null;

/** Last measured bandwidth, or the fallback when none has been taken yet. */
export function cachedBandwidth(): number {
  return lastMeasurement?.bps ?? FALLBACK_BPS;
}

/**
 * Bits per second, from timing a download that is never cached. `fresh`
 * skips the recent measurement, for when playback just stalled.
 */
export async function measureBandwidth({ fresh = false, bytes = SAMPLE_BYTES } = {}): Promise<number> {
  if (!fresh && lastMeasurement && Date.now() - lastMeasurement.at < REUSE_MS) return lastMeasurement.bps;
  const controller = new AbortController();
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, SPEEDTEST_TIMEOUT_MS);
  try {
    const started = performance.now();
    const response = await fetch(`/api/speedtest?bytes=${bytes}&_=${Date.now()}`, {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) return cachedBandwidth();
    const received = (await response.arrayBuffer()).byteLength;
    const elapsedMs = Math.max(1, performance.now() - started);
    const bps = Math.round((received * 8000) / elapsedMs);
    lastMeasurement = { bps, at: Date.now() };
    return bps;
  } catch {
    if (timedOut) {
      return lastMeasurement ? Math.min(lastMeasurement.bps, TIMEOUT_FALLBACK_BPS) : TIMEOUT_FALLBACK_BPS;
    }
    return cachedBandwidth();
  } finally {
    window.clearTimeout(timer);
  }
}
