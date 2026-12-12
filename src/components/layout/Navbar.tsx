import { useEffect, useRef } from "react";
import { Activity, Search, ShieldCheck } from "lucide-react";
import { Link, NavLink, useLocation, useNavigate } from "react-router";
import { useActivity } from "@/app/Activity";
import { useCurrentUser } from "@/app/CurrentUser";
import { paths } from "@/app/paths";
import { Logo } from "@/components/brand/Logo";
import { IconButton } from "@/components/ui/IconButton";
import { cx } from "@/lib/cx";
import { remainingScanCount, remainingTranslateCount } from "@/pages/queue/chapterScan";
import { AccountMenu } from "./AccountMenu";
import styles from "./Navbar.module.scss";

const links = [
  { to: paths.home, label: "Home", end: true },
  { to: paths.explore, label: "Explore", end: false },
  { to: paths.movies, label: "Movies", end: false },
  { to: paths.shows, label: "TV Shows", end: false },
  { to: paths.live, label: "Live TV", end: false },
];

export function Navbar() {
  const { user, isSuperAdmin } = useCurrentUser();
  const activity = useActivity();
  const location = useLocation();
  const navigate = useNavigate();
  const scanRemaining = remainingScanCount(activity?.chapter_scan);
  const translateRemaining = remainingTranslateCount(activity?.subtitle_translate);
  const rophimRemaining =
    (activity?.explore_downloads?.active ? 1 : 0) + (activity?.explore_downloads?.queued.length ?? 0);
  const activityCount = scanRemaining + translateRemaining + rophimRemaining + (activity?.downloads?.length ?? 0);
  const activityPaused = Boolean(
    activity?.chapter_scan?.paused_for_playback &&
      scanRemaining > 0 &&
      translateRemaining === 0 &&
      rophimRemaining === 0,
  );
  const onActivityPage = location.pathname === paths.activity;
  const activityLabel = activityPaused
    ? `Activity · ${activityCount} queued (paused while watching)`
    : activityCount > 0
      ? `Activity · ${activityCount} in progress`
      : "Activity";

  const headerRef = useRef<HTMLElement>(null);

  // On a phone the navbar wraps onto two rows. What sticks under it, such as
  // the player, reads its real height from --nav-bottom.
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
              {link.label}
            </NavLink>
          ))}
        </nav>

        <div className={styles.actions}>
          <IconButton
            icon={Search}
            label="Search library and Explore"
            onClick={() => navigate(paths.search(), { state: { focusSearch: Date.now() } })}
          />
          <div className={styles.activityWrap}>
            <IconButton
              icon={Activity}
              label={activityLabel}
              className={cx(
                onActivityPage && styles.actionActive,
                activityCount > 0 && !activityPaused && styles.activityRunning,
                activityPaused && styles.activityPausedBtn,
              )}
              onClick={() => navigate(paths.activity)}
            />
            {activityCount > 0 && (
              <span
                className={cx(styles.activityBadge, activityPaused && styles.activityBadgePaused)}
                aria-hidden
              >
                {activityCount > 99 ? "99+" : activityCount}
              </span>
            )}
          </div>
          {isSuperAdmin && (
            <IconButton icon={ShieldCheck} label="Manage accounts" onClick={() => navigate(paths.admin)} />
          )}
          {user && <AccountMenu user={user} />}
        </div>
      </div>
    </header>
  );
}
