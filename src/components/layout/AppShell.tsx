import { Outlet, ScrollRestoration, useLocation } from "react-router";
import { cx } from "@/lib/cx";
import { Footer } from "./Footer";
import { Navbar } from "./Navbar";
import styles from "./AppShell.module.scss";

export function AppShell() {
  const { pathname } = useLocation();
  // Moving to the next episode keeps the watch page, so the player's frame
  // stays put and fullscreen carries on into the next episode.
  const stageKey = pathname.startsWith("/watch/") ? "/watch" : pathname;

  return (
    <>
      <a href="#main" className={styles.skip}>
        Skip to content
      </a>
      <Navbar />
      <main id="main" className={styles.main}>
        {/* Keyed by route so every page change runs its entrance choreography on render. */}
        <div key={stageKey} className={cx(styles.pageStage, stageKey === "/watch" && styles.pageStageStill)}>
          <Outlet />
        </div>
      </main>
      <Footer />
      <ScrollRestoration />
    </>
  );
}
