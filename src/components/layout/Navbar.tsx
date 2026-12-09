import { Search, ShieldCheck } from "lucide-react";
import { Link, NavLink, useNavigate } from "react-router";
import { useCurrentUser } from "@/app/CurrentUser";
import { paths } from "@/app/paths";
import { Logo } from "@/components/brand/Logo";
import { IconButton } from "@/components/ui/IconButton";
import { cx } from "@/lib/cx";
import { AccountMenu } from "./AccountMenu";
import styles from "./Navbar.module.scss";

const links = [
  { to: paths.home, label: "Home", end: true },
  { to: paths.movies, label: "Movies", end: false },
  { to: paths.shows, label: "TV Shows", end: false },
  { to: paths.live, label: "Live TV", end: false },
];

export function Navbar() {
  const { user, isSuperAdmin } = useCurrentUser();
  const navigate = useNavigate();

  return (
    <header className={styles.nav}>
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
            label="Search the library"
            onClick={() => navigate(paths.home, { state: { focusSearch: Date.now() } })}
          />
          {isSuperAdmin && (
            <IconButton icon={ShieldCheck} label="Manage accounts" onClick={() => navigate(paths.admin)} />
          )}
          {user && <AccountMenu user={user} />}
        </div>
      </div>
    </header>
  );
}
