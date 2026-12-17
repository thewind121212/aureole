import { FilmSearchProvider } from "./FilmSearches";
import { LanguageProvider } from "./Language";
import { SessionCacheProvider } from "./SessionCache";
import { RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import type { Permission } from "@/api";
import { Notice } from "@/components/feedback/Notice";
import { FullPageLoader } from "@/components/feedback/FullPageLoader";
import { Button } from "@/components/ui/Button";
import { FriendsProvider } from "@/pages/rooms/useFriends";
import { ActivityProvider } from "./Activity";
import { useCurrentUser } from "./CurrentUser";
import { paths } from "./paths";

/**
 * Lets its routes open only for an account that has chosen its own password.
 * Renders `children` when given (a watch room puts the app shell here), else the route's outlet.
 */
export function RequireAccount({ children }: { children?: ReactNode }) {
  const { status, user, error, reload } = useCurrentUser();
  const location = useLocation();
  const here = `${location.pathname}${location.search}`;

  if (status === "loading") return <FullPageLoader label="Opening Aureole" />;
  if (status === "unreachable") {
    return (
      <div className="container" style={{ paddingBlock: "20vh" }}>
        <Notice
          kind="error"
          title="The server could not be reached."
          action={
            <Button variant="secondary" icon={RotateCw} onClick={reload}>
              Try again
            </Button>
          }
        >
          {error?.message}
        </Notice>
      </div>
    );
  }
  if (status === "signed_out" || !user) return <Navigate to={paths.signIn(here)} replace />;
  if (user.must_change_password) {
    return <Navigate to={paths.choosePassword} replace state={{ next: here }} />;
  }
  return (
    <SessionCacheProvider key={user.id}>
      <ActivityProvider>
        <FriendsProvider>
          <LanguageProvider key={user.id} account={user.id}>
            <FilmSearchProvider owner={user.id}>
              {children ?? <Outlet />}
            </FilmSearchProvider>
          </LanguageProvider>
        </FriendsProvider>
      </ActivityProvider>
    </SessionCacheProvider>
  );
}

/**
 * Opens its routes only for an account that may use `permission`, and sends
 * anyone else home, as when the super admin takes it away mid-visit.
 */
export function RequirePermission({ permission }: { permission: Permission }) {
  const { can } = useCurrentUser();
  return can(permission) ? <Outlet /> : <Navigate to={paths.home} replace />;
}
