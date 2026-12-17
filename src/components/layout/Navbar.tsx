import { ArrowLeft, Compass, Film, House, LayoutGrid, Library, Radio, Search, Tv, Users, type LucideIcon } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router";
import type { Permission } from "@/api";
import { useCurrentUser } from "@/app/CurrentUser";
import { Local, useLanguage, useLabel } from "@/app/Language";
import { paths } from "@/app/paths";
import { Logo } from "@/components/brand/Logo";
import { cx } from "@/lib/cx";
import { AccountMenu } from "./AccountMenu";
import { NotificationBell } from "./NotificationBell";
import { useRoomAlerts } from "./RoomAlerts";
import styles from "./Navbar.module.scss";

/** Opened from the home screen: no browser bar, so no browser Back button either. */
const homeScreenApp =
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** The tab pages, where Back has nowhere useful to go. Watch rooms have their own Back. */
const tabRoots = new Set<string>([paths.home, paths.allMovie, paths.movies, paths.shows, paths.live, paths.rooms]);

function BackButton() {
  const local = useLabel();
  const location = useLocation();
  const navigate = useNavigate();
  if (tabRoots.has(location.pathname) || /^\/rooms\/[^/]+/.test(location.pathname)) return null;
  // Opened straight on this page there is no history: go home instead.
  const goBack = () => (location.key === "default" ? navigate(paths.home) : navigate(-1));
  return (
    <button type="button" className={styles.backAction} aria-label={local("Back")} onClick={goBack}>
      <ArrowLeft aria-hidden size={18} />
    </button>
  );
}

const browse = [
  { to: paths.home, label: "Home", end: true, icon: House },
  { to: paths.allMovie, label: "All Movie", end: true, icon: LayoutGrid },
];
const library = [
  { to: paths.movies, label: "Movies", end: false, icon: Film },
  { to: paths.shows, label: "TV Shows", end: false, icon: Tv },
];
const live = { to: paths.live, label: "Live TV", end: false, icon: Radio };
const rooms = { to: paths.rooms, label: "Rooms", end: false, icon: Users };
const links = [...browse, ...library, live, rooms];
/** Links the account may follow: All Movie needs Explore and Live TV its own permission. */
function allowedLinks(can: (permission: Permission) => boolean) {
  return links.filter((link) => (link === live ? can("live_tv") : link.to === paths.allMovie ? can("explore") : true));
}

function MobileTab({
  to,
  label,
  icon: Icon,
  active,
  badge,
}: {
  to: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  badge?: ReactNode;
}) {
  return (
    <Link to={to} aria-current={active ? "page" : undefined} className={styles.tab}>
      <span className={styles.tabIcon}>
        <Icon aria-hidden size={20} />
        {badge}
      </span>
      <span className={styles.tabLabel}>
        <Local text={label} />
      </span>
    </Link>
  );
}

function MobileSearchButton() {
  const local = useLabel();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const searching = pathname === paths.search();

  function openSearch() {
    // Keep focus in the tap event for the iPhone keyboard. Tapping again
    // on a results page preserves the current query and the AI mode.
    if (!searching) navigate(paths.search(), { flushSync: true });
    document.querySelector<HTMLElement>('#main form[role="search"] :is(input, textarea)')?.focus({ preventScroll: true });
  }

  return (
    <button
      type="button"
      className={styles.searchAction}
      aria-label={local("Search")}
      aria-current={searching ? "page" : undefined}
      onClick={openSearch}
    >
      <Search aria-hidden size={17} strokeWidth={2.2} />
    </button>
  );
}

export function Navbar() {
  const vi = useLanguage().language === "vi";
  const { user, can } = useCurrentUser();
  const { pathname } = useLocation();
  const alerts = useRoomAlerts(Boolean(user));
  const waiting = alerts.items.length;
  const waitingLabel = vi ? `${waiting} thông báo đang chờ` : `${waiting} waiting`;
  const alertCount = waiting > 9 ? "9+" : waiting;
  const desktopBadge =
    waiting > 0 ? (
      <span className={styles.badge} aria-label={waitingLabel} data-testid="rooms-badge">
        {alertCount}
      </span>
    ) : null;
  const mobileBadge =
    waiting > 0 ? (
      <span className={styles.tabBadge} aria-label={waitingLabel}>
        {alertCount}
      </span>
    ) : null;

  const onHome = pathname === paths.home;
  const onExplore =
    pathname === paths.allMovie ||
    pathname.startsWith("/explore") ||
    pathname.startsWith("/streaming");
  const onRooms = pathname.startsWith(paths.rooms);
  const onLive = pathname.startsWith(paths.live);
  const onLibrary = pathname.startsWith(paths.movies) || pathname.startsWith(paths.shows);
  // A watch room uses the whole phone screen for the player and chat.
  const inRoom = /^\/rooms\/[^/]+/.test(pathname);

  const headerRef = useRef<HTMLElement>(null);
  const tabsRef = useRef<HTMLElement>(null);

  // Sticky content and floating controls need the actual space taken by
  // each bar, including safe areas and any changes on rotation.
  useEffect(() => {
    const header = headerRef.current;
    const tabs = tabsRef.current;
    if (!header || !tabs) return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => {
      root.style.setProperty("--nav-bottom", `${header.offsetHeight}px`);
      root.style.setProperty("--tab-bar-height", `${tabs.offsetHeight}px`);
    });
    observer.observe(header);
    observer.observe(tabs, { box: "border-box" });
    return () => {
      observer.disconnect();
      root.style.removeProperty("--nav-bottom");
      root.style.removeProperty("--tab-bar-height");
    };
  }, []);

  return (
    <>
      <header ref={headerRef} className={styles.nav}>
        <div className={styles.inner}>
          <div className={styles.brand}>
            {homeScreenApp && <BackButton />}
            <Link to={paths.home} aria-label={vi ? "Trang chủ Aureole" : "Aureole home"}>
              <Logo />
            </Link>
          </div>

          <nav aria-label={vi ? "Điều hướng chính" : "Main"} className={styles.links}>
            {allowedLinks(can).map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.end}
                className={({ isActive }) => cx(styles.link, isActive && styles.active)}
              >
                <Local text={link.label} />
                {link === rooms && desktopBadge}
              </NavLink>
            ))}
          </nav>

          <div className={styles.actions}>
            <MobileSearchButton />
            {user && <NotificationBell user={user} rooms={alerts} />}
            {user && <AccountMenu user={user} />}
          </div>
        </div>
      </header>
      <nav ref={tabsRef} aria-label={vi ? "Điều hướng trên điện thoại" : "Mobile navigation"} className={cx(styles.tabs, inRoom && styles.tabsHidden)}>
        <MobileTab to={paths.home} label="Home" icon={House} active={onHome} />
        {can("explore") && <MobileTab to={paths.allMovie} label="Explore" icon={Compass} active={onExplore} />}
        <MobileTab to={paths.rooms} label="Rooms" icon={Users} active={onRooms} badge={mobileBadge} />
        {can("live_tv") && <MobileTab to={paths.live} label="Live TV" icon={Radio} active={onLive} />}
        <MobileTab to={paths.movies} label="Library" icon={Library} active={onLibrary} />
      </nav>
    </>
  );
}
