import { createContext, use, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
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
import { fullScreenOnlyBrowser, stayedInApp } from "@/components/player/inAppBrowser";
import { NowPlayingProvider } from "@/components/player/NowPlaying";
import { Button } from "@/components/ui/Button";
import { OpenInSafari } from "./OpenInSafari";
import { RoomStandbyArt } from "./RoomStandbyArt";
import { roomError } from "./roomHelpers";
import styles from "./RoomGuest.module.scss";

/** Who a link guest is in the room they opened; `null` for an account. */
export interface RoomGuest {
  userId: UserId;
  name: string;
}

type GuestSession = RoomGuest & { leave: () => void };
const RoomGuestContext = createContext<GuestSession | null>(null);
const RoomHeaderContext = createContext<HTMLElement | null>(null);

/** The link guest viewing this room, or `null` when someone signed in is. */
export function useRoomGuest(): GuestSession | null {
  return use(RoomGuestContext);
}

/** The place in the room's bar, either side of the brand, for the room's name and its controls. */
export function useRoomHeaderSlot(): HTMLElement | null {
  return use(RoomHeaderContext);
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
 * A watch room's address. Signed in or not, the room has one bar of its own
 * instead of the site's. Signed out, the link still works: the visitor types a
 * name and asks to join, and sees the room with chat only.
 */
export function RoomGate() {
  const { status } = useCurrentUser();
  const vi = useLanguage().language === "vi";
  if (status === "loading") return <FullPageLoader label={vi ? "Đang mở phòng xem" : "Opening Watch Room"} />;
  if (status === "signed_out") {
    return (
      <SessionCacheProvider>
        <LanguageProvider account={0}>
          <RoomShell>
            <GuestRoomEntry />
          </RoomShell>
        </LanguageProvider>
      </SessionCacheProvider>
    );
  }
  return (
    <RequireAccount>
      <RoomShell home>
        <Outlet />
      </RoomShell>
    </RequireAccount>
  );
}

/**
 * The same bar for host, members and link guests: the brand at the screen's
 * centre, the room's name left of it and the room's controls right of it.
 * `home` makes the brand the way back to the app, for accounts.
 */
function RoomShell({ home = false, children }: { home?: boolean; children: ReactNode }) {
  const vi = useLanguage().language === "vi";
  const headerRef = useRef<HTMLElement>(null);
  const [roomSlot, setRoomSlot] = useState<HTMLDivElement | null>(null);

  // The page fits the space under the bar, safe area included, as under the site's.
  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => root.style.setProperty("--nav-bottom", `${header.offsetHeight}px`));
    observer.observe(header);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--nav-bottom");
    };
  }, []);

  return (
    <NowPlayingProvider>
      <header ref={headerRef} className={styles.header}>
        {home ? (
          <Link to={paths.home} className={styles.brand} aria-label={vi ? "Trang chủ Aureole" : "Aureole home"}>
            <Logo className={styles.logo} />
          </Link>
        ) : (
          <Logo className={styles.logo} />
        )}
        <div ref={setRoomSlot} className={styles.headerRoom} />
      </header>
      <main id="main" className={styles.main}>
        <RoomHeaderContext value={roomSlot}>{children}</RoomHeaderContext>
      </main>
    </NowPlayingProvider>
  );
}

type Entry =
  | { kind: "loading" }
  | { kind: "failed"; status: number; error: unknown }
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
  const [leftRoomId, setLeftRoomId] = useState<string | null>(null);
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
          error,
        });
      },
    );
    return () => controller.abort();
  }, [roomId, inviteCode, attempt]);

  // In the room, the invite code has done its work; keep it out of the address bar.
  useEffect(() => {
    if (guest && inviteCode) navigate(paths.room(roomId), { replace: true });
  }, [guest, inviteCode, roomId, navigate]);

  // Unmounting the watch page disconnects the guest. Their room pass stays valid.
  if (guest && leftRoomId === roomId) {
    return (
      <div className={styles.notice}>
        <Notice
          title={vi ? "Bạn đã rời phòng." : "You left the room."}
          action={
            <Button icon={DoorOpen} onClick={() => setLeftRoomId(null)}>
              {vi ? "Vào lại phòng" : "Rejoin room"}
            </Button>
          }
        />
      </div>
    );
  }

  if (guest) {
    return (
      <RoomGuestContext value={{ ...guest, leave: () => setLeftRoomId(roomId) }}>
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

  if (entry.kind === "loading") return <FullPageLoader label={vi ? "Đang mở phòng xem" : "Opening Watch Room"} />;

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
          {gone ? (vi ? "Chủ phòng đã kết thúc buổi xem." : "The host ended the session.") : roomError(entry.error, vi)}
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

  // A visitor already let in stays; a new one needs an account.
  if (!preview.takes_guests && !preview.guest) {
    return (
      <div className={styles.notice}>
        <Notice
          kind="empty"
          title={vi ? "Cần tài khoản để vào phòng" : "An account is needed"}
          action={signIn}
        >
          {vi
            ? "Phòng này chỉ nhận người có tài khoản trên máy chủ. Hãy đăng nhập để vào."
            : "This room only lets in accounts on this server. Sign in to join."}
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
      setJoinError(roomError(cause, vi));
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
