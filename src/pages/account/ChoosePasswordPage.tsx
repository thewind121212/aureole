import { useState, type FormEvent } from "react";
import { KeyRound } from "lucide-react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { api, ApiError } from "@/api";
import { useCurrentUser } from "@/app/CurrentUser";
import { paths } from "@/app/paths";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { AuthLayout } from "./AuthLayout";
import { safeNext } from "./next";
import styles from "./authForm.module.scss";

const MIN_CHARS = 10;
const MAX_BYTES = 256;

interface ChoosePasswordState {
  next?: string;
  currentPassword?: string;
}

/** The first step after signing in with a temporary password. */
export function ChoosePasswordPage() {
  const { status, user, setUser } = useCurrentUser();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state ?? {}) as ChoosePasswordState;
  const next = safeNext(state.next);
  const [current, setCurrent] = useState(state.currentPassword ?? "");
  const [chosen, setChosen] = useState("");
  const [repeated, setRepeated] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (status === "signed_out") return <Navigate to={paths.signIn()} replace />;
  if (status === "signed_in" && user && !user.must_change_password) return <Navigate to={next} replace />;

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
      navigate(next, { replace: true });
    } catch (cause) {
      setError(changeError(cause));
      setBusy(false);
    }
  };

  const signOut = async () => {
    await api.signOut().catch(() => undefined);
    setUser(null);
  };

  return (
    <AuthLayout
      title="Choose your password"
      subtitle={`${user ? `Welcome, ${user.name}. ` : ""}Pick a password only you know before you start watching.`}
      footer={
        <>
          Not you?{" "}
          <button type="button" className={styles.linkButton} onClick={signOut}>
            Sign out
          </button>
        </>
      }
    >
      <form className={styles.form} onSubmit={submit} noValidate>
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <TextField
          label="Current password"
          hint="The temporary password you were given."
          type="password"
          autoComplete="current-password"
          required
          value={current}
          onChange={(event) => setCurrent(event.target.value)}
        />
        <TextField
          label="New password"
          hint={`At least ${MIN_CHARS} characters. Signing in elsewhere ends when you change it.`}
          type="password"
          autoComplete="new-password"
          required
          value={chosen}
          onChange={(event) => setChosen(event.target.value)}
        />
        <TextField
          label="New password again"
          type="password"
          autoComplete="new-password"
          required
          value={repeated}
          error={repeated && chosen !== repeated ? "The two passwords are not the same." : null}
          onChange={(event) => setRepeated(event.target.value)}
        />
        <Button type="submit" size="lg" block icon={KeyRound} disabled={busy}>
          {busy ? "Saving…" : "Save and continue"}
        </Button>
      </form>
    </AuthLayout>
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
