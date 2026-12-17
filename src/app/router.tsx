import { StreamingPage } from "@/pages/explore/StreamingPage";
import { streamingService } from "@/pages/explore/StreamingRail";
import { SettingsPage } from "@/pages/account/SettingsPage";
import { PlayerError } from "./PlayerError";
import { createBrowserRouter, Navigate, redirect, useLocation } from "react-router";
import { FullPageLoader } from "@/components/feedback/FullPageLoader";
import { AppShell } from "@/components/layout/AppShell";
import { ChoosePasswordPage } from "@/pages/account/ChoosePasswordPage";
import { SignInPage } from "@/pages/account/SignInPage";
import { AdminPage } from "@/pages/admin/AdminPage";
import { BrowsePage } from "@/pages/browse/BrowsePage";
import { ExploreDetailPage } from "@/pages/explore/ExploreDetailPage";
import { ExplorePage } from "@/pages/explore/ExplorePage";
import { paths } from "./paths";
import { SearchLibrary } from "@/pages/search/SearchLibrary";
import { SearchPage } from "@/pages/search/SearchPage";
import { HomePage } from "@/pages/home/HomePage";
import { LivePage } from "@/pages/live/LivePage";
import { MoviePage } from "@/pages/movie/MoviePage";
import { PersonPage } from "@/pages/person/PersonPage";
import { PlaceholderPage } from "@/pages/PlaceholderPage";
import { StatusPage } from "@/pages/queue/StatusPage";
import { RoomGate } from "@/pages/rooms/RoomGuest";
import { RoomsPage } from "@/pages/rooms/RoomsPage";
import { ShowPage } from "@/pages/show/ShowPage";
import { RequireAccount, RequirePermission } from "./RequireAccount";

// Preserve old Explore and Home filter links without keeping the tab UI.
function HomeRoute() {
  const { pathname, search, hash } = useLocation();
  const params = new URLSearchParams(search);
  const catalog =
    !params.has("collection") &&
    (params.get("tab") === "browse" ||
      ["q", "kind", "genres", "countries", "era", "min_rating", "lang", "theatrical", "sort"].some((key) =>
        params.has(key),
      ));
  if (catalog || pathname !== paths.home || params.has("tab")) {
    params.delete("tab");
    return (
      <Navigate
        replace
        to={{
          pathname: catalog ? paths.allMovie : paths.home,
          search: params.toString(),
          hash: hash === "#discover" ? "" : hash,
        }}
      />
    );
  }
  return <HomePage />;
}

function CatalogRoute() {
  const id = new URLSearchParams(useLocation().search).get("provider");
  if (id && (id === "all" || streamingService(id))) {
    return <Navigate replace to={paths.streaming(id)} />;
  }
  return <ExplorePage catalog />;
}

export const router = createBrowserRouter([
  { path: "sign-in", element: <SignInPage /> },
  { path: "choose-password", element: <ChoosePasswordPage /> },
  {
    // A room's link also opens signed out: the visitor joins as a guest under a name.
    path: "rooms/:roomId",
    element: <RoomGate />,
    hydrateFallbackElement: <FullPageLoader label="Opening Watch Room" />,
    errorElement: <PlayerError />,
    children: [
      {
        index: true,
        lazy: async () => ({ Component: (await import("@/pages/rooms/RoomWatchPage")).RoomWatchPage }),
      },
    ],
  },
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
              { index: true, element: <HomeRoute /> },
              {
                element: <RequirePermission permission="explore" />,
                children: [
                  { path: paths.allMovie, element: <CatalogRoute /> },
                  { path: "streaming/:provider?", element: <StreamingPage /> },
                  { path: "explore/:slug", element: <ExploreDetailPage /> },
                ],
              },
              { path: "search", element: <SearchPage /> },
              { path: "explore", element: <HomeRoute /> },
            ],
          },
          {
            // The player and hls.js load only when something is played.
            path: "watch/:movieId",
            // Shown while the player's code loads when the page is opened straight on a /watch address.
            hydrateFallbackElement: <FullPageLoader label="Opening the player" />,
            errorElement: <PlayerError />,
            lazy: async () => ({ Component: (await import("@/pages/watch/WatchPage")).WatchPage }),
          },
          {
            path: "explore/:slug/play",
            loader: ({ params }) => redirect(paths.exploreRadio(params.slug!)),
          },
          { path: "vietnam", element: <Navigate to={paths.home} replace /> },
          { path: "vietnam/*", element: <Navigate to={paths.home} replace /> },
          { path: "movies/:movieId", element: <MoviePage /> },
          { path: "shows/:show", element: <ShowPage /> },
          {
            element: <RequirePermission permission="live_tv" />,
            children: [
              { path: "live", element: <LivePage /> },
              {
                // Like the movie player, hls.js loads only when a channel is opened.
                path: "live/:channelId",
                hydrateFallbackElement: <FullPageLoader label="Opening Live TV" />,
                errorElement: <PlayerError />,
                lazy: async () => ({ Component: (await import("@/pages/live/LiveWatchPage")).LiveWatchPage }),
              },
            ],
          },
          { path: "rooms", element: <RoomsPage /> },
          { path: "people/:personId?", element: <PersonPage /> },
          { path: paths.status, element: <StatusPage /> },
          { path: "activity", element: <Navigate to={paths.status} replace /> },
          { path: "queue", element: <Navigate to={paths.status} replace /> },
          { path: paths.settings, element: <SettingsPage /> },
          { path: "admin", element: <AdminPage /> },
          { path: "*", element: <PlaceholderPage title="Page not found" /> },
        ],
      },
    ],
  },
]);
