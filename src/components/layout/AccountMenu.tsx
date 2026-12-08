import { useEffect, useId, useRef, useState } from "react";
import { LogOut } from "lucide-react";
import { useNavigate } from "react-router";
import { api, type UserResponse } from "@/api";
import { useCurrentUser } from "@/app/CurrentUser";
import { paths } from "@/app/paths";
import styles from "./AccountMenu.module.scss";

/** The avatar, opening a small menu with the account name and Sign out. */
export function AccountMenu({ user }: { user: UserResponse }) {
  const { setUser } = useCurrentUser();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !root.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const signOut = async () => {
    setBusy(true);
    // Signed out on this device even when the server cannot be reached.
    await api.signOut().catch(() => undefined);
    setUser(null);
    navigate(paths.signIn(), { replace: true });
  };

  return (
    <div ref={root} className={styles.root}>
      <button
        type="button"
        className={styles.avatar}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
      >
        <span aria-hidden>{user.name.charAt(0).toUpperCase()}</span>
        <span className="visually-hidden">Account menu for {user.name}</span>
      </button>
      {open && (
        <div id={menuId} role="menu" className={styles.menu}>
          <p className={styles.who}>
            <span className={styles.name}>{user.name}</span>
            <span className={styles.role}>{user.role === "super_admin" ? "Server owner" : "Member"}</span>
          </p>
          <button type="button" role="menuitem" className={styles.item} onClick={signOut} disabled={busy}>
            <LogOut aria-hidden />
            {busy ? "Signing out…" : "Sign out"}
          </button>
        </div>
      )}
    </div>
  );
}
