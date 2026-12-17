import { Local, useLanguage } from "@/app/Language";
import { useEffect, useId, useRef, useState } from "react";
import { Activity, LogOut, Settings, ShieldCheck } from "lucide-react";
import { Link, useLocation } from "react-router";
import type { UserResponse } from "@/api";
import { paths } from "@/app/paths";
import { may } from "@/app/permissions";
import { useSignOut } from "@/app/useSignOut";
import { UserAvatar } from "@/components/ui/UserAvatar";
import styles from "./AccountMenu.module.scss";

export function AccountMenu({ user }: { user: UserResponse }) {
  const vi = useLanguage().language === "vi";
  const { logout, signOut } = useSignOut();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const location = useLocation();

  useEffect(() => setOpen(false), [location]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [open]);

  return (
    <div
      ref={root}
      className={styles.root}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={styles.avatar}
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={vi ? `Tài khoản của ${user.name}` : `Account menu for ${user.name}`}
        onClick={() => setOpen((value) => !value)}
      >
        <UserAvatar userId={user.id} name={user.name} />
      </button>
      {open && (
        <div id={menuId} className={styles.menu}>
          <p className={styles.who}>
            <span className={styles.name}>{user.name}</span>
            <span className={styles.role}>
              <Local text={user.role === "super_admin" ? "Server owner" : "Member"} />
            </span>
          </p>
          <Link to={paths.settings} className={styles.item} onClick={() => setOpen(false)}>
            <Settings aria-hidden />
            <Local text="Settings" />
          </Link>
          {(may(user, "see_watching") || may(user, "refresh_library")) && (
            <Link to={paths.admin} className={styles.item} onClick={() => setOpen(false)}>
              <ShieldCheck aria-hidden />
              {user.role === "super_admin" ? (vi ? "Quản trị" : "Admin") : (vi ? "Máy chủ" : "Server")}
            </Link>
          )}
          <Link to={paths.status} className={styles.item} onClick={() => setOpen(false)}>
            <Activity aria-hidden />
            <Local text="Status" />
          </Link>
          <button type="button" className={styles.item} onClick={signOut} disabled={logout === "pending"}>
            <LogOut aria-hidden />
            <Local text={logout === "pending" ? "Signing out…" : "Sign out"} />
          </button>
          {logout === "failed" && (
            <p role="alert" className={styles.error}>
              {vi ? "Không đăng xuất được. Hãy thử lại." : "Couldn’t sign out. Try again."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
