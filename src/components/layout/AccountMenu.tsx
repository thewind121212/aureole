import { pending, useFilmSearches } from "@/app/FilmSearches";
import { Local } from "@/app/Language";
import { useEffect, useId, useRef, useState } from "react";
import { Activity, LogOut, Settings } from "lucide-react";
import { Link, useLocation } from "react-router";
import type { UserResponse } from "@/api";
import { useActivity } from "@/app/Activity";
import { plural } from "@/lib/format";
import { statusCounts } from "@/pages/queue/statusCounts";
import { paths } from "@/app/paths";
import { useSignOut } from "@/app/useSignOut";
import styles from "./AccountMenu.module.scss";

export function AccountMenu({ user }: { user: UserResponse }) {
  const { jobs } = useFilmSearches();
  const total = statusCounts(useActivity()).total + jobs.filter(j => pending(j) || j.unread).length;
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
        aria-label={`Account menu for ${user.name}${total ? ", " + plural(total, "pending task") : ""}`}
        onClick={() => setOpen((value) => !value)}
      >
        {user.name.charAt(0).toUpperCase()}
        {total > 0 && (
          <span className={styles.avatarCount} aria-hidden>
            {total > 99 ? "99+" : total}
          </span>
        )}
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
          <Link to={paths.status} className={styles.item} onClick={() => setOpen(false)}>
            <Activity aria-hidden />
            <Local text="Status" />
            {total > 0 && <span className={styles.count}>{total}</span>}
          </Link>
          <button type="button" className={styles.item} onClick={signOut} disabled={logout === "pending"}>
            <LogOut aria-hidden />
            <Local text={logout === "pending" ? "Signing out…" : "Sign out"} />
          </button>
          {logout === "failed" && (
            <p role="alert" className={styles.error}>
              Couldn’t sign out. Try again.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
