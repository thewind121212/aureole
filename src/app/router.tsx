import { createBrowserRouter, Navigate, useLocation } from "react-router";
import { FullPageLoader } from "@/components/feedback/FullPageLoader";
import { AppShell } from "@/components/layout/AppShell";
import { ChoosePasswordPage } from "@/pages/account/ChoosePasswordPage";
import { SignInPage } from "@/pages/account/SignInPage";
import { AdminPage } from "@/pages/admin/AdminPage";
import { BrowsePage } from "@/pages/browse/BrowsePage";
import { ExploreDetailPage } from "@/pages/explore/ExploreDetailPage";
import { paths } from "./paths";
import { SearchLibrary } from "@/pages/search/SearchLibrary";
import { SearchPage } from "@/pages/search/SearchPage";
import { HomePage } from "@/pages/home/HomePage";
import { LivePage } from "@/pages/live/LivePage";
import { MoviePage } from "@/pages/movie/MoviePage";
import { PersonPage } from "@/pages/person/PersonPage";
import { PlaceholderPage } from "@/pages/PlaceholderPage";
import { QueuePage } from "@/pages/queue/QueuePage";
import { ShowPage } from "@/pages/show/ShowPage";
import { RequireAccount } from "./RequireAccount";

// Keep bookmarked Explore filters and collections working on Home.
function ExploreRedirect() {
  const { search, hash } = useLocation();
  return <Navigate replace to={{ pathname: paths.home, search, hash }} />;
}

export const router = createBrowserRouter([
  { path: "sign-in", element: <SignInPage /> },
  { path: "choose-password", element: <ChoosePasswordPage /> },
  {
    element: <RequireAccount />,
    children: [
      {
        element: <AppShell />,
        children: [
          {
            element: <SearchLibrary />,
            children: [
              { path: "movies", element: <BrowsePage kind="movies" /> },
              { path: "shows", element: <BrowsePage kind="shows" /> },
              { index: true, element: <HomePage /> },
              { path: "search", element: <SearchPage /> },
              { path: "explore", element: <ExploreRedirect /> },
            ],
          },
          {
            // The player and hls.js load only when something is played.
            path: "watch/:movieId",
            // Shown while the player's code loads when the page is opened straight on a /watch address.
            hydrateFallbackElement: <FullPageLoader label="Opening the player" />,
            lazy: async () => ({ Component: (await import("@/pages/watch/WatchPage")).WatchPage }),
          },
          { path: "explore/:slug", element: <ExploreDetailPage /> },
          { path: "explore/:slug/play", hydrateFallbackElement: <FullPageLoader label="Opening the player" />, lazy: async () => ({ Component: (await import("@/pages/explore/ExplorePlayerPage")).ExplorePlayerPage }) },
          { path: "vietnam", element: <Navigate to={paths.home} replace /> },
          { path: "vietnam/*", element: <Navigate to={paths.home} replace /> },
          { path: "movies/:movieId", element: <MoviePage /> },
          { path: "shows/:show", element: <ShowPage /> },
          { path: "live", element: <LivePage /> },
          {
            // Like the movie player, hls.js loads only when a channel is opened.
            path: "live/:channelId",
            hydrateFallbackElement: <FullPageLoader label="Opening Live TV" />,
            lazy: async () => ({ Component: (await import("@/pages/live/LiveWatchPage")).LiveWatchPage }),
          },
          { path: "people/:personId", element: <PersonPage /> },
          { path: "activity", element: <QueuePage /> },
          { path: "queue", element: <Navigate to="/activity" replace /> },
          { path: "admin", element: <AdminPage /> },
          { path: "*", element: <PlaceholderPage title="Page not found" /> },
        ],
      },
    ],
  },
]);
