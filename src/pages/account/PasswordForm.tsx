import { label, useLanguage } from "@/app/Language";
import { useState, type FormEvent } from "react";
import { KeyRound } from "lucide-react";
import { api, ApiError } from "@/api";
import { useCurrentUser } from "@/app/CurrentUser";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import styles from "./authForm.module.scss";

const MIN_CHARS = 10;
const MAX_BYTES = 256;

export function PasswordForm({
  onCancel,
  initialPassword,
  onSaved,
  temporary = false,
}: {
  onCancel?: () => void;
  initialPassword?: string;
  onSaved: () => void;
  temporary?: boolean;
}) {
  const { language } = useLanguage();
  const { setUser } = useCurrentUser();
  const [current, setCurrent] = useState(initialPassword ?? "");
  const [chosen, setChosen] = useState("");
  const [repeated, setRepeated] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const problem = passwordProblem(chosen, repeated, current);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { user: updated } = await api.changePassword(current, chosen);
      setUser(updated);
      onSaved();
    } catch (cause) {
      setError(changeError(cause));
      setBusy(false);
    }
  };

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <TextField
        label={label("Current password", language)}
        hint={temporary ? "The temporary password you were given." : undefined}
        type="password"
        autoComplete="current-password"
        required
        value={current}
        onChange={(event) => setCurrent(event.target.value)}
      />
      <TextField
        label={label("New password", language)}
        hint={
          language === "vi"
            ? `Ít nhất ${MIN_CHARS} ký tự. Các thiết bị khác sẽ đăng xuất.`
            : `At least ${MIN_CHARS} characters. Changing it signs you out on other devices.`
        }
        type="password"
        autoComplete="new-password"
        required
        value={chosen}
        onChange={(event) => setChosen(event.target.value)}
      />
      <TextField
        label={label("New password again", language)}
        type="password"
        autoComplete="new-password"
        required
        value={repeated}
        error={repeated && chosen !== repeated ? "The two passwords are not the same." : null}
        onChange={(event) => setRepeated(event.target.value)}
      />
      <Button type="submit" size="lg" block icon={KeyRound} disabled={busy}>
        {busy ? "Saving…" : temporary ? "Save and continue" : "Change password"}
      </Button>
      {onCancel && (
        <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      )}
    </form>
  );
}

/** The server checks the same rules; checking here first answers at once. */
function passwordProblem(chosen: string, repeated: string, current: string): string | null {
  if (!current) return "Type your current password.";
  if ([...chosen].length < MIN_CHARS) return `The new password needs at least ${MIN_CHARS} characters.`;
  if (new TextEncoder().encode(chosen).length > MAX_BYTES) return "The new password is too long.";
  if (chosen !== repeated) return "The two passwords are not the same.";
  if (chosen === current) return "Pick a password different from the current one.";
  return null;
}

function changeError(cause: unknown): string {
  if (cause instanceof ApiError) {
    if (cause.code === "invalid_credentials") return "The current password is wrong.";
    if (cause.code === "password_unchanged") return "Pick a password different from the current one.";
    return cause.message;
  }
  return "The server could not be reached. Check your connection and try again.";
}
