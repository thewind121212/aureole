import { useLanguage } from "@/app/Language";
import { Outlet, ScrollRestoration, useLocation } from "react-router";
import { NowPlayingProvider } from "@/components/player/NowPlaying";
import { cx } from "@/lib/cx";
import { Footer } from "./Footer";
import { Navbar } from "./Navbar";
import styles from "./AppShell.module.scss";

export function AppShell() {
  const vi = useLanguage().language === "vi";
  const { pathname } = useLocation();
  // Moving to the next episode keeps the watch page, so the player's frame
  // stays put and fullscreen carries on into the next episode. Flipping
  // channels keeps the channel page the same way.
  const stageKey = pathname.startsWith("/watch/") ? "/watch" : pathname.startsWith("/live/") ? "/live/" : pathname;
  const isWatchRoom = pathname.startsWith("/rooms/") && pathname !== "/rooms";

  return (
    <NowPlayingProvider>
      <a href="#main" className={styles.skip}>
        {vi ? "Đến nội dung chính" : "Skip to content"}
      </a>
      <Navbar />
      <main id="main" className={styles.main}>
        {/* Keyed by route so every page change runs its entrance choreography on render. */}
        <div key={stageKey} className={cx(styles.pageStage, stageKey === "/watch" && styles.pageStageStill)}>
          <Outlet />
        </div>
      </main>
      {!isWatchRoom && <Footer />}
      <ScrollRestoration />
    </NowPlayingProvider>
  );
}
