import { useRef, useState, type FormEvent } from "react";
import { ArrowLeft, LogIn, ShieldCheck } from "lucide-react";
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
  // An account with two-step sign-in asks for its authenticator's code next.
  const [step, setStep] = useState<"password" | "code">("password");
  const [code, setCode] = useState("");
  const codeRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (status === "signed_in" && user && !user.must_change_password) return <Navigate to={next} replace />;

  const signIn = async (withCode?: string) => {
    setBusy(true);
    setError(null);
    try {
      const { user: signedIn } = await api.signIn(name.trim(), password, withCode);
      setUser(signedIn);
      if (signedIn.must_change_password) {
        // The typed password fills "current password" on the next screen.
        navigate(paths.choosePassword, { replace: true, state: { next, currentPassword: password } });
      } else {
        navigate(next, { replace: true });
      }
    } catch (cause) {
      setBusy(false);
      if (cause instanceof ApiError && cause.code === "two_factor_required") {
        setStep("code");
        return;
      }
      setError(signInError(cause));
      if (step === "code") {
        setCode("");
        codeRef.current?.focus();
      }
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void signIn(step === "code" ? code : undefined);
  };

  const typeCode = (value: string) => {
    const digits = value.replace(/\D/g, "").slice(0, 6);
    setCode(digits);
    // A full code signs in at once, as authenticator codes run out quickly.
    if (digits.length === 6 && !busy) void signIn(digits);
  };

  const backToPassword = () => {
    setStep("password");
    setCode("");
    setPassword("");
    setError(null);
  };

  if (step === "code") {
    return (
      <AuthLayout
        title="Two-step sign-in"
        subtitle={`Enter the 6-digit code your authenticator app shows for ${name.trim()}.`}
        footer="Lost the app? The server's owner can set it up again on the server."
      >
        {/* Its own key, so the code field is a new input that takes focus. */}
        <form key="code" className={styles.form} onSubmit={submit}>
          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}
          <TextField
            ref={codeRef}
            label="Code"
            name="one-time-code"
            autoComplete="one-time-code"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            autoFocus
            required
            className={styles.code}
            value={code}
            onChange={(event) => typeCode(event.target.value)}
          />
          <Button type="submit" size="lg" block icon={ShieldCheck} disabled={busy || code.length !== 6}>
            {busy ? "Checking…" : "Verify and sign in"}
          </Button>
          <button type="button" className={styles.linkButton} onClick={backToPassword}>
            <ArrowLeft aria-hidden size={14} /> Use another account
          </button>
        </form>
      </AuthLayout>
    );
  }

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
    if (cause.code === "invalid_code") return "That code is wrong or already used. Enter the newest one.";
    // locked and account_disabled explain themselves, with when to try again.
    return cause.message;
  }
  return "The server could not be reached. Check your connection and try again.";
}
