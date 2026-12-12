import { useEffect } from "react";
import { useRouteError } from "react-router";
import { Notice } from "@/components/feedback/Notice";
import { Button } from "@/components/ui/Button";

export function PlayerError() {
  const error = useRouteError();
  useEffect(() => {
    // Wait for the router to commit the destination before refreshing a stale build.
    if (
      !(error instanceof Error) ||
      !/dynamic.*import|importing a module script|preload CSS/i.test(
        error.message,
      )
    )
      return;
    try {
      const key = "aureole:player-retry";
      const now = Date.now();
      if (now - Number(sessionStorage.getItem(key)) < 60_000) return;
      sessionStorage.setItem(key, String(now));
      window.location.reload();
    } catch {
      // Storage can be disabled. Leave the manual retry available.
    }
  }, [error]);

  return (
    <Notice
      kind="error"
      title="Couldn’t open the player"
      action={<Button onClick={() => window.location.reload()}>Retry</Button>}
    >
      Check your connection and try again.
    </Notice>
  );
}
