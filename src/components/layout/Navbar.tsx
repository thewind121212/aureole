import { Film, House, LayoutGrid, Radio, Search, Tv, Users } from "lucide-react";
import { useEffect, useRef } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router";
import { useCurrentUser } from "@/app/CurrentUser";
import { Local } from "@/app/Language";
import { paths } from "@/app/paths";
import { Logo } from "@/components/brand/Logo";
import { cx } from "@/lib/cx";
import { AccountMenu } from "./AccountMenu";
import { RoomAlertToast, useRoomAlerts } from "./RoomAlerts";
import styles from "./Navbar.module.scss";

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

function Tab({ to, label, end, icon: Icon }: (typeof links)[number]) {
  return (
    <NavLink to={to} end={end} className={styles.tab}>
      <Icon aria-hidden size={21} />
      <Local text={label} />
    </NavLink>
  );
}

function SearchTab() {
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
    <button type="button" className={styles.tab} aria-current={searching ? "page" : undefined} onClick={openSearch}>
      <span className={styles.searchIcon}><Search aria-hidden size={22} strokeWidth={2.3} /></span>
      <Local text="Search" />
    </button>
  );
}

export function Navbar() {
  const { user } = useCurrentUser();
  const alerts = useRoomAlerts(Boolean(user));
  const alertBadge =
    alerts.count > 0 ? (
      <span className={styles.badge} aria-label={`${alerts.count} waiting`} data-testid="rooms-badge">
        {alerts.count > 9 ? "9+" : alerts.count}
      </span>
    ) : null;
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
            <Link to={paths.home} aria-label="Aureole home">
              <Logo />
            </Link>
          </div>

          <nav aria-label="Main" className={styles.links}>
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.end}
                className={({ isActive }) => cx(styles.link, isActive && styles.active)}
              >
                <Local text={link.label} />
                {link === rooms && alertBadge}
              </NavLink>
            ))}
          </nav>

          <div className={styles.actions}>
            <NavLink to={rooms.to} className={styles.live}>
              <Users aria-hidden size={18} />
              <Local text={rooms.label} />
              {alertBadge}
            </NavLink>
            <NavLink to={live.to} className={styles.live}>
              <Radio aria-hidden size={18} />
              <Local text={live.label} />
            </NavLink>
            {user && <AccountMenu user={user} />}
          </div>
        </div>
      </header>
      <nav ref={tabsRef} aria-label="Main" className={styles.tabs}>
        {browse.map(link => <Tab key={link.to} {...link} />)}
        <SearchTab />
        {library.map(link => <Tab key={link.to} {...link} />)}
      </nav>
      {alerts.fresh && <RoomAlertToast key={alerts.fresh.key} item={alerts.fresh} onDismiss={alerts.dismiss} />}
    </>
  );
}
