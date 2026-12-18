import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import {
  HeadphoneOff,
  Headphones,
  Loader2,
  Mic,
  MicOff,
  PanelRightClose,
  PanelRightOpen,
  PhoneOff,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { RoomParticipant, UserId } from "@/api";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { cx } from "@/lib/cx";
import type { RoomVoiceController, VoicePeerState } from "./useRoomVoice";
import styles from "./RoomVoice.module.scss";

function isLinkGuest(userId: UserId): boolean {
  return userId < 0;
}

/**
 * Isolated mic level bar so periodic meter updates never re-render the parent dock or popup.
 */
function MicLevelMeter({
  active,
  micLevelRef,
}: {
  active: boolean;
  micLevelRef: RefObject<number>;
}) {
  const [level, setLevel] = useState(0);

  useEffect(() => {
    if (!active) {
      setLevel(0);
      return;
    }
    const id = window.setInterval(() => {
      setLevel(micLevelRef.current ?? 0);
    }, 120);
    return () => window.clearInterval(id);
  }, [active, micLevelRef]);

  return (
    <div className={styles.meterTrack} aria-hidden>
      <div className={styles.meterFill} style={{ width: `${level}%` }} />
    </div>
  );
}

export function RoomVoiceDock({
  vi,
  myId,
  members,
  voice,
  inFullscreen,
  onCollapseSidebar,
}: {
  vi: boolean;
  myId: UserId | null;
  members: RoomParticipant[];
  voice: RoomVoiceController;
  inFullscreen: boolean;
  onCollapseSidebar: () => void;
}) {
  const dockRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const draggingRef = useRef(false);
  const selectFocusedRef = useRef(false);

  const clearHoverTimers = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  useEffect(() => () => clearHoverTimers(), []);

  useEffect(() => {
    const onPointerUp = () => {
      draggingRef.current = false;
    };
    window.addEventListener("pointerup", onPointerUp, { capture: true });
    window.addEventListener("pointercancel", onPointerUp, { capture: true });
    return () => {
      window.removeEventListener("pointerup", onPointerUp, { capture: true });
      window.removeEventListener("pointercancel", onPointerUp, { capture: true });
    };
  }, []);

  // Click/tap outside or Escape closes the popup immediately everywhere.
  useEffect(() => {
    if (!voice.settingsOpen) return;
    const onOutsidePointerDown = (e: PointerEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        clearHoverTimers();
        voice.onSetSettingsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        clearHoverTimers();
        voice.onSetSettingsOpen(false);
      }
    };
    document.addEventListener("pointerdown", onOutsidePointerDown, { capture: true });
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onOutsidePointerDown, { capture: true });
      document.removeEventListener("keydown", onKey);
    };
  }, [voice.settingsOpen, voice.onSetSettingsOpen]);

  const handleDockPointerEnter = (e: ReactPointerEvent) => {
    if (e.pointerType !== "mouse") return;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const handleDockPointerLeave = (e: ReactPointerEvent) => {
    if (e.pointerType !== "mouse" || !voice.settingsOpen) return;
    if (dockRef.current && e.relatedTarget instanceof Node && dockRef.current.contains(e.relatedTarget)) {
      return;
    }
    if (draggingRef.current || selectFocusedRef.current) return;
    clearHoverTimers();
    closeTimerRef.current = window.setTimeout(() => {
      if (!draggingRef.current && !selectFocusedRef.current) {
        voice.onSetSettingsOpen(false);
      }
    }, 200);
  };

  const inVoiceMembers = members.filter((m) =>
    m.user_id === myId ? voice.joinState === "joined" : Boolean(voice.peers[m.user_id]?.joined),
  );
  const speakingMembers = inVoiceMembers.filter((m) =>
    m.user_id === myId
      ? voice.selfSpeaking && !voice.selfMuted && !voice.selfDeafened && !voice.selfListenOnly && !voice.selfHostMuted
      : Boolean(voice.peers[m.user_id]?.speaking && !voice.peers[m.user_id]?.muted && !voice.peers[m.user_id]?.hostMuted),
  );

  const micBlocked = voice.selfListenOnly || voice.selfHostMuted || voice.selfDeafened;
  const micEffectivelyMuted = voice.selfMuted || micBlocked;
  const isMicLive = voice.joinState === "joined" && !micEffectivelyMuted && (voice.inputMode === "vad" || voice.pttHolding);
  const isJoined = voice.joinState === "joined";
  const masterMuted = voice.selfDeafened || voice.voiceVolume === 0;

  const statusChip = (() => {
    if (voice.selfHostMuted) return { text: vi ? "Bị khóa mic" : "Host muted", cls: styles.statusMuted };
    if (voice.selfListenOnly) return { text: vi ? "Chỉ nghe" : "Listen only", cls: styles.statusWarn };
    if (voice.selfDeafened) return { text: vi ? "Tắt loa" : "Deafened", cls: styles.statusWarn };
    if (voice.inputMode === "ptt") {
      return voice.pttHolding
        ? { text: vi ? "Đang nói" : "Talking", cls: styles.statusLive }
        : { text: vi ? "Giữ Space" : "Hold Space", cls: "" };
    }
    if (voice.selfMuted) return { text: vi ? "Mic tắt" : "Muted", cls: styles.statusMuted };
    return { text: vi ? "Mic mở" : "Mic live", cls: styles.statusLive };
  })();

  const otherVoicePeers = inVoiceMembers.filter((m) => m.user_id !== myId);
  const hasCustomVol = otherVoicePeers.some((p) => {
    const st = voice.peers[p.user_id];
    return st && (st.localMuted || st.localVolume !== 100);
  });

  return (
    <div
      ref={dockRef}
      className={cx(styles.dock, isJoined && styles.dockLive)}
      data-testid="room-voice-dock"
      onPointerEnter={handleDockPointerEnter}
      onPointerLeave={handleDockPointerLeave}
    >
      <div className={styles.dockBar}>
        <div className={styles.dockLeft}>
          {inFullscreen && (
            <button
              type="button"
              className={styles.collapseSidebarBtn}
              aria-label={vi ? "Thu gọn khung trò chuyện" : "Collapse chat sidebar"}
              title={vi ? "Thu gọn khung bên (T)" : "Collapse sidebar (T)"}
              onClick={onCollapseSidebar}
            >
              <PanelRightClose aria-hidden />
            </button>
          )}

          {inVoiceMembers.length > 0 ? (
            <div className={styles.avatarStack} aria-hidden>
              {inVoiceMembers.slice(0, 3).map((m) => {
                const isSpk = speakingMembers.some((s) => s.user_id === m.user_id);
                return (
                  <span key={m.user_id} className={cx(styles.miniAv, isSpk && styles.miniAvSpeaking)}>
                    {isLinkGuest(m.user_id) ? (
                      Array.from(m.username)[0]?.toUpperCase() ?? "?"
                    ) : (
                      <UserAvatar userId={m.user_id} name={m.username} />
                    )}
                  </span>
                );
              })}
            </div>
          ) : (
            <span className={cx(styles.miniAv, styles.miniAvIdle)} aria-hidden>
              <Headphones />
            </span>
          )}

          <div className={styles.dockCopy}>
            <span className={styles.dockTitle}>
              {speakingMembers.length > 0 && (
                <span className={styles.eq} aria-hidden>
                  <span /><span /><span />
                </span>
              )}
              <span>
                {isJoined
                  ? speakingMembers.length > 0
                    ? speakingMembers.map((m) => m.username).join(", ")
                    : vi
                      ? `Trong thoại (${inVoiceMembers.length})`
                      : `In voice (${inVoiceMembers.length})`
                  : inVoiceMembers.length > 0
                    ? vi
                      ? `${inVoiceMembers.length} đang thoại`
                      : `${inVoiceMembers.length} in voice`
                    : vi
                      ? "Kênh thoại"
                      : "Voice chat"}
              </span>
            </span>
            {!isJoined && (
              <span className={styles.dockSub}>
                {inVoiceMembers.length > 0
                  ? inVoiceMembers.map((m) => m.username).join(", ")
                  : vi
                    ? "Nói chuyện khi xem phim"
                    : "Talk while watching"}
              </span>
            )}
          </div>
        </div>

        {!isJoined ? (
          <button
            key="voice-join-cta"
            type="button"
            className={cx(styles.joinBtn, styles.popIn)}
            disabled={voice.joinState === "connecting"}
            onClick={voice.onJoin}
          >
            {voice.joinState === "connecting" ? (
              <>
                <Loader2 className={styles.spinner} aria-hidden />
                <span>{vi ? "Đang nối…" : "Joining…"}</span>
              </>
            ) : (
              <>
                <Headphones aria-hidden />
                <span>{vi ? "Vào thoại" : "Join voice"}</span>
              </>
            )}
          </button>
        ) : (
          <span key="voice-status-chip" className={cx(styles.statusPill, styles.popIn, statusChip.cls)}>
            {statusChip.text}
          </span>
        )}
      </div>

      {/* Smooth animated join/leave body */}
      <div
        className={cx(styles.joinedCollapse, isJoined && styles.joinedCollapseOpen)}
        aria-hidden={!isJoined}
        inert={!isJoined}
      >
        <div className={styles.joinedCollapseInner}>
          <div className={styles.joinedBody}>
            <div className={styles.controlsRow}>
              <button
                type="button"
                className={cx(
                  styles.micPill,
                  isMicLive ? styles.micLive : styles.micMuted,
                  voice.selfSpeaking && isMicLive && styles.micSpeaking,
                )}
                disabled={voice.selfListenOnly || voice.selfHostMuted}
                aria-label={isMicLive ? (vi ? "Tắt mic" : "Mute mic") : vi ? "Bật mic" : "Unmute mic"}
                title={
                  voice.selfHostMuted
                    ? vi ? "Chủ phòng đã tắt mic của bạn" : "Muted by host"
                    : voice.selfListenOnly
                      ? vi ? "Chế độ chỉ nghe (không có micro)" : "Listen-only mode"
                      : isMicLive
                        ? vi ? "Tắt mic (Shift+M)" : "Mute mic (Shift+M)"
                        : vi ? "Bật mic (Shift+M)" : "Unmute mic (Shift+M)"
                }
                onClick={voice.onToggleMic}
              >
                {isMicLive ? <Mic aria-hidden /> : <MicOff aria-hidden />}
                <span>
                  {voice.selfHostMuted
                    ? vi ? "Bị tắt mic" : "Muted"
                    : voice.selfListenOnly
                      ? vi ? "Chỉ nghe" : "Listen only"
                      : isMicLive
                        ? "Mic"
                        : vi ? "Đang tắt" : "Muted"}
                </span>
              </button>

              <div className={styles.controlsRight}>
                <button
                  type="button"
                  className={cx(styles.ctrlBtn, voice.selfDeafened && styles.deafenOn)}
                  aria-label={voice.selfDeafened ? (vi ? "Bật lại tiếng thoại" : "Undeafen") : vi ? "Tắt tiếng mọi người" : "Deafen"}
                  title={voice.selfDeafened ? (vi ? "Bật lại loa thoại" : "Undeafen") : vi ? "Tắt loa thoại tạm thời" : "Deafen"}
                  onClick={voice.onToggleDeafen}
                >
                  {voice.selfDeafened ? <HeadphoneOff aria-hidden /> : <Headphones aria-hidden />}
                </button>

                <button
                  type="button"
                  className={cx(styles.ctrlBtn, voice.settingsOpen && styles.settingsOpen)}
                  aria-label={vi ? "Cài đặt thoại và âm lượng từng người" : "Voice mixer and mic settings"}
                  aria-expanded={voice.settingsOpen}
                  title={vi ? "Từng người & Micro" : "People volume & Mic"}
                  onClick={() => {
                    clearHoverTimers();
                    voice.onToggleSettings();
                  }}
                >
                  {voice.settingsOpen ? <X aria-hidden /> : <SlidersHorizontal aria-hidden />}
                </button>

                <button
                  type="button"
                  className={cx(styles.ctrlBtn, styles.leaveVoice)}
                  aria-label={vi ? "Rời kênh thoại" : "Leave voice"}
                  title={vi ? "Rời thoại" : "Leave voice"}
                  onClick={voice.onLeave}
                >
                  <PhoneOff aria-hidden />
                </button>
              </div>
            </div>

            <div className={styles.masterVol} title={vi ? "Âm lượng tổng của cả phòng thoại" : "Master voice volume for all users"}>
              <button
                type="button"
                className={cx(styles.masterMute, masterMuted && styles.masterMuteOn)}
                aria-label={masterMuted ? (vi ? "Bật lại âm lượng phòng thoại" : "Unmute room voice") : vi ? "Tắt tiếng cả phòng thoại" : "Mute room voice"}
                onClick={() => {
                  if (voice.selfDeafened) {
                    voice.onToggleDeafen();
                  } else {
                    voice.onChangeVoiceVolume(voice.voiceVolume === 0 ? 100 : 0);
                  }
                }}
              >
                {masterMuted ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}
              </button>
              <input
                type="range"
                className={styles.slider}
                min={0}
                max={150}
                value={masterMuted ? 0 : voice.voiceVolume}
                aria-label={vi ? "Âm lượng tổng cả phòng thoại" : "Master room voice volume"}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (voice.selfDeafened && v > 0) voice.onToggleDeafen();
                  voice.onChangeVoiceVolume(v);
                }}
              />
              <span className={styles.masterPct}>{masterMuted ? "0%" : `${voice.voiceVolume}%`}</span>
            </div>

            {voice.playbackBlocked && (
              <button
                type="button"
                className={styles.unlockAudioBtn}
                aria-label={vi ? "Nhấn để bật tiếng thoại" : "Tap to enable voice audio"}
                title={
                  vi
                    ? "Trình duyệt tạm khóa phát âm thanh sau khi tải lại trang"
                    : "Browser paused audio playback after reload"
                }
                onClick={voice.onUnlockPlaybackAudio}
              >
                <Volume2 aria-hidden />
                <span>{vi ? "Nhấn để bật tiếng thoại" : "Tap to enable voice audio"}</span>
              </button>
            )}

            {voice.inputMode === "ptt" && !micBlocked && (
              <button
                type="button"
                className={cx(styles.pttBtn, voice.pttHolding && styles.pttHolding)}
                onPointerDown={voice.onPttDown}
                onPointerUp={voice.onPttUp}
                onPointerLeave={voice.onPttUp}
                onPointerCancel={voice.onPttUp}
              >
                <Mic aria-hidden />
                <span>
                  {voice.pttHolding
                    ? vi ? "Đang nói…" : "Talking…"
                    : vi ? "Nhấn giữ để nói (Space)" : "Hold to talk (Space)"}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Floating Mixer & Settings Popup (click to open, click outside / hover out 200ms / Esc to close) */}
      <div
        className={cx(styles.popupWrap, isJoined && voice.settingsOpen && styles.popupWrapOpen)}
        aria-hidden={!(isJoined && voice.settingsOpen)}
        inert={!(isJoined && voice.settingsOpen)}
        onPointerDown={() => {
          draggingRef.current = true;
        }}
      >
        <div className={styles.popupCard}>
          <div className={styles.popupPanel}>
            <div className={styles.peerMix}>
              <div className={styles.peerMixHead}>
                <span className={styles.peerMixTitle}>
                  <span className={styles.settingLabel}>{vi ? "Âm lượng từng người" : "Individual volume"}</span>
                  <span className={styles.peerCount}>{otherVoicePeers.length}</span>
                </span>
                {hasCustomVol && (
                  <button type="button" className={styles.peerReset} onClick={voice.onResetPeerVolumes}>
                    {vi ? "Đặt lại" : "Reset"}
                  </button>
                )}
              </div>

              {otherVoicePeers.length > 0 ? (
                <div className={styles.peerList}>
                  {otherVoicePeers.map((peer) => {
                    const st = voice.peers[peer.user_id] ?? { joined: true, muted: false, localVolume: 100, localMuted: false };
                    const peerSpeaking = Boolean(st.speaking && !st.muted && !st.hostMuted);
                    const peerMutedMic = Boolean(st.muted || st.hostMuted);
                    const shownVol = st.localMuted ? 0 : st.localVolume;
                    return (
                      <div
                        key={peer.user_id}
                        className={cx(
                          styles.peerCard,
                          peerSpeaking && styles.peerCardSpeaking,
                          st.localMuted && styles.peerCardMuted,
                        )}
                      >
                        <div className={styles.peerTop}>
                          <div className={styles.peerId}>
                            <span className={cx(styles.peerAv, peerSpeaking && styles.peerAvSpeaking)} aria-hidden>
                              {isLinkGuest(peer.user_id) ? (
                                Array.from(peer.username)[0]?.toUpperCase() ?? "?"
                              ) : (
                                <UserAvatar userId={peer.user_id} name={peer.username} />
                              )}
                            </span>
                            <span className={styles.peerName} title={peer.username}>
                              {peer.username}
                            </span>
                            {peerSpeaking ? (
                              <span className={styles.eq} style={{ height: 10 }} aria-hidden>
                                <span /><span /><span />
                              </span>
                            ) : peerMutedMic ? (
                              <MicOff className={styles.peerMicOff} aria-hidden />
                            ) : null}
                          </div>
                          <span
                            className={cx(
                              styles.peerPct,
                              shownVol === 0 && styles.peerPctMuted,
                              shownVol > 100 && styles.peerPctBoost,
                            )}
                          >
                            {shownVol}%
                          </span>
                        </div>

                        <div className={styles.peerSliderRow}>
                          <button
                            type="button"
                            className={cx(styles.peerMuteBtn, (st.localMuted || shownVol === 0) && styles.peerMuteBtnOn)}
                            aria-label={
                              st.localMuted || shownVol === 0
                                ? vi ? `Bật tiếng ${peer.username}` : `Unmute ${peer.username}`
                                : vi ? `Tắt tiếng ${peer.username}` : `Mute ${peer.username}`
                            }
                            onClick={() => voice.onTogglePeerLocalMute(peer.user_id)}
                          >
                            {st.localMuted || shownVol === 0 ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}
                          </button>
                          <input
                            type="range"
                            className={styles.slider}
                            min={0}
                            max={150}
                            value={shownVol}
                            aria-label={vi ? `Âm lượng ${peer.username}` : `${peer.username} volume`}
                            onChange={(e) => voice.onChangePeerVolume(peer.user_id, Number(e.target.value))}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className={styles.peerEmpty}>
                  {vi ? "Chưa có ai khác trong kênh thoại." : "No one else in voice yet."}
                </div>
              )}
            </div>

            <div className={styles.popupDivider} />

            {voice.autoDuckSupported && (
              <div className={styles.settingRow}>
                <div>
                  <div className={styles.settingLabel}>{vi ? "Tự giảm tiếng phim" : "Auto-duck movie"}</div>
                  <div className={styles.dockSub}>{vi ? "Nhỏ tiếng phim khi có người nói" : "Lower movie when people talk"}</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={voice.autoDuck}
                  aria-label={vi ? "Tự giảm tiếng phim khi có người nói" : "Auto-duck movie when people talk"}
                  className={styles.switchBtn}
                  onClick={voice.onToggleAutoDuck}
                />
              </div>
            )}

            <div className={styles.settingStack}>
              <span className={styles.settingLabel}>{vi ? "Chế độ micro" : "Mic mode"}</span>
              <div className={styles.seg} role="radiogroup" aria-label={vi ? "Chế độ micro" : "Mic mode"}>
                <button
                  type="button"
                  className={cx(styles.segBtn, voice.inputMode === "vad" && styles.segBtnActive)}
                  onClick={() => voice.onChangeInputMode("vad")}
                >
                  {vi ? "Mở liên tục" : "Open mic"}
                </button>
                <button
                  type="button"
                  className={cx(styles.segBtn, voice.inputMode === "ptt" && styles.segBtnActive)}
                  onClick={() => voice.onChangeInputMode("ptt")}
                >
                  {vi ? "Nhấn giữ nói" : "Push-to-talk"}
                </button>
              </div>
            </div>

            {!voice.selfListenOnly && (
              <div className={styles.settingStack}>
                <span className={styles.settingLabel}>{vi ? "Micro đầu vào" : "Microphone"}</span>
                {voice.availableMics.length > 0 && (
                  <select
                    className={styles.micSelect}
                    value={voice.micDeviceId}
                    onFocus={() => {
                      selectFocusedRef.current = true;
                    }}
                    onBlur={() => {
                      selectFocusedRef.current = false;
                    }}
                    onChange={(e) => {
                      selectFocusedRef.current = false;
                      voice.onChangeMicDevice(e.target.value);
                    }}
                    aria-label={vi ? "Chọn micro" : "Select microphone"}
                  >
                    {voice.availableMics.map((dev) => (
                      <option key={dev.deviceId} value={dev.deviceId}>
                        {dev.label}
                      </option>
                    ))}
                  </select>
                )}
                <MicLevelMeter
                  active={
                    isJoined &&
                    voice.settingsOpen &&
                    !voice.selfMuted &&
                    !voice.selfDeafened &&
                    !voice.selfListenOnly &&
                    !voice.selfHostMuted
                  }
                  micLevelRef={voice.micLevelRef}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function RoomFloatingVoice({
  vi,
  myId,
  members,
  voice,
  sidebarOpen,
  inFullscreen,
  onOpenSidebar,
}: {
  vi: boolean;
  myId: UserId | null;
  members: RoomParticipant[];
  voice: RoomVoiceController;
  sidebarOpen: boolean;
  inFullscreen: boolean;
  onOpenSidebar: () => void;
}) {
  if (sidebarOpen) return null;

  const inVoiceMembers = members.filter((m) =>
    m.user_id === myId ? voice.joinState === "joined" : Boolean(voice.peers[m.user_id]?.joined),
  );
  const speakingMembers = inVoiceMembers.filter((m) =>
    m.user_id === myId
      ? voice.selfSpeaking && !voice.selfMuted && !voice.selfDeafened && !voice.selfListenOnly && !voice.selfHostMuted
      : Boolean(voice.peers[m.user_id]?.speaking && !voice.peers[m.user_id]?.muted && !voice.peers[m.user_id]?.hostMuted),
  );

  const micBlocked = voice.selfListenOnly || voice.selfHostMuted || voice.selfDeafened;
  const isMicLive = voice.joinState === "joined" && !voice.selfMuted && !micBlocked && (voice.inputMode === "vad" || voice.pttHolding);
  const activeSpeaker = speakingMembers[0] ?? null;

  return (
    <div
      className={cx(styles.floatCluster, activeSpeaker && styles.floatClusterSpeaking)}
      data-testid="room-floating-voice"
    >
      {voice.joinState !== "joined" ? (
        <button
          key="float-voice-join"
          type="button"
          className={cx(styles.floatVoiceJoin, styles.popIn)}
          disabled={voice.joinState === "connecting"}
          onClick={voice.onJoin}
          title={vi ? "Tham gia kênh thoại" : "Join voice chat"}
        >
          {voice.joinState === "connecting" ? (
            <>
              <Loader2 className={styles.spinner} aria-hidden />
              <span>{vi ? "Đang nối…" : "Joining…"}</span>
            </>
          ) : (
            <>
              <Headphones aria-hidden />
              <span>{vi ? "Vào thoại" : "Join voice"}</span>
              {inVoiceMembers.length > 0 && <span className={styles.floatCountDot}>{inVoiceMembers.length}</span>}
            </>
          )}
        </button>
      ) : (
        <>
          {voice.playbackBlocked && (
            <button
              key="float-voice-unlock"
              type="button"
              className={cx(styles.floatUnlockAudioBtn, styles.popIn)}
              aria-label={vi ? "Nhấn để bật tiếng thoại" : "Tap to enable voice audio"}
              title={
                vi
                  ? "Trình duyệt tạm khóa phát âm thanh sau khi tải lại trang"
                  : "Browser paused audio playback after reload"
              }
              onClick={voice.onUnlockPlaybackAudio}
            >
              <Volume2 aria-hidden />
              <span>{vi ? "Nhấn để bật tiếng thoại" : "Tap to enable voice audio"}</span>
            </button>
          )}
          <div key="float-voice-live" className={cx(styles.floatVoicePill, styles.popIn)}>
          <div className={styles.floatSpeakerChip}>
            {activeSpeaker ? (
              <>
                <span className={cx(styles.miniAv, styles.miniAvSpeaking)} style={{ width: 24, height: 24, fontSize: 10 }}>
                  {isLinkGuest(activeSpeaker.user_id) ? (
                    Array.from(activeSpeaker.username)[0]?.toUpperCase() ?? "?"
                  ) : (
                    <UserAvatar userId={activeSpeaker.user_id} name={activeSpeaker.username} />
                  )}
                </span>
                <span className={styles.eq} aria-hidden>
                  <span /><span /><span />
                </span>
                <span className={styles.floatSpeakerName}>{activeSpeaker.username}</span>
              </>
            ) : (
              <>
                <Headphones aria-hidden />
                <span className={styles.floatSpeakerName}>
                  {voice.selfHostMuted
                    ? vi ? "Bị tắt mic" : "Host muted"
                    : voice.selfListenOnly
                      ? vi ? "Chỉ nghe" : "Listen only"
                      : isMicLive
                        ? vi ? "Mic mở" : "Mic live"
                        : vi ? "Mic tắt" : "Muted"}
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            className={cx(styles.floatPillBtn, isMicLive ? styles.floatPillMicLive : styles.floatPillMicMuted)}
            disabled={voice.selfListenOnly || voice.selfHostMuted}
            aria-label={isMicLive ? (vi ? "Tắt mic" : "Mute mic") : vi ? "Bật mic" : "Unmute mic"}
            title={isMicLive ? (vi ? "Tắt mic (Shift+M)" : "Mute mic (Shift+M)") : vi ? "Bật mic (Shift+M)" : "Unmute mic (Shift+M)"}
            onClick={voice.onToggleMic}
          >
            {isMicLive ? <Mic aria-hidden /> : <MicOff aria-hidden />}
          </button>

          <button
            type="button"
            className={cx(styles.floatPillBtn, styles.floatPillLeave)}
            aria-label={vi ? "Rời kênh thoại" : "Leave voice"}
            title={vi ? "Rời thoại" : "Leave voice"}
            onClick={voice.onLeave}
          >
            <PhoneOff aria-hidden />
          </button>
        </div>
        </>
      )}

      <button
        type="button"
        className={styles.expandChatBtn}
        onClick={onOpenSidebar}
        aria-label={vi ? "Mở khung trò chuyện và thoại" : "Open chat and voice sidebar"}
        title={inFullscreen ? (vi ? "Mở khung bên trong Toàn màn hình (T)" : "Open sidebar in Fullscreen (T)") : vi ? "Mở khung bên (T)" : "Open sidebar (T)"}
      >
        <PanelRightOpen aria-hidden />
        <span>{vi ? "Chat" : "Chat"}</span>
      </button>
    </div>
  );
}

export function VoiceHostMuteButton({
  vi,
  member,
  isSelf,
  isHost,
  peerState,
  onToggleHostMute,
}: {
  vi: boolean;
  member: RoomParticipant;
  isSelf: boolean;
  isHost: boolean;
  peerState: VoicePeerState | undefined;
  onToggleHostMute: () => void;
}) {
  if (!peerState?.joined || !isHost || isSelf) return null;

  return (
    <button
      type="button"
      className={cx(styles.hostMuteBtn, peerState.hostMuted && styles.hostMuteBtnOn)}
      aria-label={
        peerState.hostMuted
          ? vi ? `Cho phép ${member.username} bật mic` : `Allow ${member.username} mic`
          : vi ? `Tắt mic ${member.username}` : `Mute ${member.username}`
      }
      title={
        peerState.hostMuted
          ? vi ? `Bỏ khóa mic ${member.username}` : `Unmute ${member.username}`
          : vi ? `Tắt mic ${member.username}` : `Server mute ${member.username}`
      }
      onClick={onToggleHostMute}
    >
      {peerState.hostMuted ? <Mic aria-hidden /> : <MicOff aria-hidden />}
    </button>
  );
}
