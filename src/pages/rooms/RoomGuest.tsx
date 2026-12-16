import { createContext, use, useEffect, useState, type FormEvent } from "react";
import { DoorOpen, LogIn, RotateCw, UserRound } from "lucide-react";
import { Link, Outlet, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { api, ApiError, type RoomGuestPreview, type UserId } from "@/api";
import { useCurrentUser } from "@/app/CurrentUser";
import { LanguageProvider, useLanguage } from "@/app/Language";
import { paths } from "@/app/paths";
import { RequireAccount } from "@/app/RequireAccount";
import { SessionCacheProvider } from "@/app/SessionCache";
import { Logo } from "@/components/brand/Logo";
import { FullPageLoader } from "@/components/feedback/FullPageLoader";
import { Notice } from "@/components/feedback/Notice";
import { AppShell } from "@/components/layout/AppShell";
import { fullScreenOnlyBrowser, stayedInApp } from "@/components/player/inAppBrowser";
import { NowPlayingProvider } from "@/components/player/NowPlaying";
import { Button } from "@/components/ui/Button";
import { OpenInSafari } from "./OpenInSafari";
import { RoomStandbyArt } from "./RoomStandbyArt";
import styles from "./RoomGuest.module.scss";

/** Who a link guest is in the room they opened; `null` for an account. */
export interface RoomGuest {
  userId: UserId;
  name: string;
}

const RoomGuestContext = createContext<RoomGuest | null>(null);

/** The link guest viewing this room, or `null` when someone signed in is. */
export function useRoomGuest(): RoomGuest | null {
  return use(RoomGuestContext);
}

const NAME_KEY = "aureole.roomGuestName";
const NAME_MAX_CHARS = 32;

function rememberedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

function rememberName(name: string) {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // Private mode: the name is asked again next time.
  }
}

/**
 * A watch room's address. Signed in, it opens inside the app like every page.
 * Signed out, the link still works: the visitor types a name and asks to join,
 * and sees the room under a bare header, with chat only.
 */
export function RoomGate() {
  const { status } = useCurrentUser();
  if (status === "loading") return <FullPageLoader label="Opening Watch Room" />;
  if (status === "signed_out") return <GuestRoomShell />;
  return (
    <RequireAccount>
      <AppShell />
    </RequireAccount>
  );
}

function GuestRoomShell() {
  return (
    <SessionCacheProvider>
      <LanguageProvider account={0}>
        <NowPlayingProvider>
          <header className={styles.header}>
            <Logo className={styles.logo} />
          </header>
          <main id="main" className={styles.main}>
            <GuestRoomEntry />
          </main>
        </NowPlayingProvider>
      </LanguageProvider>
    </SessionCacheProvider>
  );
}

type Entry =
  | { kind: "loading" }
  | { kind: "failed"; status: number; message: string }
  | { kind: "ready"; preview: RoomGuestPreview };

