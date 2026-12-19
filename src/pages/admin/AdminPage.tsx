import { useSessionCache } from "@/app/SessionCache";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  Activity,
  Ban,
  Check,
  MailPlus,
  Pencil,
  HardDrive,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from "lucide-react";
import {
  api,
  ApiError,
  type AdminSessionResponse,
  type CatalogStatusResponse,
  type StatsResponse,
  type UserId,
  type UserResponse,
} from "@/api";
import { useCurrentUser } from "@/app/CurrentUser";
import { useLanguage } from "@/app/Language";
import { paths } from "@/app/paths";
import { Notice } from "@/components/feedback/Notice";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { TextField } from "@/components/ui/TextField";
import { cx } from "@/lib/cx";
import { formatBytes, plural } from "@/lib/format";
import { PermissionsPanel } from "./PermissionsPanel";
import styles from "./AdminPage.module.scss";

const NAME_PATTERN = /^[a-z0-9._-]{3,32}$/;

type PendingConfirm = {
  userId: UserId;
  action: "disable" | "delete";
};

export function AdminPage() {
  const cache = useSessionCache();
  const { isSuperAdmin, can } = useCurrentUser();
  // Someone the super admin trusted with one of these sees only that part of the page.
  const seesWatching = can("see_watching");
  const refreshes = can("refresh_library");
  const opens = isSuperAdmin || seesWatching || refreshes;
  const vi = useLanguage().language === "vi";
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [users, setUsers] = useState<UserResponse[]>([]);
  const [sessions, setSessions] = useState<AdminSessionResponse[]>([]);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [catalog, setCatalog] = useState<CatalogStatusResponse | null>(null);

  const [newName, setNewName] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [newEmail, setNewEmail] = useState("");
  const [confirm, setConfirm] = useState<PendingConfirm | null>(null);
  const [busyUserId, setBusyUserId] = useState<UserId | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [rescanning, setRescanning] = useState(false);
  const [refreshingCatalog, setRefreshingCatalog] = useState(false);
  const [serverNote, setServerNote] = useState<string | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setError(null);
      try {
        const [userList, sessionList, engineStats, catalogState] = await Promise.all([
          isSuperAdmin ? api.listUsers(signal) : [],
          seesWatching ? api.listAdminSessions(signal) : [],
          isSuperAdmin ? api.stats(signal) : null,
          refreshes ? api.catalogStatus(signal) : null,
        ]);
        if (signal?.aborted) return;
        setUsers(userList);
        setSessions(sessionList);
        setStats(engineStats);
        setCatalog(catalogState);
      } catch (cause) {
        if (signal?.aborted) return;
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [isSuperAdmin, seesWatching, refreshes],
  );

  useEffect(() => {
    if (!opens) return;
    const controller = new AbortController();
    setLoading(true);
    void load(controller.signal);
    return () => controller.abort();
  }, [opens, load]);

  if (!opens) {
    return (
      <div className={cx("container", styles.page)}>
        <Notice
          kind="error"
          title="Only the server owner can manage accounts."
          action={
            <ButtonLink to={paths.home} variant="secondary">
              Back to home
            </ButtonLink>
          }
        >
          Sign in as the server owner to add or change accounts.
        </Notice>
      </div>
    );
  }

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    const cleaned = newName.trim().toLowerCase();
    if (!NAME_PATTERN.test(cleaned)) {
      setCreateError(
        vi ? "Dùng 3–32 ký tự a-z, 0-9, . _ -" : "Use 3 to 32 letters, numbers, dots, hyphens or underscores.",
      );
      return;
    }
    setCreating(true);
    setCreateError(null);
    setActionError(null);
    try {
      await api.createUser(cleaned, newEmail.trim());
      setNewName("");
      setNewEmail("");
      await load();
    } catch (cause) {
      setCreateError(accountError(cause, vi));
    } finally {
      setCreating(false);
    }
  };

  const runUserAction = async (user: UserResponse, action: "disable" | "enable" | "delete") => {
    setBusyUserId(user.id);
    setActionError(null);
    setConfirm(null);
    try {
      if (action === "disable") {
        await api.disableUser(user.id);
      } else if (action === "enable") {
        await api.enableUser(user.id);
      } else if (action === "delete") {
        await api.deleteUser(user.id);
      }
      await load();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusyUserId(null);
    }
  };

  const handleRescan = async () => {
    setRescanning(true);
    setServerNote(null);
    setActionError(null);
    try {
      const result = await api.rescanMovies();
      cache.invalidateLibrary();
      setServerNote(`Library rescanned: ${plural(result.discovered, "file")} found.`);
      await load();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRescanning(false);
    }
  };

  const handleRefreshCatalog = async () => {
    setRefreshingCatalog(true);
    setServerNote(null);
    setActionError(null);
    try {
      const updated = await api.refreshCatalog();
      cache.invalidateLibrary();
      setCatalog(updated);
      setServerNote(
        updated.connected
          ? `HolyArrs refreshed: ${plural(updated.titles, "title")} matched.`
          : "HolyArrs API key is not configured on this server.",
      );
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRefreshingCatalog(false);
    }
  };

  return (
    <div className={cx("container", styles.page)}>
      <SectionHeader
        title={isSuperAdmin ? "Manage accounts" : vi ? "Máy chủ" : "Server"}
        subtitle={
          loading
            ? "Loading accounts and server activity…"
            : isSuperAdmin
              ? `${plural(users.length, "account")} · ${plural(sessions.length, "active stream")}`
              : seesWatching
                ? plural(sessions.length, "active stream")
                : undefined
        }
        actions={
          <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => void load()} disabled={loading}>
            Refresh
          </Button>
        }
      />

      {error && (
        <Notice
          kind="error"
          title="Admin data could not be loaded."
          action={
            <Button variant="secondary" icon={RotateCw} onClick={() => void load()}>
              Try again
            </Button>
          }
        >
          {error}
        </Notice>
      )}

      {actionError && (
        <Notice kind="error" title="That action did not finish.">
          {actionError}
        </Notice>
      )}

      {serverNote && <p className={styles.serverNote}>{serverNote}</p>}

      {loading ? (
        <div className={styles.skeletons} role="status">
          <span className="visually-hidden">Loading accounts</span>
          <Skeleton className={styles.skeletonCard} />
          <Skeleton className={styles.skeletonCard} />
        </div>
      ) : (
        <div className={styles.layout}>
          {isSuperAdmin && (
            <section className={styles.panel} aria-labelledby="add-account-title">
              <h2 id="add-account-title" className={styles.panelTitle}>
                <UserPlus aria-hidden />
                {vi ? "Thêm tài khoản" : "Add account"}
              </h2>
              <form className={styles.createForm} onSubmit={(event) => void handleCreate(event)}>
                <TextField
                  required
                  label={vi ? "Tên đăng nhập" : "Account name"}
                  placeholder="linh"
                  hint={vi ? "3–32 ký tự a-z, 0-9, . _ -" : "3 to 32 characters a-z, 0-9, . _ -"}
                  value={newName}
                  onChange={(event) => {
                    setNewName(event.target.value);
                    if (createError) setCreateError(null);
                  }}
                  autoComplete="off"
                  disabled={creating}
                />
                <TextField
                  label={vi ? "Email đăng nhập" : "Sign-in email"}
                  type="email"
                  required
                  autoComplete="off"
                  disabled={creating}
                  value={newEmail}
                  onChange={(event) => {
                    setNewEmail(event.target.value);
                    setCreateError(null);
                  }}
                />
                <Button type="submit" icon={UserPlus} disabled={creating || !newName.trim() || !newEmail.trim()}>
                  {creating ? (vi ? "Đang tạo…" : "Creating…") : vi ? "Tạo tài khoản" : "Create account"}
                </Button>
                {createError && (
                  <p className={styles.emailError} role="alert">
                    {createError}
                  </p>
                )}
              </form>
            </section>
          )}

          {isSuperAdmin && (
            <section className={styles.panel} aria-labelledby="accounts-list-title">
              <h2 id="accounts-list-title" className={styles.panelTitle}>
                <ShieldCheck aria-hidden />
                {vi ? "Tài khoản" : "Accounts"} ({users.length})
              </h2>
              <ul className={styles.userList}>
                {users.map((user) => {
                  const isOwner = user.role === "super_admin";
                  const busy = busyUserId === user.id;
                  const rowConfirm = confirm?.userId === user.id ? confirm : null;
                  return (
                    <li key={user.id} className={styles.userRow}>
                      <div className={styles.userInfo}>
                        <div className={styles.userNameLine}>
                          <span className={styles.userName}>{user.name}</span>
                          {isOwner ? (
                            <Badge tone="accent">Server owner</Badge>
                          ) : user.disabled ? (
                            <Badge tone="danger">Disabled</Badge>
                          ) : (
                            <Badge tone="success">Active</Badge>
                          )}
                        </div>
                        <AccountEmail user={user} disabled={busy || !!rowConfirm} onSaved={load} />
                        <p className={styles.userMeta}>
                          {vi ? "Đã thêm" : "Added"} {formatDate(user.created_at)}
                        </p>
                      </div>

                      {!isOwner && !rowConfirm && (
                        <div className={styles.userActions}>
                          {user.disabled ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={UserCheck}
                              disabled={busy}
                              onClick={() => void runUserAction(user, "enable")}
                            >
                              Enable
                            </Button>
                          ) : (
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={Ban}
                              disabled={busy}
                              onClick={() => setConfirm({ userId: user.id, action: "disable" })}
                            >
                              Disable
                            </Button>
                          )}
                          <Button
                            variant="danger"
                            size="sm"
                            icon={Trash2}
                            disabled={busy}
                            onClick={() => setConfirm({ userId: user.id, action: "delete" })}
                          >
                            Delete
                          </Button>
                        </div>
                      )}

                      {rowConfirm && (
                        <div className={styles.confirmBar} role="alert">
                          <p className={styles.confirmText}>
                            {rowConfirm.action === "disable" &&
                              `Disable ${user.name}? They will be signed out and their playback stopped.`}
                            {rowConfirm.action === "delete" &&
                              `Delete ${user.name}? Their account and watch progress will be permanently removed.`}
                          </p>
                          <div className={styles.confirmActions}>
                            <Button
                              variant={rowConfirm.action === "delete" ? "danger" : "primary"}
                              size="sm"
                              disabled={busy}
                              onClick={() => void runUserAction(user, rowConfirm.action)}
                            >
                              {busy ? "Working…" : confirmButtonLabel(rowConfirm.action)}
                            </Button>
                            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirm(null)}>
                              Cancel
                            </Button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {isSuperAdmin && (
            <PermissionsPanel
              users={users}
              onUserChanged={(changed) =>
                setUsers((list) => list.map((user) => (user.id === changed.id ? changed : user)))
              }
            />
          )}

          <div className={styles.statusGrid}>
            {seesWatching && (
              <section className={styles.panel} aria-labelledby="watching-now-title">
                <h2 id="watching-now-title" className={styles.panelTitle}>
                  <Activity aria-hidden />
                  Watching now ({sessions.length})
                </h2>
                {stats && (
                  <p className={styles.statsLine}>
                    RAM buffer: {formatBytes(stats.global_buffered_bytes)} / {formatBytes(stats.max_global_bytes)} (
                    {stats.ram_utilization_pct.toFixed(0)}%) · Encoder: {stats.best_encoder}
                  </p>
                )}
                {sessions.length === 0 ? (
                  <p className={styles.muted}>No one is watching right now.</p>
                ) : (
                  <ul className={styles.sessionList}>
                    {sessions.map((session) => (
                      <li key={session.session_id} className={styles.sessionRow}>
                        <div>
                          <span className={styles.sessionUser}>{session.owner_name ?? "Unknown account"}</span>
                          <span className={styles.sessionDetail}>
                            {describeDecision(session.decision)} · {formatBytes(session.buffered_bytes)} buffered
                          </span>
                        </div>
                        <Badge tone="glow">{typeof session.status === "string" ? session.status : "Failed"}</Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {refreshes && (
              <section className={styles.panel} aria-labelledby="library-status-title">
                <h2 id="library-status-title" className={styles.panelTitle}>
                  <HardDrive aria-hidden />
                  Library &amp; HolyArrs
                </h2>
                {catalog && (
                  <div className={styles.catalogMeta}>
                    <div className={styles.catalogLine}>
                      <span>HolyArrs status</span>
                      <Badge tone={catalog.connected ? "success" : "warning"}>
                        {catalog.connected ? `Connected · ${plural(catalog.titles, "title")}` : "Not configured"}
                      </Badge>
                    </div>
                    {catalog.fetched_at && (
                      <p className={styles.muted}>Last synced {formatDateTime(catalog.fetched_at)}</p>
                    )}
                    {catalog.last_error && <p className={styles.errorText}>{catalog.last_error}</p>}
                    {!catalog.connected && (
                      <p className={styles.muted}>
                        Add a read-scope owner API key to <code>data/holyarrs-api-key</code> and restart the server to
                        show posters and descriptions.
                      </p>
                    )}
                  </div>
                )}
                <div className={styles.serverActions}>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={RefreshCw}
                    disabled={rescanning}
                    onClick={() => void handleRescan()}
                  >
                    {rescanning ? "Rescanning…" : "Rescan library"}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={RotateCw}
                    disabled={refreshingCatalog || !catalog?.connected}
                    onClick={() => void handleRefreshCatalog()}
                  >
                    {refreshingCatalog ? "Refreshing…" : "Refresh HolyArrs"}
                  </Button>
                </div>
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function confirmButtonLabel(action: PendingConfirm["action"]): string {
  if (action === "disable") return "Disable account";
  return "Delete account";
}

function describeDecision(decision: AdminSessionResponse["decision"]): string {
  if (decision === "DirectPlay") return "Direct Play";
  if (typeof decision === "object" && "DirectStreamRemux" in decision) return "Direct Stream";
  if (typeof decision === "object" && "Transcode" in decision) return `Transcode (${decision.Transcode.tier_name})`;
  return "Streaming";
}

function formatDate(unixSecs: number): string {
  return new Date(unixSecs * 1000).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatDateTime(unixSecs: number): string {
  return new Date(unixSecs * 1000).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function accountError(cause: unknown, vi: boolean) {
  if (cause instanceof ApiError) {
    if (cause.code === "name_taken") return vi ? "Tên đăng nhập đã được dùng." : "That username is already taken.";
    if (cause.code === "email_taken" || cause.code === "conflict")
      return vi ? "Email đã được dùng." : "That email is already in use.";
    if (cause.code === "invalid_input") return vi ? "Hãy nhập email hợp lệ." : "Enter a valid email address.";
  }
  return vi ? "Không thể lưu tài khoản. Hãy thử lại." : "Couldn’t save the account. Try again.";
}

function AccountEmail({
  user,
  disabled,
  onSaved,
}: {
  user: UserResponse;
  disabled: boolean;
  onSaved: () => Promise<void>;
}) {
  const vi = useLanguage().language === "vi";
  const { user: current, setUser } = useCurrentUser();
  const [email, setEmail] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const close = () => {
    setConfirming(false);
    setEmail(null);
    setError(undefined);
    requestAnimationFrame(() => editButton.current?.focus());
  };

  if (email === null) {
    return (
      <div className={styles.emailLine}>
        <span>{user.email ?? (vi ? "Chưa có email" : "No email")}</span>
        {user.email ? (
          <IconButton
            icon={Pencil}
            size="lg"
            ref={editButton}
            disabled={disabled}
            label={vi ? `Sửa email của ${user.name}` : `Edit email for ${user.name}`}
            onClick={() => setEmail(user.email ?? "")}
          />
        ) : (
          <Button
            variant="secondary"
            icon={MailPlus}
            ref={editButton}
            disabled={disabled}
            aria-label={vi ? `Thêm email cho ${user.name}` : `Add email for ${user.name}`}
            onClick={() => setEmail("")}
          >
            {vi ? "Thêm email" : "Add email"}
          </Button>
        )}
      </div>
    );
  }

  const address = email.trim();
  const save = async () => {
    setBusy(true);
    try {
      await api.setUserEmail(user.id, address);
      if (current?.id === user.id) return setUser(null);
      await onSaved();
      close();
    } catch (cause) {
      setConfirming(false);
      setError(accountError(cause, vi));
    } finally {
      setBusy(false);
    }
  };

  if (confirming) {
    return (
      <div className={styles.confirmBar}>
        <p role="alert" className={styles.confirmText}>
          {user.email
            ? vi
              ? `Đổi email của ${user.name} thành ${address}? Tài khoản sẽ đăng xuất trên mọi thiết bị và dừng phát phim.`
              : `Change ${user.name}’s email to ${address}? This signs them out on all devices and stops playback.`
            : vi
              ? `Thêm ${address} cho ${user.name}? Tài khoản sẽ đăng xuất trên mọi thiết bị và dừng phát phim.`
              : `Add ${address} to ${user.name}? This signs them out on all devices and stops playback.`}
        </p>
        <div className={styles.confirmActions}>
          <Button disabled={busy || disabled} onClick={() => void save()}>
            {user.email ? (vi ? "Đổi email" : "Change email") : vi ? "Thêm email" : "Add email"}
          </Button>
          <Button autoFocus variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>
            {vi ? "Hủy" : "Cancel"}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form className={styles.emailLine} onSubmit={(event) => {
      event.preventDefault();
      setConfirming(true);
    }}>
      <TextField
        type="email"
        required
        autoFocus
        autoComplete="off"
        value={email}
        disabled={disabled || busy}
        label={vi ? `Email của ${user.name}` : `Email for ${user.name}`}
        onChange={(event) => {
          setEmail(event.target.value);
          setError(undefined);
        }}
      />
      <IconButton
        type="submit"
        size="lg"
        icon={Check}
        label={vi ? "Lưu email" : "Save email"}
        disabled={busy || disabled || !email.trim() || email.trim().toLowerCase() === user.email}
      />
      <IconButton
        size="lg"
        icon={X}
        label={vi ? "Hủy sửa email" : "Cancel email edit"}
        onClick={close}
        disabled={busy}
      />
      {error && (
        <p className={styles.emailError} role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
