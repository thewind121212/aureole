import { useState } from "react";
import { Check, Compass, Copy } from "lucide-react";
import { useLanguage } from "@/app/Language";
import { safariHref, stayInApp } from "@/components/player/inAppBrowser";
import { Button, ButtonAnchor } from "@/components/ui/Button";
import { cx } from "@/lib/cx";
import styles from "./OpenInSafari.module.scss";

interface OpenInSafariProps {
  /** Shown above the explanation on the join page. */
  roomName?: string;
  hostName?: string | null;
  /** Fits inside the room's player frame instead of standing alone. */
  compact?: boolean;
  onStay(): void;
}

/**
 * Asks a viewer who opened the room inside Zalo to move to Safari before any video starts:
 * Zalo would throw the video into its own full-screen player, locked upright, without the room.
 */
export function OpenInSafari({ roomName, hostName, compact = false, onStay }: OpenInSafariProps) {
  const vi = useLanguage().language === "vi";
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const href = window.location.href;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(href);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  };

  return (
    <div className={cx(styles.card, compact && styles.compact)} data-testid="open-in-safari">
      <span className={styles.eyebrow}>
        <Compass aria-hidden />
        {vi ? "Đang mở trong Zalo" : "Opened inside Zalo"}
      </span>
      {roomName && <h1 className={styles.title}>{roomName}</h1>}
      {roomName && hostName && (
        <p className={styles.host}>
          {vi ? "Chủ phòng" : "Hosted by"} <strong>{hostName}</strong>
        </p>
      )}
      <p className={styles.body}>
        {vi
          ? "Zalo luôn phát video toàn màn hình và khoá dọc, nên bạn sẽ mất phòng và khung chat. Mở trong Safari để xem cùng mọi người."
          : "Zalo plays every video full screen and locked upright, so you'd lose the room and its chat. Open it in Safari to watch together."}
      </p>
      <div className={styles.actions}>
        <ButtonAnchor href={safariHref(href)} icon={Compass} block={!compact}>
          {vi ? "Mở trong Safari" : "Open in Safari"}
        </ButtonAnchor>
        <Button variant="secondary" icon={copied === "yes" ? Check : Copy} block={!compact} onClick={() => void copy()}>
          {copied === "yes" ? (vi ? "Đã chép liên kết" : "Link copied") : vi ? "Chép liên kết" : "Copy link"}
        </Button>
      </div>
      {copied === "failed" ? (
        <input
          className={styles.address}
          readOnly
          value={href}
          aria-label={vi ? "Liên kết phòng" : "Room link"}
          onFocus={(e) => e.currentTarget.select()}
        />
      ) : (
        <p className={styles.hint}>
          {vi
            ? "Không mở được? Bấm ··· ở góc trên của Zalo để mở bằng trình duyệt, hoặc dán liên kết vào Safari."
            : "Didn't open? Use the ··· menu at the top of Zalo to open it in the browser, or paste the link into Safari."}
        </p>
      )}
      <button
        type="button"
        className={styles.stay}
        onClick={() => {
          stayInApp();
          onStay();
        }}
      >
        {vi ? "Vẫn xem trong Zalo" : "Watch in Zalo anyway"}
      </button>
    </div>
  );
}
