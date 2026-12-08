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
/** Used when the speed test fails; the server steps quality up from there. */
const FALLBACK_BPS = 6_000_000;

let lastMeasurement: { bps: number; at: number } | null = null;

/**
 * Bits per second, from timing a download that is never cached. `fresh`
 * skips the recent measurement, for when playback just stalled.
 */
export async function measureBandwidth({ fresh = false, bytes = SAMPLE_BYTES } = {}): Promise<number> {
  if (!fresh && lastMeasurement && Date.now() - lastMeasurement.at < REUSE_MS) return lastMeasurement.bps;
  try {
    const started = performance.now();
    const response = await fetch(`/api/speedtest?bytes=${bytes}&_=${Date.now()}`, {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!response.ok) return FALLBACK_BPS;
    const received = (await response.arrayBuffer()).byteLength;
    const elapsedMs = Math.max(1, performance.now() - started);
    const bps = Math.round((received * 8000) / elapsedMs);
    lastMeasurement = { bps, at: Date.now() };
    return bps;
  } catch {
    return FALLBACK_BPS;
  }
}
