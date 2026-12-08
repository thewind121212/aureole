import { Outlet, ScrollRestoration, useLocation } from "react-router";
import { Footer } from "./Footer";
import { Navbar } from "./Navbar";
import styles from "./AppShell.module.scss";

export function AppShell() {
  const { pathname } = useLocation();

  return (
    <>
      <a href="#main" className={styles.skip}>
        Skip to content
      </a>
      <Navbar />
      <main id="main" className={styles.main}>
        {/* Keyed by route so every page change runs its entrance choreography on render. */}
        <div key={pathname} className={styles.pageStage}>
          <Outlet />
        </div>
      </main>
      <Footer />
      <ScrollRestoration />
    </>
  );
}