function GuestRoomEntry() {
  const { roomId = "" } = useParams();
  const [searchParams] = useSearchParams();
  const inviteCode = searchParams.get("invite");
  const navigate = useNavigate();
  const location = useLocation();
  const vi = useLanguage().language === "vi";
  const [entry, setEntry] = useState<Entry>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [guest, setGuest] = useState<RoomGuest | null>(null);
  const [name, setName] = useState(rememberedName);
  const [sending, setSending] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  // Inside Zalo, move to Safari before knocking: the guest pass lives in this browser's cookies.
  const [askSafari, setAskSafari] = useState(() => fullScreenOnlyBrowser && !stayedInApp());

  useEffect(() => {
    const controller = new AbortController();
    setEntry({ kind: "loading" });
    api.roomGuestPreview(roomId, inviteCode, controller.signal).then(
      (preview) => {
        if (controller.signal.aborted) return;
        setEntry({ kind: "ready", preview });
        const known = preview.guest;
        if (known && (known.access_state === "admitted" || known.access_state === "pending")) {
          setGuest({ userId: known.user_id, name: known.name });
        }
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setEntry({
          kind: "failed",
          status: error instanceof ApiError ? error.status : 0,
          message: error instanceof Error ? error.message : String(error),
        });
      },
    );
    return () => controller.abort();
  }, [roomId, inviteCode, attempt]);

  // In the room, the invite code has done its work; keep it out of the address bar.
  useEffect(() => {
    if (guest && inviteCode) navigate(paths.room(roomId), { replace: true });
  }, [guest, inviteCode, roomId, navigate]);

  if (guest) {
    return (
      <RoomGuestContext value={guest}>
        <Outlet />
      </RoomGuestContext>
    );
  }

  const signIn = (
    <Link className={styles.signIn} to={paths.signIn(`${location.pathname}${location.search}`)}>
      <LogIn aria-hidden />
      {vi ? "Đã có tài khoản? Đăng nhập" : "Have an account? Sign in"}
    </Link>
  );

  if (entry.kind === "loading") return <FullPageLoader label="Opening Watch Room" />;

  if (entry.kind === "failed") {
    const gone = entry.status === 404 || entry.status === 410;
    return (
      <div className={styles.notice}>
        <Notice
          kind={gone ? "empty" : "error"}
          title={
            gone
              ? vi
                ? "Phòng này đã đóng."
                : "This watch room has closed."
              : vi
                ? "Không mở được phòng."
                : "Could not open the watch room."
          }
          action={
            gone ? undefined : (
              <Button variant="secondary" icon={RotateCw} onClick={() => setAttempt((n) => n + 1)}>
                {vi ? "Thử lại" : "Try again"}
              </Button>
            )
          }
        >
          {gone ? (vi ? "Chủ phòng đã kết thúc buổi xem." : "The host ended the session.") : entry.message}
        </Notice>
      </div>
    );
  }

  const { preview } = entry;
  const state = preview.guest?.access_state;
  if (preview.requires_invite || state === "declined" || state === "kicked") {
    const copy =
      state === "kicked"
        ? vi
          ? { title: "Bạn đã bị mời ra khỏi phòng.", body: "Chủ phòng đã mời bạn ra khỏi buổi xem." }
          : { title: "You were removed from this room.", body: "The host removed you from the watch party." }
        : state === "declined"
          ? vi
            ? { title: "Yêu cầu vào phòng bị từ chối.", body: "Chủ phòng không duyệt yêu cầu của bạn." }
            : { title: "Your request to join was declined.", body: "The host did not let you in." }
          : vi
            ? { title: "Cần lời mời", body: "Phòng này chỉ dành cho người được mời. Hãy xin chủ phòng liên kết mời." }
            : { title: "Invite required", body: "This room is invite-only. Ask the host for its invite link." };
    return (
      <div className={styles.notice}>
        <Notice kind="empty" title={copy.title} action={signIn}>
          {copy.body}
        </Notice>
      </div>
    );
  }

  if (askSafari) {
    return (
      <section className={styles.stage}>
        <RoomStandbyArt className={styles.art} />
        <OpenInSafari roomName={preview.name} hostName={preview.host_name} onStay={() => setAskSafari(false)} />
      </section>
    );
  }

  const trimmed = name.trim().replace(/\s+/g, " ");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!trimmed || sending) return;
    setSending(true);
    setJoinError(null);
    try {
      const joined = await api.joinRoomAsGuest(roomId, trimmed, inviteCode);
      rememberName(joined.name);
      setGuest({ userId: joined.user_id, name: joined.name });
    } catch (cause) {
      if (cause instanceof ApiError && (cause.code === "room_kicked" || cause.code === "room_declined")) {
        setAttempt((n) => n + 1);
      }
      setJoinError(
        cause instanceof ApiError && cause.code === "rate_limited"
          ? vi
            ? "Quá nhiều yêu cầu. Thử lại sau giây lát."
            : "Too many tries. Wait a moment and try again."
          : cause instanceof Error
            ? cause.message
            : String(cause),
      );
      setSending(false);
    }
  };

  return (
    <section className={styles.stage}>
      <RoomStandbyArt className={styles.art} />
      <form className={styles.card} onSubmit={(e) => void submit(e)} data-testid="room-guest-join">
        <span className={styles.eyebrow}>
          <DoorOpen aria-hidden />
          {vi ? "Lời mời xem chung" : "You're invited to watch"}
        </span>
        <h1 className={styles.title}>{preview.name}</h1>
        {preview.host_name && (
          <p className={styles.host}>
            {vi ? "Chủ phòng" : "Hosted by"} <strong>{preview.host_name}</strong>
          </p>
        )}
        <label className={styles.field}>
          <span className={styles.label}>{vi ? "Tên của bạn" : "Your name"}</span>
          <span className={styles.inputWrap}>
            <UserRound aria-hidden />
            <input
              className={styles.input}
              value={name}
              maxLength={NAME_MAX_CHARS}
              autoComplete="nickname"
              autoFocus
              placeholder={vi ? "Mọi người sẽ thấy tên này" : "Everyone in the room sees this"}
              onChange={(e) => setName(e.target.value)}
            />
          </span>
        </label>
        {joinError && (
          <p className={styles.error} role="alert">
            {joinError}
          </p>
        )}
        <Button type="submit" block disabled={!trimmed || sending}>
          {sending ? (vi ? "Đang gửi…" : "Sending…") : vi ? "Xin vào phòng" : "Request to join"}
        </Button>
        <p className={styles.hint}>
          {vi
            ? "Chủ phòng sẽ duyệt trước khi bạn vào. Bạn có thể xem và trò chuyện, không cần tài khoản."
            : "The host lets you in first. You can watch and chat, no account needed."}
        </p>
        {signIn}
      </form>
    </section>
  );
}
