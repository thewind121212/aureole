import { useState } from "react";
import type { LiveChannel } from "@/api";
import { cx } from "@/lib/cx";
import styles from "./ChannelLogo.module.scss";

interface ChannelLogoProps {
  channel: LiveChannel;
  size?: "sm" | "md" | "lg";
  className?: string;
}

/** The channel's logo on a dark tile, or its name when it has none. */
export function ChannelLogo({ channel, size = "md", className }: ChannelLogoProps) {
  const [failed, setFailed] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const showImage = channel.logo && failed !== channel.logo;
  return (
    <span className={cx(styles.tile, styles[size], className)} aria-hidden>
      {showImage ? (
        <img
          src={channel.logo ?? undefined}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          className={cx(loaded === channel.logo && styles.loaded)}
          onLoad={() => setLoaded(channel.logo)}
          onError={() => setFailed(channel.logo)}
        />
      ) : (
        <span className={styles.fallback}>{shortName(channel.name)}</span>
      )}
    </span>
  );
}

/** "Vietnam Today HD" -> "Vietnam Today" */
function shortName(name: string): string {
  return name.replace(/\s+(HD|SD|FHD|4K)$/i, "").trim() || name;
}
