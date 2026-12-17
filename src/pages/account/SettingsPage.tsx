import { saveTrailerAutoplay, useAutoplayTrailers } from "@/components/media/trailerPrefs";
import { Local, useLanguage } from "@/app/Language";
import { useState } from "react";
import { CircleUserRound, Languages, LogOut, MonitorPlay, ShieldCheck } from "lucide-react";
import { useSignOut } from "@/app/useSignOut";
import { useCurrentUser } from "@/app/CurrentUser";
import { offersQuality } from "@/app/permissions";
import { Button } from "@/components/ui/Button";
import { SelectMenu } from "@/components/ui/SelectMenu";
import { UserAvatar } from "@/components/ui/UserAvatar";
import {
  PLAYBACK_SPEEDS,
  QUALITY_OPTIONS,
  readPlayerPrefs,
  saveViewerQuality,
  usePlayerPrefs,
  useViewerQuality,
  writePlayerPrefs,
} from "../watch/playerPrefs";
import { PasswordForm } from "./PasswordForm";
import styles from "./SettingsPage.module.scss";

const speeds = PLAYBACK_SPEEDS.map((rate) => ({ value: String(rate), label: rate === 1 ? "Normal" : rate + "×" }));

function PlaybackSettings() {
  const vi = useLanguage().language === "vi";
  // Both re-read storage after a save, so a refused save leaves the old choice showing.
  const autoplay = useAutoplayTrailers();
  const prefs = usePlayerPrefs();
  const { user, maxQuality } = useCurrentUser();
  const quality = useViewerQuality(user?.id);
  // The file's own size is unknown here, so "Original" shows only to accounts without a limit.
  const qualities = QUALITY_OPTIONS.filter((option) => offersQuality(option.value, maxQuality, 0));
  const [failed, setFailed] = useState(false);
  function updateRate(rate: number) {
    writePlayerPrefs({ ...readPlayerPrefs(), rate });
    setFailed(readPlayerPrefs().rate !== rate);
  }
  return (
    <section className={styles.card}>
      <h2>
        <MonitorPlay aria-hidden />
        <Local text="Playback" />{" "}
      </h2>
      <div className={styles.row}>
        <Local text="Video quality" />{" "}
        <SelectMenu
          label="Video quality"
          options={qualities}
          value={qualities.some((option) => option.value === quality) ? quality : "auto"}
          searchable={false}
          onChange={(value) => setFailed(!saveViewerQuality(user?.id, value))}
        />
      </div>
      <div className={styles.row}>
        <Local text="Speed" />{" "}
        <SelectMenu
          label="Speed"
          options={speeds}
          value={String(prefs.rate)}
          searchable={false}
          onChange={(rate) => updateRate(Number(rate))}
        />
      </div>
      <div className={styles.row}>
        <Local text="Trailer" />
        <SelectMenu
          label={vi ? "Đoạn giới thiệu" : "Trailer"}
          options={[
            { value: "on", label: vi ? "Tự phát · Tắt tiếng" : "Autoplay muted" },
            { value: "off", label: vi ? "Chỉ khi bấm" : "Play on tap" },
          ]}
          value={autoplay ? "on" : "off"}
          searchable={false}
          onChange={(value) => setFailed(!saveTrailerAutoplay(value === "on"))}
        />
      </div>
      {failed && <p role="alert">This browser couldn’t save your preferences.</p>}
    </section>
  );
}

export function SettingsPage() {
  const { language, change, failed } = useLanguage();
  const { user, isSuperAdmin } = useCurrentUser();
  const [password, setPassword] = useState<"closed" | "open" | "saved">("closed");
  const { logout, signOut } = useSignOut();
  if (!user) return null;
  return (
    <div className={styles.page}>
      <h1>
        <Local text="Settings" />
      </h1>
      <div className={styles.grid}>
        <div className={styles.column}>
          <section className={styles.card}>
            <h2>
              <CircleUserRound aria-hidden />
              <Local text="Profile" />{" "}
            </h2>
            <div className={styles.identity}>
              <UserAvatar userId={user.id} name={user.name} />
              <div>
                <strong>{user.name}</strong>
                <p>
                  <Local text={isSuperAdmin ? "Server owner" : "Member"} />
                </p>
              </div>
            </div>
            <div className={styles.row}>
              <Local text="Joined" />{" "}
              <span>{new Date(user.created_at * 1000).toLocaleDateString(language, { dateStyle: "medium" })}</span>
            </div>
          </section>
          <section className={styles.card}>
            <h2>
              <Languages aria-hidden />
              {language === "vi" ? "Ngôn ngữ" : "Language"}
            </h2>
            <div className={styles.row}>
              {language === "vi" ? "Nội dung phim" : "Movie content"}
              <SelectMenu
                label="Language / Ngôn ngữ"
                value={language}
                options={[
                  { value: "vi", label: "Tiếng Việt" },
                  { value: "en", label: "English" },
                ]}
                onChange={change}
              />
            </div>
            <p>
              {language === "vi"
                ? "Áp dụng cho tên phim, mô tả và tiểu sử trên trình duyệt này. Một số nội dung được dịch tự động."
                : "Applies to titles, descriptions and biographies in this browser. Some content is machine translated."}
            </p>
            {failed && (
              <p role="alert">{language === "vi" ? "Không thể lưu lựa chọn." : "Couldn’t save your language."}</p>
            )}
          </section>
          <PlaybackSettings />
        </div>
        <section className={styles.card}>
          <h2>
            <ShieldCheck aria-hidden />
            <Local text="Security" />{" "}
          </h2>
          <h3>
            <Local text="Password" />
          </h3>
          {password === "open" ? (
            <PasswordForm onSaved={() => setPassword("saved")} onCancel={() => setPassword("closed")} />
          ) : (
            <>
              {password === "saved" ? (
                <p role="status">Password changed. Other devices have been signed out.</p>
              ) : (
                <p>
                  <Local text="Changing your password signs you out on all other devices." />
                </p>
              )}
              <Button variant="secondary" disabled={logout === "pending"} onClick={() => setPassword("open")}>
                Change password
              </Button>
            </>
          )}
          {password !== "open" && (
            <div className={styles.session}>
              <h3>
                <Local text="Current session" />
              </h3>
              <p>
                <Local text="Sign out of Aureole in this browser." />
              </p>
              <Button variant="secondary" icon={LogOut} disabled={logout === "pending"} onClick={signOut}>
                {logout === "pending" ? "Signing out…" : "Sign out"}
              </Button>
              {logout === "failed" && <p role="alert">Couldn’t sign out. Check your connection and try again.</p>}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
