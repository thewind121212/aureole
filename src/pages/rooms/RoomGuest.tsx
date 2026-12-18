import { createContext, use, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowRight,
  Film,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  RotateCw,
  ShieldX,
  UserRound,
  UserX,
  WifiOff,
} from "lucide-react";
import { Link, Outlet, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { api, ApiError, type RoomGuestPreview, type UserId } from "@/api";
import { useCurrentUser } from "@/app/CurrentUser";
import { LanguageProvider, useLanguage } from "@/app/Language";
import { paths } from "@/app/paths";
import { RequireAccount } from "@/app/RequireAccount";
import { SessionCacheProvider } from "@/app/SessionCache";
import { Logo } from "@/components/brand/Logo";
import { FullPageLoader } from "@/components/feedback/FullPageLoader";
import { fullScreenOnlyBrowser, stayedInApp } from "@/components/player/inAppBrowser";
import { NowPlayingProvider } from "@/components/player/NowPlaying";
import { Button, ButtonLink } from "@/components/ui/Button";
import { OpenInSafari } from "./OpenInSafari";
import { RoomAmbientBackdrop, roomThemeFor } from "./RoomAmbientBackdrop";
import { RoomStandbyArt } from "./RoomStandbyArt";
import { RoomStatusCard } from "./RoomStatusCard";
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
      <RoomStatusCard
        tone="cyan"
        icon={<LogOut aria-hidden />}
        roomLabel={entry.kind === "ready" ? entry.preview.name : undefined}
        title={vi ? "Bạn đã rời phòng" : "You left the room"}
        body={vi ? "Buổi xem vẫn đang diễn ra. Bạn có thể vào lại bất cứ lúc nào." : "The watch party is still going. You can jump right back in anytime."}
        actions={
          <Button block icon={RotateCw} onClick={() => setLeftRoomId(null)}>
            {vi ? "Vào lại phòng" : "Rejoin room"}
          </Button>
        }
      />
    );
  }

  if (guest) {
    return (
      <RoomGuestContext value={{ ...guest, leave: () => setLeftRoomId(roomId) }}>
        <Outlet />
      </RoomGuestContext>
    );
  }

  const signInUrl = paths.signIn(`${location.pathname}${location.search}`);
  const signIn = (
    <Link className={styles.signIn} to={signInUrl}>
      <LogIn aria-hidden />
      {vi ? "Đã có tài khoản? Đăng nhập" : "Have an account? Sign in"}
    </Link>
  );
  const signInButton = (
    <ButtonLink block variant="secondary" icon={LogIn} to={signInUrl}>
      {vi ? "Đã có tài khoản? Đăng nhập" : "Have an account? Sign in"}
    </ButtonLink>
  );

  if (entry.kind === "loading") return <FullPageLoader label={vi ? "Đang mở phòng xem" : "Opening Watch Room"} />;

  if (entry.kind === "failed") {
    const gone = entry.status === 404 || entry.status === 410;
    return (
      <RoomStatusCard
        tone={gone ? "muted" : "warning"}
        icon={gone ? <Film aria-hidden /> : <WifiOff aria-hidden />}
        title={
          gone
            ? vi
              ? "Phòng này đã đóng"
              : "This watch room has closed"
            : vi
              ? "Không mở được phòng"
              : "Could not open the watch room"
        }
        body={gone ? (vi ? "Chủ phòng đã kết thúc buổi xem." : "The host ended the session.") : roomError(entry.error, vi)}
        actions={
          gone ? undefined : (
            <Button block variant="primary" icon={RotateCw} onClick={() => setAttempt((n) => n + 1)}>
              {vi ? "Thử lại" : "Try again"}
            </Button>
          )
        }
      />
    );
  }

  const { preview } = entry;
  const state = preview.guest?.access_state;
  if (preview.requires_invite || state === "declined" || state === "kicked") {
    const info =
      state === "kicked"
        ? {
            tone: "danger" as const,
            icon: <UserX aria-hidden />,
            title: vi ? "Bạn đã bị mời ra khỏi phòng" : "Removed from this room",
            body: vi ? "Chủ phòng đã mời bạn ra khỏi buổi xem chung này." : "The host removed you from this watch party.",
          }
        : state === "declined"
          ? {
              tone: "warning" as const,
              icon: <ShieldX aria-hidden />,
              title: vi ? "Yêu cầu vào phòng bị từ chối" : "Request declined",
              body: vi ? "Chủ phòng không duyệt yêu cầu tham gia của bạn." : "The host did not let you in.",
            }
          : {
              tone: "accent" as const,
              icon: <Lock aria-hidden />,
              title: vi ? "Phòng chỉ dành cho người được mời" : "Invite required",
              body: vi ? "Hãy xin chủ phòng liên kết mời để tham gia." : "This room is invite-only. Ask the host for its invite link.",
            };
    return (
      <RoomStatusCard
        tone={info.tone}
        icon={info.icon}
        roomLabel={preview.name || undefined}
        title={info.title}
        body={info.body}
        actions={signInButton}
      />
    );
  }

  // A visitor already let in stays; a new one needs an account.
  if (!preview.takes_guests && !preview.guest) {
    return (
      <RoomStatusCard
        tone="accent"
        icon={<KeyRound aria-hidden />}
        roomLabel={preview.name || undefined}
        title={vi ? "Cần tài khoản để vào phòng" : "An account is needed"}
        body={
          vi
            ? "Phòng này chỉ dành cho thành viên đã đăng nhập trên máy chủ."
            : "This room is only open to signed-in accounts on this server."
        }
        actions={
          <ButtonLink block icon={LogIn} to={signInUrl}>
            {vi ? "Đăng nhập để vào phòng" : "Sign in to join"}
          </ButtonLink>
        }
      />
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
  const hostInitial = preview.host_name ? Array.from(preview.host_name)[0]?.toUpperCase() : null;
  const roomTheme = roomThemeFor(roomId || preview.name);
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
        <div className={styles.hero}>
          <RoomAmbientBackdrop theme={roomTheme} className={styles.heroArt} />
          <div className={styles.heroTop}>
            <span className={styles.heroPill}>
              <span
                className={styles.liveDot}
                style={{ background: roomTheme.accent, boxShadow: `0 0 8px ${roomTheme.accent}` }}
                aria-hidden
              />
              {vi ? "Phòng đang mở" : "Room live"}
            </span>
          </div>
          <div className={styles.heroBottom}>
            <div className={styles.heroCopy}>
              <h1 className={styles.title}>{preview.name}</h1>
              {preview.host_name && (
                <p className={styles.host}>
                  {vi ? "Chủ phòng" : "Hosted by"} <strong>{preview.host_name}</strong>
                </p>
              )}
            </div>
            {hostInitial && (
              <span className={styles.hostRing} title={preview.host_name} aria-hidden>
                <span className={styles.hostAvatar}>{hostInitial}</span>
              </span>
            )}
          </div>
        </div>

        <div className={styles.cardBody}>
          <label className={styles.field}>
            <span className={styles.label}>{vi ? "Tên hiển thị của bạn" : "Your display name"}</span>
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
          <Button type="submit" block trailingIcon={ArrowRight} disabled={!trimmed || sending}>
            {sending ? (vi ? "Đang gửi…" : "Sending…") : vi ? "Xin vào phòng" : "Request to join"}
          </Button>
          <div className={styles.divider} />
          {signIn}
        </div>
      </form>
    </section>
  );
}
