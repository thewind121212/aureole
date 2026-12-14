import "@fontsource-variable/oswald";
import type { CSSProperties, ReactNode } from "react";
import { cx } from "@/lib/cx";
import type { SubtitleStyle } from "./playerPrefs";
import styles from "./SubtitleOverlay.module.scss";

const TEXT_COLORS: Record<SubtitleStyle["color"], string> = {
  white: "255, 255, 255",
  yellow: "255, 232, 117",
  cyan: "126, 240, 255",
  silver: "212, 216, 226",
};

const BACKDROP_COLORS: Record<SubtitleStyle["backdropColor"], string> = {
  black: "5, 6, 10",
  charcoal: "24, 26, 36",
  navy: "12, 18, 38",
};

const FONT_FAMILIES: Record<SubtitleStyle["font"], string> = {
  oswald: '"Oswald Variable", "Inter Variable", sans-serif',
  sans: '"Inter Variable", "Inter", system-ui, -apple-system, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, "JetBrains Mono", Menlo, monospace',
};

const MAX_WIDTHS: Record<SubtitleStyle["backdropWidth"], string> = {
  compact: "58%",
  standard: "76%",
  wide: "92%",
};

const PADDINGS: Record<SubtitleStyle["backdropPadding"], string> = {
  compact: "0.14em 0.42em",
  normal: "0.26em 0.62em",
  large: "0.42em 0.92em",
};

/** Render safe inline VTT tags (<i>, <b>, <u>) and strip any other markup. */
function renderCueText(raw: string): ReactNode {
  const cleaned = raw.replace(/<\/?(?!i\b|b\b|u\b)[^>]+>/gi, "");
  const parts = cleaned.split(/(<\/?(?:i|b|u)>)/gi);
  let italic = false;
  let bold = false;
  let underline = false;

  return parts.map((part, idx) => {
    const lower = part.toLowerCase();
    if (lower === "<i>") {
      italic = true;
      return null;
    }
    if (lower === "</i>") {
      italic = false;
      return null;
    }
    if (lower === "<b>") {
      bold = true;
      return null;
    }
    if (lower === "</b>") {
      bold = false;
      return null;
    }
    if (lower === "<u>") {
      underline = true;
      return null;
    }
    if (lower === "</u>") {
      underline = false;
      return null;
    }
    if (!part) return null;
    let node: ReactNode = part;
    if (underline) node = <u key={`u-${idx}`}>{node}</u>;
    if (italic) node = <em key={`i-${idx}`}>{node}</em>;
    if (bold) node = <strong key={`b-${idx}`}>{node}</strong>;
    return <span key={idx}>{node}</span>;
  });
}

export function subtitleVars(style: SubtitleStyle): CSSProperties {
  const textRgb = TEXT_COLORS[style.color];
  const bgRgb = BACKDROP_COLORS[style.backdropColor];
  const bgAlpha = style.backdropMode === "none" ? 0 : style.backdropOpacity / 100;
  return {
    "--sub-scale": String(style.sizePct / 100),
    "--sub-font": FONT_FAMILIES[style.font],
    "--sub-weight": style.weight === "medium" ? "460" : style.weight === "bold" ? "650" : style.font === "oswald" ? "400" : "450",
    "--sub-base": style.font === "oswald" ? "clamp(17px, min(3.6cqw, 6.4cqh), 96px)" : undefined,
    "--sub-preview": style.font === "oswald" ? "1.32rem" : undefined,
    "--sub-gap": style.font === "oswald" ? "0" : undefined,
    "--sub-color": `rgba(${textRgb}, ${style.textOpacity / 100})`,
    "--sub-bg": `rgba(${bgRgb}, ${bgAlpha})`,
    "--sub-pad": PADDINGS[style.backdropPadding],
    "--sub-max-w": MAX_WIDTHS[style.backdropWidth],
  } as CSSProperties;
}

interface SubtitleOverlayProps {
  cues: readonly string[];
  style: SubtitleStyle;
  /** True while HUD / bottom progress bar is shown: smoothly lifts captions above it. */
  lifted: boolean;
  /** How far up from the player's bottom captions must sit, such as above an open episode row. */
  clearance?: number;
  /** Keeps captions clear of a menu panel on the right of a small player, so changes can be seen. */
  sideOpen?: boolean;
}

export function SubtitleOverlay({ cues, style, lifted, clearance = 0, sideOpen = false }: SubtitleOverlayProps) {
  if (cues.length === 0) return null;

  const lines = cues.flatMap((cue) => cue.split(/\r?\n/).filter((l) => l.trim().length > 0));
  if (lines.length === 0) return null;

  const vars = subtitleVars(style);

  const posClass =
    style.position === "low" ? styles.posLow : style.position === "medium" ? styles.posMedium : styles.posHigh;
  const modeClass =
    style.backdropMode === "none" ? styles.modeNone : style.backdropMode === "line" ? styles.modeLine : styles.modeBox;
  const edgeClass =
    style.edge === "none" ? styles.edgeNone : style.edge === "shadow" ? styles.edgeShadow : styles.edgeOutline;

  return (
    <div
      className={cx(
        styles.layer,
        posClass,
        lifted && styles.lifted,
        sideOpen && styles.sideOpen,
      )}
      style={lifted && clearance > 0 ? { ...vars, transform: `translateY(-${clearance}px)` } : vars}
      aria-live="off"
    >
      <div
        className={cx(
          styles.stack,
          style.font === "oswald" && style.edge === "outline" && styles.cinemaOutline,
          modeClass,
          edgeClass,
          style.backdropBlur === "glass" && style.backdropMode !== "none" && style.backdropOpacity > 0 && styles.blur,
        )}
      >
        {lines.map((line, i) => (
          <span key={`${i}:${line}`} className={styles.line}>
            {renderCueText(line)}
          </span>
        ))}
      </div>
    </div>
  );
}
