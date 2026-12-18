import { useEffect, useState } from "react";
import { Toaster } from "sonner";
import "./RoomToaster.scss";

const MOBILE_QUERY = "(max-width: 767.98px), (orientation: landscape) and (max-height: 540px)";

/**
 * Aureole dark-cinema toast host: top-right on desktop, bottom-center on mobile
 * phones (portrait or sideways) above the composer and safe area.
 */
export function RoomToaster({ inFullscreen = false }: { inFullscreen?: boolean }) {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia(MOBILE_QUERY).matches : false,
  );

  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY);
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  return (
    <Toaster
      theme="dark"
      position={isMobile ? "bottom-center" : "top-right"}
      offset={isMobile ? "74px" : inFullscreen ? "18px" : "76px"}
      mobileOffset={{ bottom: "74px", left: "14px", right: "14px" }}
      toastOptions={{
        classNames: {
          toast: "aureole-toast",
          title: "aureole-toast-title",
          description: "aureole-toast-desc",
          actionButton: "aureole-toast-action",
          cancelButton: "aureole-toast-cancel",
        },
      }}
    />
  );
}
