import { useLabel, useLanguage } from "@/app/Language";
import { playerRatio } from "@/components/player/landscape";
import overlay from "./SubtitleOverlay.module.scss";
import { useRef, useState, type PointerEvent } from "react";
import { Check, Languages, Minus, Plus, RotateCcw } from "lucide-react";
import type { TranslateJobSnapshot } from "@/api";
import { cx } from "@/lib/cx";
import { hasEnglishTrack, hasVietnameseTrack, translateStageLabel } from "@/pages/queue/chapterScan";
import { formatSubtitleOffset, type SubtitleState } from "./playback";
import {
  DEFAULT_SUBTITLE_STYLE,
  SUBTITLE_PRESETS,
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
  const local = useLabel();
  const vi = useLanguage().language === "vi";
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
      aria-label={inSheet ? undefined : local("Subtitle settings")}
      data-menu-panel={inSheet ? undefined : true}
      onClick={(e) => e.stopPropagation()}
    >
      <div className={styles.tabs} role="tablist" aria-label={local("Subtitle tabs")}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "tracks"}
          className={cx(styles.tab, tab === "tracks" && styles.tabActive)}
          onClick={() => setTab("tracks")}
        >
          {vi ? "Phụ đề" : "Subtitles"}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "style"}
          className={cx(styles.tab, tab === "style" && styles.tabActive)}
          onClick={() => setTab("style")}
        >
          {vi ? "Hiển thị" : "Appearance"}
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
              <span>{local("Off")}</span>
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
            {subtitles.tracks.length === 0 && <p className={styles.empty}>{local("No text subtitles in this file.")}</p>}
          </div>

          {showTranslateBox && (
            <div className={styles.translateSection}>
              {jobRunning && translateJob ? (
                <div className={styles.translateProgress}>
                  <div className={styles.translateHead}>
                    <span className={styles.translateLabel}>
                      <Languages aria-hidden />
                      {local(translateStageLabel(translateJob.stage))}
                      {translateJob.progress_text && ` (${translateJob.progress_text})`}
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
                    <span>{translateSubmitting ? local("Starting translation…") : local("Translate to Vietnamese (AI)")}</span>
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
                <span>{subtitles.localOnly ? (vi ? "Chỉ trên máy này" : "Only on this device") : local("Timing sync")}</span>
                <span className={styles.syncValue}>
                  {formatSubtitleOffset(subtitles.offsetMs)}
                  {subtitles.saving ? (vi ? " · đang lưu…" : " · saving…") : subtitles.dirty ? (vi ? " · chưa lưu" : " · unsaved") : ""}
                </span>
              </div>
              <div className={styles.syncRow}>
                <button type="button" className={styles.syncBtn} onClick={() => onNudgeSubtitle(-SUB_BIG_STEP_MS)}>
                  −0.5s
                </button>
                <button
                  type="button"
                  className={styles.syncBtn}
                  aria-label={local("Earlier by 0.1 seconds")}
                  onClick={() => onNudgeSubtitle(-SUB_STEP_MS)}
                >
                  <Minus aria-hidden />
                </button>
                <button
                  type="button"
                  className={styles.syncBtn}
                  aria-label={local("Later by 0.1 seconds")}
                  onClick={() => onNudgeSubtitle(SUB_STEP_MS)}
                >
                  <Plus aria-hidden />
                </button>
                <button type="button" className={styles.syncBtn} onClick={() => onNudgeSubtitle(SUB_BIG_STEP_MS)}>
                  +0.5s
                </button>
                {subtitles.offsetMs !== 0 && (
                  <button type="button" className={styles.syncReset} onClick={onResetSubtitle}>
                    {local("Reset")}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className={styles.stylePanel}>
          <div className={cx(styles.pills, styles.presets)} role="group" aria-label={vi ? "Mẫu phụ đề" : "Subtitle presets"}>
            {Object.entries(SUBTITLE_PRESETS).map(([name, preset]) => {
              const active = (Object.keys(preset) as (keyof SubtitleStyle)[]).every((key) => style[key] === preset[key]);
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={active}
                  className={cx(styles.pill, active && styles.pillActive)}
                  onClick={() => onStyleChange(preset)}
                >
                  {local(name)}
                </button>
              );
            })}
          </div>
          <div className={styles.previewStage} aria-hidden>
            <div
              className={cx(
                styles.previewStack,
                style.font === "oswald" && style.edge === "outline" && overlay.cinemaOutline,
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
              <span className={styles.previewLine}>{vi ? "Hành trình chỉ vừa bắt đầu." : "The journey is just beginning."}</span>
            </div>
          </div>

          <div className={styles.styleColumns}>
            <div className={styles.col}>
              <div className={styles.colTitle}>{vi ? "Chữ" : "Text"}</div>

              <MiniSlider
                label={vi ? "Cỡ chữ" : "Text size"}
                value={style.sizePct}
                min={75}
                max={175}
                step={5}
                unit="%"
                onChange={(v) => patch("sizePct", v)}
              />

              <PillRow<SubFont>
                label={vi ? "Phông chữ" : "Font"}
                value={style.font}
                options={[
                  { value: "oswald", label: "Oswald" },
                  { value: "sans", label: "Inter" },
                  { value: "serif", label: local("Serif") },
                  { value: "mono", label: local("Mono") },
                ]}
                onChange={(v) => patch("font", v)}
              />

              <PillRow<SubWeight>
                label={vi ? "Độ đậm" : "Weight"}
                value={style.weight}
                options={[
                  { value: "normal", label: vi ? "Thường" : "Regular" },
                  { value: "medium", label: vi ? "Vừa" : "Medium" },
                  { value: "bold", label: vi ? "Đậm" : "Bold" },
                ]}
                onChange={(v) => patch("weight", v)}
              />

              <div className={styles.row}>
                <span className={styles.rowLabel}>{vi ? "Màu chữ" : "Color"}</span>
                <div className={styles.swatches}>
                  {(
                    [
                      { value: "white", hex: "#ffffff", label: local("White") },
                      { value: "yellow", hex: "#ffe875", label: local("Yellow") },
                      { value: "cyan", hex: "#7ef0ff", label: local("Cyan") },
                      { value: "silver", hex: "#d4d8e2", label: local("Silver") },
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
                label={vi ? "Độ đục chữ" : "Text opacity"}
                value={style.textOpacity}
                min={70}
                max={100}
                step={5}
                unit="%"
                onChange={(v) => patch("textOpacity", v)}
              />

              <PillRow<SubEdge>
                label={vi ? "Viền chữ" : "Edge"}
                value={style.edge}
                options={[
                  { value: "none", label: vi ? "Không" : "None" },
                  { value: "shadow", label: vi ? "Bóng" : "Shadow" },
                  { value: "outline", label: vi ? "Viền" : "Outline" },
                ]}
                onChange={(v) => patch("edge", v)}
              />
            </div>

            <div className={styles.col}>
              <div className={styles.colTitle}>{vi ? "Nền và vị trí" : "Backdrop & Position"}</div>

              <PillRow<SubBackdropMode>
                label={vi ? "Nền" : "Backdrop"}
                value={style.backdropMode}
                options={[
                  { value: "none", label: vi ? "Không" : "None" },
                  { value: "line", label: vi ? "Từng dòng" : "Per-line" },
                  { value: "box", label: vi ? "Khối" : "Box" },
                ]}
                onChange={(v) => patch("backdropMode", v)}
              />

              {style.backdropMode !== "none" && (
                <>
                  <PillRow<SubBackdropPadding>
                    label={vi ? "Cỡ nền" : "Backdrop size"}
                    value={style.backdropPadding}
                    options={[
                      { value: "compact", label: vi ? "Nhỏ" : "Compact" },
                      { value: "normal", label: vi ? "Vừa" : "Normal" },
                      { value: "large", label: vi ? "Lớn" : "Large" },
                    ]}
                    onChange={(v) => patch("backdropPadding", v)}
                  />

                  <PillRow<SubBackdropWidth>
                    label={vi ? "Độ rộng" : "Max width"}
                    value={style.backdropWidth}
                    options={[
                      { value: "compact", label: "58%" },
                      { value: "standard", label: "76%" },
                      { value: "wide", label: "92%" },
                    ]}
                    onChange={(v) => patch("backdropWidth", v)}
                  />

                  <MiniSlider
                    label={vi ? "Độ đục nền" : "Backdrop opacity"}
                    value={style.backdropOpacity}
                    min={0}
                    max={100}
                    step={5}
                    unit="%"
                    onChange={(v) => patch("backdropOpacity", v)}
                  />

                  <PillRow<SubBackdropBlur>
                    label={vi ? "Làm mờ" : "Blur"}
                    value={style.backdropBlur}
                    options={[
                      { value: "off", label: vi ? "Tắt" : "Off" },
                      { value: "glass", label: vi ? "Kính" : "Glass" },
                    ]}
                    onChange={(v) => patch("backdropBlur", v)}
                  />

                  <PillRow<SubBackdropColor>
                    label={vi ? "Màu nền" : "Color"}
                    value={style.backdropColor}
                    options={[
                      { value: "black", label: vi ? "Đen" : "Black" },
                      { value: "charcoal", label: vi ? "Xám" : "Slate" },
                      { value: "navy", label: vi ? "Xanh đậm" : "Navy" },
                    ]}
                    onChange={(v) => patch("backdropColor", v)}
                  />
                </>
              )}

              <PillRow<SubPosition>
                label={vi ? "Vị trí" : "Position"}
                value={style.position}
                options={[
                  { value: "low", label: vi ? "Thấp" : "Low" },
                  { value: "medium", label: vi ? "Giữa" : "Mid" },
                  { value: "high", label: vi ? "Cao" : "High" },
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
            {vi ? "Khôi phục mặc định" : "Reset to defaults"}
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
    const ratio = playerRatio(el, e);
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
