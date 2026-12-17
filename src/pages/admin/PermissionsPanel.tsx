import { useEffect, useState, type ReactNode } from "react";
import { Check, SlidersHorizontal } from "lucide-react";
import { api, type MaxQuality, type Permission, type Permissions, type UserId, type UserResponse } from "@/api";
import { useLanguage } from "@/app/Language";
import { PERMISSIONS, samePermissions, withPermission } from "@/app/permissions";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cx } from "@/lib/cx";
import { PERMISSION_GROUPS, QUALITY_CHOICES } from "./permissionGroups";
import styles from "./PermissionsPanel.module.scss";

type Selected = "defaults" | UserId;

interface PermissionsPanelProps {
  users: UserResponse[];
  /** After the server saved an account's permissions. */
  onUserChanged: (user: UserResponse) => void;
}

/**
 * The super admin's switches for what each account may use, and for what a
 * new account starts with. Every click is saved at once.
 */
export function PermissionsPanel({ users, onUserChanged }: PermissionsPanelProps) {
  const vi = useLanguage().language === "vi";
  const words = (text: { vi: string; en: string }) => (vi ? text.vi : text.en);
  const [defaults, setDefaults] = useState<Permissions | null>(null);
  const [picked, setSelected] = useState<Selected>(
    () => users.find((user) => user.role !== "super_admin")?.id ?? "defaults",
  );
  // An account deleted while picked leaves the defaults showing.
  const selected: Selected = picked === "defaults" || users.some((user) => user.id === picked) ? picked : "defaults";
  // What was just clicked, shown while the server saves it.
  const [draft, setDraft] = useState<{ for: Selected; permissions: Permissions } | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api.permissionDefaults(controller.signal).then(setDefaults, (cause: unknown) => {
      if (!controller.signal.aborted) setStatus({ ok: false, text: message(cause) });
    });
    return () => controller.abort();
  }, []);

  const account = selected === "defaults" ? null : (users.find((user) => user.id === selected) ?? null);
  const owner = account?.role === "super_admin";
  const stored = account ? account.permissions : defaults;
  const shown = draft?.for === selected ? draft.permissions : stored;
  const locked = owner || draft !== null || !shown;

  async function save(next: Permissions) {
    const target = selected;
    setDraft({ for: target, permissions: next });
    setStatus(null);
    try {
      if (target === "defaults") {
        setDefaults(await api.savePermissionDefaults(next));
      } else {
        onUserChanged(await api.setUserPermissions(target, next));
      }
      setStatus({ ok: true, text: vi ? "Đã lưu." : "Saved." });
    } catch (cause) {
      setStatus({ ok: false, text: (vi ? "Không lưu được: " : "Not saved: ") + message(cause) });
    } finally {
      setDraft(null);
    }
  }

  const count = (permissions: Permissions) => `${permissions.granted.length}/${PERMISSIONS.length}`;
  const qualityLabel = (max: MaxQuality) => words(QUALITY_CHOICES.find((choice) => choice.value === max)!.label);
  const summary = (permissions: Permissions | null, isOwner: boolean) => {
    if (isOwner) return vi ? "Mọi quyền, không tắt được" : "Everything, always";
    if (!permissions) return vi ? "Đang tải…" : "Loading…";
    return vi
      ? `${count(permissions)} quyền · tối đa ${qualityLabel(permissions.max_quality)}`
      : `${count(permissions)} permissions · up to ${qualityLabel(permissions.max_quality)}`;
  };

  const title = account ? account.name : vi ? "Mặc định cho tài khoản mới" : "Defaults for new accounts";
  const subtitle = !account
    ? vi
      ? "Tài khoản hiện có giữ nguyên quyền."
      : "Existing accounts keep their permissions."
    : owner
      ? vi
        ? "Chủ server"
        : "Server owner"
      : summary(shown, false) + (account.disabled ? (vi ? " · đang bị khoá" : " · disabled") : "");
  const notice = !account
    ? vi
      ? "Khách mới vào phòng qua liên kết chỉ dùng giới hạn chất lượng."
      : "New link guests inherit only the video quality limit."
    : owner
      ? vi
        ? "Chủ server luôn có mọi quyền. Không ai tắt được, kể cả chính tài khoản này."
        : "The server owner always has everything. No one can turn it off, this account included."
      : null;
  const canReset = Boolean(account && !owner && defaults && shown && !samePermissions(shown, defaults));

  return (
    <section className={styles.root} aria-labelledby="permissions-title">
      <header className={styles.head}>
        <h2 id="permissions-title" className={styles.heading}>
          {vi ? "Tài khoản và quyền" : "Accounts and permissions"}
        </h2>
        <p className={styles.lead}>
          {vi
            ? "Chọn một tài khoản để bật hoặc tắt từng quyền. Máy chủ chặn luôn, không chỉ ẩn nút trên giao diện."
            : "Pick an account to turn each permission on or off. The server enforces them, not just the buttons."}
        </p>
      </header>

      <div className={styles.columns}>
        <nav className={styles.accounts} aria-label={vi ? "Tài khoản" : "Accounts"}>
          <ul>
            <li className={styles.defaultsItem}>
              <AccountButton
                pressed={selected === "defaults"}
                onPick={() => setSelected("defaults")}
                avatar={<SlidersHorizontal aria-hidden />}
                name={vi ? "Mặc định" : "Defaults"}
                summary={summary(defaults, false)}
              />
            </li>
            {users.map((user) => {
              const isOwner = user.role === "super_admin";
              return (
                <li key={user.id}>
                  <AccountButton
                    pressed={selected === user.id}
                    onPick={() => setSelected(user.id)}
                    avatar={Array.from(user.name)[0]?.toUpperCase()}
                    owner={isOwner}
                    name={user.name}
                    badge={
                      isOwner ? (
                        <Badge tone="accent">{vi ? "Chủ server" : "Server owner"}</Badge>
                      ) : user.disabled ? (
                        <Badge tone="danger">{vi ? "Đã khoá" : "Disabled"}</Badge>
                      ) : (
                        <Badge>{vi ? "Thành viên" : "Member"}</Badge>
                      )
                    }
                    summary={summary(user.permissions, isOwner)}
                  />
                </li>
              );
            })}
          </ul>
        </nav>

        <div className={styles.editor}>
          <div className={styles.editorHead}>
            <span className={cx(styles.avatar, styles.avatarLarge, owner && styles.avatarOwner)} aria-hidden>
              {account ? Array.from(account.name)[0]?.toUpperCase() : "+"}
            </span>
            <div className={styles.editorTitle}>
              <h3>{title}</h3>
              <p>{subtitle}</p>
            </div>
            {canReset && (
              <Button variant="secondary" size="sm" disabled={locked} onClick={() => defaults && void save(defaults)}>
                {vi ? "Về mặc định" : "Back to defaults"}
              </Button>
            )}
          </div>

          {notice && <p className={styles.notice}>{notice}</p>}
          <p
            className={cx(styles.status, status?.ok && styles.statusOk, status && !status.ok && styles.statusError)}
            role="status"
          >
            <Check aria-hidden />
            {status?.text ??
              (vi ? "Mỗi thay đổi được lưu ngay khi bấm." : "Each change is saved as you click.")}
          </p>

          {PERMISSION_GROUPS.map((group) => {
            const keys = group.rows
              .map((row) => row.key)
              .filter((key): key is Permission => key !== "max_quality");
            const on = shown ? keys.filter((key) => shown.granted.includes(key)).length : 0;
            return (
              <section key={group.title.en} className={styles.group} aria-label={words(group.title)}>
                <div className={styles.groupHead}>
                  <h4 className={cx(group.admin && styles.adminTitle)}>{words(group.title)}</h4>
                  <span>{vi ? `${on}/${keys.length} đang bật` : `${on}/${keys.length} on`}</span>
                </div>
                {group.hint && <p className={styles.hint}>{words(group.hint)}</p>}
                {group.rows.map((row) => {
                  const Icon = row.icon;
                  const quality = row.key === "max_quality";
                  const granted = quality || Boolean(shown?.granted.includes(row.key as Permission));
                  return (
                    <div
                      key={row.key}
                      className={cx(styles.row, quality && styles.qualityRow, owner && styles.rowLocked)}
                    >
                      <div className={styles.rowText}>
                        <span className={cx(styles.tile, granted && styles.tileOn)} aria-hidden>
                          <Icon />
                        </span>
                        <div>
                          <span className={styles.rowTitle}>{words(row.title)}</span>
                          <p>{words(row.detail)}</p>
                        </div>
                      </div>
                      {quality ? (
                        <div role="group" aria-label={words(row.title)} className={styles.segments}>
                          {QUALITY_CHOICES.map((choice) => (
                            <button
                              key={choice.value}
                              type="button"
                              aria-pressed={shown?.max_quality === choice.value}
                              disabled={locked}
                              onClick={() => shown && void save({ ...shown, max_quality: choice.value })}
                            >
                              {words(choice.label)}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={granted}
                          aria-label={words(row.title)}
                          disabled={locked}
                          className={styles.switch}
                          onClick={() => shown && void save(withPermission(shown, row.key as Permission, !granted))}
                        >
                          <span className={styles.track}>
                            <span className={styles.knob} />
                          </span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function AccountButton({
  pressed,
  onPick,
  avatar,
  owner = false,
  name,
  badge,
  summary,
}: {
  pressed: boolean;
  onPick: () => void;
  avatar: ReactNode;
  owner?: boolean;
  name: string;
  badge?: ReactNode;
  summary: string;
}) {
  return (
    <button type="button" aria-pressed={pressed} className={styles.account} onClick={onPick}>
      <span className={cx(styles.avatar, owner && styles.avatarOwner)} aria-hidden>
        {avatar}
      </span>
      <span className={styles.accountText}>
        <span className={styles.accountName}>
          <strong>{name}</strong>
          {badge}
        </span>
        <span className={styles.accountSummary}>{summary}</span>
      </span>
    </button>
  );
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
