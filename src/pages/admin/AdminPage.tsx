import { useSessionCache } from "@/app/SessionCache";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  Activity,
  Ban,
  Check,
  Copy,
  HardDrive,
  KeyRound,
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
  type TemporaryPasswordResponse,
  type UserId,
  type UserResponse,
} from "@/api";
import { useCurrentUser } from "@/app/CurrentUser";
import { useLanguage } from "@/app/Language";
import { paths } from "@/app/paths";
import { Notice } from "@/components/feedback/Notice";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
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
  action: "reset" | "disable" | "delete";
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

  const [secret, setSecret] = useState<{ label: string; data: TemporaryPasswordResponse } | null>(null);
  const [copied, setCopied] = useState(false);
  const secretCodeRef = useRef<HTMLElement>(null);

  const [confirm, setConfirm] = useState<PendingConfirm | null>(null);
  const [busyUserId, setBusyUserId] = useState<UserId | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [rescanning, setRescanning] = useState(false);
  const [refreshingCatalog, setRefreshingCatalog] = useState(false);
  const [serverNote, setServerNote] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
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
  }, [isSuperAdmin, seesWatching, refreshes]);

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
      setCreateError("Use 3 to 32 letters, numbers, dots, hyphens or underscores.");
      return;
    }
    setCreating(true);
    setCreateError(null);
    setActionError(null);
    try {
      const created = await api.createUser(cleaned);
      setNewName("");
      setSecret({ label: `Temporary password for ${created.user.name}`, data: created });
      setCopied(false);
      await load();
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "name_taken") {
        setCreateError(`The name “${cleaned}” is already taken.`);
      } else {
        setCreateError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      setCreating(false);
    }
  };

  const handleCopySecret = async () => {
    if (!secret) return;
    const text = secret.data.temporary_password;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        return;
      }
    } catch {
      // Fall back to selecting the code element on plain HTTP.
    }
    const el = secretCodeRef.current;
    if (el) {
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  };

  const runUserAction = async (user: UserResponse, action: "reset" | "disable" | "enable" | "delete") => {
    setBusyUserId(user.id);
    setActionError(null);
    setConfirm(null);
    try {
      if (action === "reset") {
        const result = await api.resetUserPassword(user.id);
        setSecret({ label: `New temporary password for ${result.user.name}`, data: result });
        setCopied(false);
      } else if (action === "disable") {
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

      {secret && (
        <section className={styles.secretBanner} aria-live="polite">
          <div className={styles.secretHead}>
            <div className={styles.secretTitle}>
              <KeyRound aria-hidden />
              <strong>{secret.label}</strong>
            </div>
            <button
              type="button"
              className={styles.secretClose}
              aria-label="Dismiss temporary password"
              onClick={() => setSecret(null)}
            >
              <X aria-hidden />
            </button>
          </div>
          <p className={styles.secretHint}>
            Shown once and cannot be fetched again. Pass it to <strong>{secret.data.user.name}</strong> — they will
            choose their own password when they sign in.
          </p>
          <div className={styles.secretRow}>
            <code ref={secretCodeRef} className={styles.secretCode}>
              {secret.data.temporary_password}
            </code>
            <Button variant="secondary" size="sm" icon={copied ? Check : Copy} onClick={() => void handleCopySecret()}>
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </section>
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
                Add account
              </h2>
              <form className={styles.createForm} onSubmit={(event) => void handleCreate(event)} noValidate>
                <TextField
                  label="Account name"
                  placeholder="linh"
                  hint="3 to 32 characters: a-z, 0-9, . _ -"
                  error={createError}
                  value={newName}
                  onChange={(event) => {
                    setNewName(event.target.value);
                    if (createError) setCreateError(null);
                  }}
                  autoComplete="off"
                  disabled={creating}
                />
                <Button type="submit" icon={UserPlus} disabled={creating || !newName.trim()}>
                  {creating ? "Creating…" : "Create account"}
                </Button>
              </form>
            </section>

          )}

          {isSuperAdmin && (
            <section className={styles.panel} aria-labelledby="accounts-list-title">
              <h2 id="accounts-list-title" className={styles.panelTitle}>
                <ShieldCheck aria-hidden />
                Accounts ({users.length})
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
                          ) : user.must_change_password ? (
                            <Badge tone="warning">Waiting for first sign-in</Badge>
                          ) : (
                            <Badge tone="success">Active</Badge>
                          )}
                        </div>
                        <p className={styles.userMeta}>Added {formatDate(user.created_at)}</p>
                      </div>

                      {!isOwner && !rowConfirm && (
                        <div className={styles.userActions}>
                          <Button
                            variant="secondary"
                            size="sm"
                            icon={KeyRound}
                            disabled={busy}
                            onClick={() => setConfirm({ userId: user.id, action: "reset" })}
                          >
                            Reset password
                          </Button>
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
                            {rowConfirm.action === "reset" &&
                              `Reset ${user.name}’s password? Their devices will be signed out and playback stopped.`}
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
  if (action === "reset") return "Reset password";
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
