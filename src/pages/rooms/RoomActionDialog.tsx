import { useId, useLayoutEffect, useRef } from "react";
import { useLanguage } from "@/app/Language";
import { Button } from "@/components/ui/Button";
import styles from "./RoomWatchPage.module.scss";

export interface RoomAction {
  title: string;
  message?: string;
  label: string;
  onConfirm: () => void;
  /** A milder way through, offered beside the main (red) action. */
  alternative?: { label: string; onConfirm: () => void };
}

export function RoomActionDialog({ action, dismiss }: { action: RoomAction; dismiss: () => void }) {
  const vi = useLanguage().language === "vi";
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  return (
    <dialog
      className={styles.actionDialog}
      ref={dialog}
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={action.message ? descriptionId : undefined}
      onCancel={dismiss}
      onKeyDown={event => event.stopPropagation()}
      onClick={event => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <div>
        <h2 id={titleId}>{action.title}</h2>
        {action.message && <p id={descriptionId}>{action.message}</p>}
        <footer>
          <Button variant={action.alternative ? "ghost" : "secondary"} onClick={dismiss}>{vi ? "Hủy" : "Cancel"}</Button>
          {action.alternative && (
            <Button
              variant="secondary"
              onClick={() => {
                dismiss();
                action.alternative?.onConfirm();
              }}
            >
              {action.alternative.label}
            </Button>
          )}
          <Button
            variant="danger"
            onClick={() => {
              dismiss();
              action.onConfirm();
            }}
          >
            {action.label}
          </Button>
        </footer>
      </div>
    </dialog>
  );
}
