import { Local } from "@/app/Language";
import { useEffect, useRef } from "react";
import { Link, NavLink } from "react-router";
import { useCurrentUser } from "@/app/CurrentUser";
import { paths } from "@/app/paths";
import { Logo } from "@/components/brand/Logo";
import { cx } from "@/lib/cx";
import { AccountMenu } from "./AccountMenu";
import styles from "./Navbar.module.scss";

const links = [
  { to: paths.home, label: "Home", end: true },
  { to: paths.allMovie, label: "All Movie", end: true },
  { to: paths.movies, label: "Movies", end: false },
  { to: paths.shows, label: "TV Shows", end: false },
  { to: paths.live, label: "Live TV", end: false },
];

export function Navbar() {
  const { user } = useCurrentUser();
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
              <Local text={link.label}/>
            </NavLink>
          ))}
        </nav>

        <div className={styles.actions}>
          {user && <AccountMenu user={user} />}
        </div>
      </div>
    </header>
  );
}
