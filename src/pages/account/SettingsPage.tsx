import { autoplayTrailers, saveTrailerAutoplay } from "@/components/media/trailerPrefs";
import { Local, useLanguage } from "@/app/Language";
import { useState } from "react";
import { CircleUserRound, Languages, LogOut, MonitorPlay, ShieldCheck, Users } from "lucide-react";
import { useSignOut } from "@/app/useSignOut";
import { useCurrentUser } from "@/app/CurrentUser";
import { paths } from "@/app/paths";
import { Button, ButtonLink } from "@/components/ui/Button";
import { SelectMenu } from "@/components/ui/SelectMenu";
import { UserAvatar } from "@/components/ui/UserAvatar";
import {
  PLAYBACK_SPEEDS,
  QUALITY_OPTIONS,
  readPlayerPrefs,
  writePlayerPrefs,
  type PlayerPrefs,
} from "../watch/playerPrefs";
import { PasswordForm } from "./PasswordForm";
import styles from "./SettingsPage.module.scss";

const speeds = PLAYBACK_SPEEDS.map((rate) => ({ value: String(rate), label: rate === 1 ? "Normal" : rate + "×" }));

function PlaybackSettings() {
  const vi = useLanguage().language === "vi";
  const [autoplay, setAutoplay] = useState(autoplayTrailers);
  const [prefs, setPrefs] = useState(readPlayerPrefs);
  const [failed, setFailed] = useState(false);
  function update(change: Partial<PlayerPrefs>) {
    const next = { ...readPlayerPrefs(), ...change };
    writePlayerPrefs(next);
    const saved = readPlayerPrefs();
    setPrefs(saved);
    setFailed(saved.rate !== next.rate || saved.quality !== next.quality);
  }
  return (
    <section className={styles.card}>
      <h2>
        <MonitorPlay aria-hidden />
        <Local text="Playback" />{" "}
      </h2>
      <p>
        <Local text="Saved in this browser for library playback." />
      </p>
      <div className={styles.row}>
        <Local text="Video quality" />{" "}
        <SelectMenu
          label="Video quality"
          options={QUALITY_OPTIONS}
          value={prefs.quality}
          searchable={false}
          onChange={(quality) => update({ quality })}
        />
      </div>
      <div className={styles.row}>
        <Local text="Speed" />{" "}
        <SelectMenu
          label="Speed"
          options={speeds}
          value={String(prefs.rate)}
          searchable={false}
          onChange={(rate) => update({ rate: Number(rate) })}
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
          onChange={(value) => {
            const saved = saveTrailerAutoplay(value === "on");
            setFailed(!saved);
            if (saved) setAutoplay(value === "on");
          }}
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
            {isSuperAdmin && (
              <ButtonLink variant="secondary" icon={Users} to={paths.admin}>
                Manage users
              </ButtonLink>
            )}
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
