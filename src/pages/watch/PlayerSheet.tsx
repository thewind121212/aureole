import { useLabel } from "@/app/Language";
import { createContext, use, type ReactNode, type RefObject, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cx } from "@/lib/cx";
import styles from "./PlayerSheet.module.scss";

/**
 * Where the player's menus open when the player is too small for pop-ups:
 * a sheet from the bottom of the screen when it is narrow (a phone held
 * upright), or a panel on its right when it is short (a phone on its side).
 */
export type SheetPlacement = "bottom" | "side";

/** The menu layout for a player of this size; null keeps the pop-ups. */
export function sheetPlacementFor(width: number, height: number): SheetPlacement | null {
  if (width < 560) return "bottom";
  if (height < 480) return "side";
  return null;
}

/**
 * Where sheets are drawn. Menus sit inside bars that move and fade, so a
 * sheet is always drawn elsewhere. A bottom sheet goes on the page, over the
 * navbar and the page below a small inline player, or in the frame while it
 * is fullscreen, where nothing outside it shows. A side panel goes in the player.
 */
export interface SheetHosts {
  frame: RefObject<HTMLElement | null>;
  player: RefObject<HTMLElement | null>;
}

export const SheetHostsContext = createContext<SheetHosts | null>(null);

interface PlayerSheetProps {
  placement: SheetPlacement;
  title: string;
  /** Shown after the title, such as the show's name or how the stream is sent. */
  aside?: ReactNode;
  onClose: () => void;
  /** For content that scrolls by itself, like the episode list: it gets the sheet's full height. */
  fill?: boolean;
  children: ReactNode;
}

// Taps inside a menu must not reach the player, where they would pause or
// toggle fullscreen. Portals pass events up the React tree, not the page's.
const keep = (e: SyntheticEvent) => e.stopPropagation();

export function PlayerSheet({ placement, title, aside, onClose, fill = false, children }: PlayerSheetProps) {
  const local = useLabel();
  const hosts = use(SheetHostsContext);
  const layer = (
    <>
      <div
        className={cx(styles.scrim, placement === "bottom" ? styles.scrimBottom : styles.scrimSide)}
        data-player-sheet
        aria-hidden
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        onPointerUp={keep}
        onDoubleClick={keep}
      />
      <div
        className={cx(styles.sheet, placement === "bottom" ? styles.bottom : styles.side, fill && styles.fill)}
        role="dialog"
        aria-label={title}
        data-player-sheet
        onClick={keep}
        onPointerUp={keep}
        onDoubleClick={keep}
      >
        {placement === "bottom" && <span className={styles.grip} aria-hidden />}
        <div className={styles.head}>
          <span className={styles.title}>{title}</span>
          {aside && <span className={styles.aside}>{aside}</span>}
          <button type="button" className={styles.close} aria-label={local("Close")} onClick={onClose}>
            <X aria-hidden />
          </button>
        </div>
        <div className={styles.body}>{children}</div>
      </div>
    </>
  );
  const host =
    placement === "side"
      ? hosts?.player.current
      : document.fullscreenElement
        ? hosts?.frame.current
        : document.body;
  return host ? createPortal(layer, host) : layer;
}
