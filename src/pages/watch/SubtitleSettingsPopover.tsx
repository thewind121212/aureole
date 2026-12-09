import { useRef, useState, type PointerEvent } from "react";
import { Check, Languages, Minus, Plus, RotateCcw } from "lucide-react";
import type { TranslateJobSnapshot } from "@/api";
import { cx } from "@/lib/cx";
import { hasEnglishTrack, hasVietnameseTrack, translateStageLabel } from "@/pages/queue/chapterScan";
import { formatSubtitleOffset, type SubtitleState } from "./playback";
import {
  DEFAULT_SUBTITLE_STYLE,
  type SubBackdropBlur,
  type SubBackdropColor,
  type SubBackdropMode,
  type SubBackdropPadding,
  type SubBackdropWidth,
  type SubColor,
  type SubEdge,
  type SubFont,
  type SubPosition,
  type SubtitleStyle,
  type SubWeight,
} from "./playerPrefs";
import { subtitleVars } from "./SubtitleOverlay";
import styles from "./SubtitleSettingsPopover.module.scss";

const SUB_STEP_MS = 100;
const SUB_BIG_STEP_MS = 500;

interface SubtitleSettingsPopoverProps {
  subtitles: SubtitleState;
  style: SubtitleStyle;
  onSelectSubtitle: (trackId: number | null) => void;
  onNudgeSubtitle: (deltaMs: number) => void;
  onResetSubtitle: () => void;
  onStyleChange: (next: SubtitleStyle) => void;
  translateConfigured?: boolean;
  translateJob?: TranslateJobSnapshot | null;
  translateSubmitting?: boolean;
  translateError?: string | null;
  onTranslateSubtitle?: () => void;
  /** Inside a sheet on a small player, which gives the frame and the size. */
  inSheet?: boolean;
}

