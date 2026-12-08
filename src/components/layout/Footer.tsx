import { Link } from "react-router";
import { useCurrentUser } from "@/app/CurrentUser";
import { paths } from "@/app/paths";
import { Logo } from "@/components/brand/Logo";
import styles from "./Footer.module.scss";

interface FooterColumn {
  title: string;
  links: { to: string; label: string }[];
}

export function Footer() {
  const { isSuperAdmin } = useCurrentUser();
  const columns: FooterColumn[] = [
    {
      title: "Browse",
      links: [
        { to: paths.home, label: "Home" },
        { to: paths.movies, label: "Movies" },
        { to: paths.shows, label: "TV Shows" },
      ],
    },
  ];
  if (isSuperAdmin) {
    columns.push({ title: "Server", links: [{ to: paths.admin, label: "Manage accounts" }] });
  }

  return (
    <footer className={styles.footer}>
      <div className="container">
        <p className={styles.tagline}>Your next favorite story is already on your server.</p>
        <div className={styles.grid}>
          <div className={styles.about}>
            <Logo />
            <p className={styles.lead}>Your home cinema, on every screen.</p>
            <p className={styles.blurb}>
              Aureole plays the films and shows on your own server, at the best quality your connection can hold.
            </p>
          </div>
          <nav aria-label="Footer" className={styles.columns}>
            {columns.map((column) => (
              <div key={column.title}>
                <h2 className={styles.columnTitle}>{column.title}</h2>
                <ul className={styles.list}>
                  {column.links.map((link) => (
                    <li key={link.to}>
                      <Link to={link.to}>{link.label}</Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
      </div>
      <div aria-hidden className={styles.watermark}>
        Aureole
      </div>
    </footer>
  );
}
