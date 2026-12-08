import { useState, type FormEvent } from "react";
import { LogIn } from "lucide-react";
import { Navigate, useNavigate, useSearchParams } from "react-router";
import { api, ApiError } from "@/api";
import { useCurrentUser } from "@/app/CurrentUser";
import { paths } from "@/app/paths";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { AuthLayout } from "./AuthLayout";
import { safeNext } from "./next";
import styles from "./authForm.module.scss";

export function SignInPage() {
  const { status, user, setUser } = useCurrentUser();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (status === "signed_in" && user && !user.must_change_password) return <Navigate to={next} replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { user: signedIn } = await api.signIn(name.trim(), password);
      setUser(signedIn);
      if (signedIn.must_change_password) {
        // The typed password fills "current password" on the next screen.
        navigate(paths.choosePassword, { replace: true, state: { next, currentPassword: password } });
      } else {
        navigate(next, { replace: true });
      }
    } catch (cause) {
      setError(signInError(cause));
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title="Sign in"
      subtitle="Use the account the server's owner made for you."
      footer="Forgot your password? Ask the owner of this server to reset it."
    >
      <form className={styles.form} onSubmit={submit}>
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <TextField
          label="Name"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <Button type="submit" size="lg" block icon={LogIn} disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </AuthLayout>
  );
}

function signInError(cause: unknown): string {
  if (cause instanceof ApiError) {
    // The server never says whether the name or the password was wrong.
    if (cause.code === "invalid_credentials") return "Wrong name or password.";
    // locked and account_disabled explain themselves, with when to try again.
    return cause.message;
  }
  return "The server could not be reached. Check your connection and try again.";
}