export function SubtitleSettingsPopover({
  subtitles,
  style,
  onSelectSubtitle,
  onNudgeSubtitle,
  onResetSubtitle,
  onStyleChange,
  translateConfigured = false,
  translateJob = null,
  translateSubmitting = false,
  translateError = null,
  onTranslateSubtitle,
  inSheet = false,
}: SubtitleSettingsPopoverProps) {
  const [tab, setTab] = useState<"tracks" | "style">("tracks");

  const patch = <K extends keyof SubtitleStyle>(key: K, value: SubtitleStyle[K]) => {
    onStyleChange({ ...style, [key]: value });
  };

  const manyTracks = subtitles.tracks.length > 6;
  const wideLayout = tab === "style" || manyTracks;
  const hasVi = hasVietnameseTrack(subtitles.tracks);
  const hasEn = hasEnglishTrack(subtitles.tracks);
  const jobRunning = Boolean(
    translateJob &&
      (translateJob.status === "queued" || translateJob.status === "extracting" || translateJob.status === "running"),
  );
  const showTranslateBox =
    translateConfigured &&
    Boolean(onTranslateSubtitle) &&
    (jobRunning || translateSubmitting || (!hasVi && hasEn) || translateJob?.status === "error" || Boolean(translateError));

  return (
    <div
      className={cx(styles.popover, wideLayout && styles.popoverWide, inSheet && styles.inSheet)}
      role={inSheet ? undefined : "dialog"}
      aria-label={inSheet ? undefined : "Subtitle settings"}
      data-menu-panel={inSheet ? undefined : true}
      onClick={(e) => e.stopPropagation()}
    >
      <div className={styles.tabs} role="tablist" aria-label="Subtitle tabs">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "tracks"}
          className={cx(styles.tab, tab === "tracks" && styles.tabActive)}
          onClick={() => setTab("tracks")}
        >
          Subtitles
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "style"}
          className={cx(styles.tab, tab === "style" && styles.tabActive)}
          onClick={() => setTab("style")}
        >
          Appearance
        </button>
      </div>

      {tab === "tracks" ? (
        <div className={styles.panel}>
          <div className={cx(styles.trackGrid, manyTracks && styles.trackGridMulti)}>
            <button
              type="button"
              className={cx(styles.trackItem, subtitles.activeTrackId === null && styles.trackActive)}
              onClick={() => onSelectSubtitle(null)}
            >
              <span>Off</span>
              {subtitles.activeTrackId === null && <Check className={styles.check} aria-hidden />}
            </button>
            {subtitles.tracks.map((track) => {
              const active = track.track_id === subtitles.activeTrackId;
              return (
                <button
                  key={track.track_id}
                  type="button"
                  className={cx(styles.trackItem, active && styles.trackActive)}
                  onClick={() => onSelectSubtitle(track.track_id)}
                  title={track.label}
                >
                  <span className={styles.trackCopy}>
                    <span className={styles.trackLabel}>{track.label}</span>
                    {track.language && <span className={styles.trackLang}>{track.language.toUpperCase()}</span>}
                  </span>
                  {active && <Check className={styles.check} aria-hidden />}
                </button>
              );
            })}
            {subtitles.tracks.length === 0 && <p className={styles.empty}>No text subtitles in this file.</p>}
          </div>

          {showTranslateBox && (
            <div className={styles.translateSection}>
              {jobRunning && translateJob ? (
                <div className={styles.translateProgress}>
                  <div className={styles.translateHead}>
                    <span className={styles.translateLabel}>
                      <Languages aria-hidden />
                      {translateStageLabel(translateJob.stage, translateJob.progress_text)}
                    </span>
                    <span className={styles.translatePct}>{Math.round(translateJob.progress * 100)}%</span>
                  </div>
                  <div className={styles.translateBar}>
                    <div
                      className={styles.translateFill}
                      style={{ width: `${Math.max(4, Math.round(translateJob.progress * 100))}%` }}
                    />
                  </div>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    className={styles.translateBtn}
                    disabled={translateSubmitting}
                    onClick={onTranslateSubtitle}
                  >
                    <Languages aria-hidden />
                    <span>{translateSubmitting ? "Starting translation…" : "Translate to Vietnamese (AI)"}</span>
                  </button>
                  {(translateError || translateJob?.error) && (
                    <p className={styles.translateErr}>{translateError ?? translateJob?.error}</p>
                  )}
                </>
              )}
            </div>
          )}

          {subtitles.activeTrackId !== null && (
            <div className={styles.syncSection}>
              <div className={styles.syncHead}>
                <span>Timing sync</span>
                <span className={styles.syncValue}>
                  {formatSubtitleOffset(subtitles.offsetMs)}
                  {subtitles.saving ? " · saving…" : subtitles.dirty ? " · unsaved" : ""}
                </span>
              </div>
              <div className={styles.syncRow}>
                <button type="button" className={styles.syncBtn} onClick={() => onNudgeSubtitle(-SUB_BIG_STEP_MS)}>
                  −0.5s
                </button>
                <button
                  type="button"
                  className={styles.syncBtn}
                  aria-label="Earlier by 0.1 seconds"
                  onClick={() => onNudgeSubtitle(-SUB_STEP_MS)}
                >
                  <Minus aria-hidden />
                </button>
                <button
                  type="button"
                  className={styles.syncBtn}
                  aria-label="Later by 0.1 seconds"
                  onClick={() => onNudgeSubtitle(SUB_STEP_MS)}
                >
                  <Plus aria-hidden />
                </button>
                <button type="button" className={styles.syncBtn} onClick={() => onNudgeSubtitle(SUB_BIG_STEP_MS)}>
                  +0.5s
                </button>
                {subtitles.offsetMs !== 0 && (
                  <button type="button" className={styles.syncReset} onClick={onResetSubtitle}>
                    Reset
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className={styles.stylePanel}>
          <div className={styles.previewStage} aria-hidden>
            <div
              className={cx(
                styles.previewStack,
                style.backdropMode === "none"
                  ? styles.modeNone
                  : style.backdropMode === "line"
                    ? styles.modeLine
                    : styles.modeBox,
                style.edge === "none" ? styles.edgeNone : style.edge === "shadow" ? styles.edgeShadow : styles.edgeOutline,
                style.backdropBlur === "glass" && style.backdropMode !== "none" && style.backdropOpacity > 0 && styles.blur,
              )}
              style={subtitleVars(style)}
            >
              <span className={styles.previewLine}>“The journey is just beginning.”</span>
            </div>
          </div>

          <div className={styles.styleColumns}>
            <div className={styles.col}>
              <div className={styles.colTitle}>Text</div>

              <MiniSlider
                label="Text size"
                value={style.sizePct}
                min={75}
                max={175}
                step={5}
                unit="%"
                onChange={(v) => patch("sizePct", v)}
              />

              <PillRow<SubFont>
                label="Font"
                value={style.font}
                options={[
                  { value: "sans", label: "Sans" },
                  { value: "serif", label: "Serif" },
                  { value: "mono", label: "Mono" },
                ]}
                onChange={(v) => patch("font", v)}
              />

              <PillRow<SubWeight>
                label="Weight"
                value={style.weight}
                options={[
                  { value: "normal", label: "Regular" },
                  { value: "bold", label: "Bold" },
                ]}
                onChange={(v) => patch("weight", v)}
              />

              <div className={styles.row}>
                <span className={styles.rowLabel}>Color</span>
                <div className={styles.swatches}>
                  {(
                    [
                      { value: "white", hex: "#ffffff", label: "White" },
                      { value: "yellow", hex: "#ffe875", label: "Yellow" },
                      { value: "cyan", hex: "#7ef0ff", label: "Cyan" },
                      { value: "silver", hex: "#d4d8e2", label: "Silver" },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      aria-label={item.label}
                      aria-pressed={style.color === item.value}
                      className={cx(styles.swatch, style.color === item.value && styles.swatchActive)}
                      style={{ background: item.hex }}
                      onClick={() => patch("color", item.value as SubColor)}
                    />
                  ))}
                </div>
              </div>

              <MiniSlider
                label="Text opacity"
                value={style.textOpacity}
                min={70}
                max={100}
                step={5}
                unit="%"
                onChange={(v) => patch("textOpacity", v)}
              />

              <PillRow<SubEdge>
                label="Edge"
                value={style.edge}
                options={[
                  { value: "none", label: "None" },
                  { value: "shadow", label: "Shadow" },
                  { value: "outline", label: "Outline" },
                ]}
                onChange={(v) => patch("edge", v)}
              />
            </div>

            <div className={styles.col}>
              <div className={styles.colTitle}>Backdrop &amp; Position</div>

              <PillRow<SubBackdropMode>
                label="Backdrop"
                value={style.backdropMode}
                options={[
                  { value: "none", label: "None" },
                  { value: "line", label: "Per-line" },
                  { value: "box", label: "Box" },
                ]}
                onChange={(v) => patch("backdropMode", v)}
              />

              {style.backdropMode !== "none" && (
                <>
                  <PillRow<SubBackdropPadding>
                    label="Backdrop size"
                    value={style.backdropPadding}
                    options={[
                      { value: "compact", label: "Compact" },
                      { value: "normal", label: "Normal" },
                      { value: "large", label: "Large" },
                    ]}
                    onChange={(v) => patch("backdropPadding", v)}
                  />

                  <PillRow<SubBackdropWidth>
                    label="Max width"
                    value={style.backdropWidth}
                    options={[
                      { value: "compact", label: "58%" },
                      { value: "standard", label: "76%" },
                      { value: "wide", label: "92%" },
                    ]}
                    onChange={(v) => patch("backdropWidth", v)}
                  />

                  <MiniSlider
                    label="Backdrop opacity"
                    value={style.backdropOpacity}
                    min={0}
                    max={100}
                    step={5}
                    unit="%"
                    onChange={(v) => patch("backdropOpacity", v)}
                  />

                  <PillRow<SubBackdropBlur>
                    label="Blur"
                    value={style.backdropBlur}
                    options={[
                      { value: "off", label: "Off" },
                      { value: "glass", label: "Glass" },
                    ]}
                    onChange={(v) => patch("backdropBlur", v)}
                  />

                  <PillRow<SubBackdropColor>
                    label="Color"
                    value={style.backdropColor}
                    options={[
                      { value: "black", label: "Black" },
                      { value: "charcoal", label: "Slate" },
                      { value: "navy", label: "Navy" },
                    ]}
                    onChange={(v) => patch("backdropColor", v)}
                  />
                </>
              )}

              <PillRow<SubPosition>
                label="Position"
                value={style.position}
                options={[
                  { value: "low", label: "Low" },
                  { value: "medium", label: "Mid" },
                  { value: "high", label: "High" },
                ]}
                onChange={(v) => patch("position", v)}
              />
            </div>
          </div>

          <button
            type="button"
            className={styles.resetAll}
            onClick={() => onStyleChange(DEFAULT_SUBTITLE_STYLE)}
          >
            <RotateCcw aria-hidden />
            Reset to defaults
          </button>
        </div>
      )}
    </div>
  );
}

function PillRow<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className={styles.row}>
      <span className={styles.rowLabel}>{label}</span>
      <div className={styles.pills} role="group" aria-label={label}>
        {options.map((opt) => (
          <button
            key={opt.value}
            type="button"
            aria-pressed={value === opt.value}
            className={cx(styles.pill, value === opt.value && styles.pillActive)}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function MiniSlider({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  const pct = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));

  const updateFromPointer = (e: PointerEvent<HTMLDivElement>) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const raw = min + ratio * (max - min);
    const snapped = Math.round(raw / step) * step;
    onChange(Math.min(max, Math.max(min, snapped)));
  };

  return (
    <div className={styles.sliderRow}>
      <div className={styles.sliderHead}>
        <span className={styles.rowLabel}>{label}</span>
        <span className={styles.sliderVal}>
          {value}
          {unit}
        </span>
      </div>
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        className={cx(styles.slider, dragging && styles.sliderDragging)}
        onPointerDown={(e) => {
          e.stopPropagation();
          setDragging(true);
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromPointer(e);
        }}
        onPointerMove={(e) => {
          if (dragging) updateFromPointer(e);
        }}
        onPointerUp={(e) => {
          setDragging(false);
          try {
            e.currentTarget.releasePointerCapture(e.pointerId);
          } catch {}
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") {
            e.preventDefault();
            onChange(Math.max(min, value - step));
          } else if (e.key === "ArrowRight") {
            e.preventDefault();
            onChange(Math.min(max, value + step));
          }
        }}
      >
        <div className={styles.sliderTrack}>
          <div className={styles.sliderFill} style={{ width: `${pct}%` }} />
          <div className={styles.sliderThumb} style={{ left: `${pct}%` }} />
        </div>
      </div>
    </div>
  );
}
