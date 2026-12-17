import { useId, useLayoutEffect, useMemo, useRef } from "react";
import { Check, Copy, X } from "lucide-react";
import { encode } from "uqr";
import { useLanguage } from "@/app/Language";
import { Button } from "@/components/ui/Button";
import styles from "./InviteDialog.module.scss";

/**
 * The room's invite link, as a QR code to scan with a phone and as text to copy.
 * It springs in on open and shrinks away before `onClose` unmounts it.
 */
export function InviteDialog({
  link,
  copied,
  onCopy,
  onClose,
}: {
  link: string;
  copied: boolean;
  onCopy: () => void;
  onClose: () => void;
}) {
  const vi = useLanguage().language === "vi";
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const qr = useMemo(() => qrPath(link), [link]);
  const closeLabel = vi ? "Đóng" : "Close";

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  function dismiss() {
    const el = dialog.current;
    if (!el || el.dataset.closing) return;
    if (typeof el.animate !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      onClose();
      return;
    }
    // The backdrop fades on this flag while the card shrinks away.
    el.dataset.closing = "true";
    const exit = el.animate(
      [
        { opacity: getComputedStyle(el).opacity, transform: getComputedStyle(el).transform },
        { opacity: 0, transform: "scale(0.94) translateY(8px)" },
      ],
      { duration: 180, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" },
    );
    exit.onfinish = onClose;
    exit.oncancel = onClose;
  }

  return (
    <dialog
      className={styles.dialog}
      ref={dialog}
      aria-labelledby={titleId}
      data-testid="room-invite-dialog"
      onCancel={(event) => {
        // Escape closes it the same way as the button: animated, then unmounted.
        event.preventDefault();
        dismiss();
      }}
      onKeyDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <div className={styles.body}>
        <header className={styles.head}>
          <h2 id={titleId}>{vi ? "Mời vào phòng" : "Invite to the room"}</h2>
          <button type="button" className={styles.close} aria-label={closeLabel} title={closeLabel} onClick={dismiss}>
            <X aria-hidden />
          </button>
        </header>
        <div className={styles.qrFrame}>
          <svg
            className={styles.qr}
            viewBox={`0 0 ${qr.size} ${qr.size}`}
            shapeRendering="crispEdges"
            role="img"
            aria-label={vi ? "Mã QR của liên kết mời" : "QR code of the invite link"}
          >
            <path d={qr.path} />
          </svg>
        </div>
        <p className={styles.link} title={link}>
          {link}
        </p>
        <Button block icon={copied ? Check : Copy} className={copied ? styles.copied : undefined} onClick={onCopy}>
          {copied ? (vi ? "Đã sao chép" : "Copied") : vi ? "Sao chép liên kết" : "Copy link"}
        </Button>
      </div>
    </dialog>
  );
}

/** One square per dark module, in a single path; the frame around it is the quiet zone. */
function qrPath(text: string): { path: string; size: number } {
  const { data, size } = encode(text, { ecc: "M", border: 0 });
  let path = "";
  data.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) path += `M${x} ${y}h1v1h-1z`;
    }),
  );
  return { path, size };
}
