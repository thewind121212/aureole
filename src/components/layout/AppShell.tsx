import { Outlet, ScrollRestoration } from "react-router";
import { Footer } from "./Footer";
import { Navbar } from "./Navbar";
import styles from "./AppShell.module.scss";

export function AppShell() {
  return (
    <>
      <a href="#main" className={styles.skip}>
        Skip to content
      </a>
      <Navbar />
      <main id="main" className={styles.main}>
        <Outlet />
      </main>
      <Footer />
      <ScrollRestoration />
    </>
  );
}
