import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Mail, ShieldCheck } from "lucide-react";
import { Navigate, useSearchParams } from "react-router";
import { api, ApiError } from "@/api";
import { useCurrentUser } from "@/app/CurrentUser";
import { LanguageProvider, useLanguage } from "@/app/Language";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { AuthLayout } from "./AuthLayout";
import { safeNext } from "./next";
import styles from "./authForm.module.scss";

export function SignInPage() {
  return (
    <LanguageProvider account={0}>
      <SignIn />
    </LanguageProvider>
  );
}

function SignIn() {
  const { status, setUser } = useCurrentUser();
  const [params] = useSearchParams();
  const { language, change } = useLanguage();
  const vi = language === "vi";
  const [login, setLogin] = useState("");
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const codeRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    if (!remaining) return;
    const timer = window.setTimeout(() => setRemaining(remaining - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [remaining]);

  if (status === "signed_in") return <Navigate to={safeNext(params.get("next"))} replace />;

  const submit = async (digits?: string) => {
    if (busy || !login.trim() || (digits === undefined ? remaining > 0 : digits.length !== 6)) return;
    setBusy(true);
    setError(undefined);
    try {
      if (digits !== undefined) {
        const result = await api.signIn(login.trim(), digits);
        setUser(result.user);
      } else {
        const result = await api.requestCode(login.trim());
        setRemaining(result.resend_after_secs);
        setSent(true);
        setCode("");
        codeRef.current?.focus();
      }
    } catch (cause) {
      setError(cause instanceof ApiError ? (cause.code ?? "failed") : "failed");
      if (digits !== undefined) {
        setCode("");
        codeRef.current?.focus();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title={sent ? (vi ? "Kiểm tra email" : "Check your email") : vi ? "Đăng nhập" : "Sign in"}
      subtitle={
        sent
          ? vi
            ? "Nếu tài khoản có email, bạn sẽ nhận được mã gồm 6 chữ số. Hãy nhập mã mới nhất."
            : "If this account has an email address, you’ll receive a 6-digit code. Enter the latest code."
          : vi
            ? "Nhận mã đăng nhập qua email."
            : "Get a sign-in code by email."
      }
      footer={
        <button
          type="button"
          className={styles.linkButton}
          lang={vi ? "en" : "vi"}
          onClick={() => change(vi ? "en" : "vi")}
        >
          {vi ? "English" : "Tiếng Việt"}
        </button>
      }
    >
      <form
        key={sent ? "code" : "login"}
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          void submit(sent ? code : undefined);
        }}
      >
        {error && (
          <p role="alert" className={styles.error}>
            {errorText(error, vi)}
          </p>
        )}
        {sent ? (
          <>
            <TextField
              ref={codeRef}
              label={vi ? "Mã đăng nhập" : "Sign-in code"}
              name="one-time-code"
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              autoFocus
              required
              readOnly={busy}
              className={styles.code}
              value={code}
              onChange={(event) => {
                const digits = event.target.value.replace(/\D/g, "").slice(0, 6);
                setCode(digits);
                if (digits.length === 6) void submit(digits);
              }}
            />
            <Button type="submit" size="lg" block icon={ShieldCheck} disabled={busy || code.length !== 6}>
              {busy && code ? (vi ? "Đang kiểm tra…" : "Checking…") : vi ? "Đăng nhập" : "Sign in"}
            </Button>
            <button
              type="button"
              className={styles.linkButton}
              disabled={busy || remaining > 0}
              onClick={() => void submit()}
            >
              {remaining > 0
                ? vi
                  ? `Gửi lại sau ${remaining} giây`
                  : `Resend in ${remaining}s`
                : vi
                  ? "Gửi lại mã"
                  : "Resend code"}
            </button>
            <button
              type="button"
              className={styles.linkButton}
              disabled={busy}
              onClick={() => {
                setSent(false);
                setCode("");
                setLogin("");
                setError(undefined);
                setRemaining(0);
              }}
            >
              <ArrowLeft aria-hidden size={14} /> {vi ? "Dùng tài khoản khác" : "Use another account"}
            </button>
          </>
        ) : (
          <>
            <TextField
              label={vi ? "Tên đăng nhập hoặc email" : "Username or email"}
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
              required
              readOnly={busy}
              value={login}
              onChange={(event) => setLogin(event.target.value)}
            />
            <Button type="submit" size="lg" block icon={Mail} disabled={busy || !login.trim()}>
              {busy ? (vi ? "Đang gửi…" : "Sending…") : vi ? "Gửi mã" : "Send code"}
            </Button>
          </>
        )}
      </form>
    </AuthLayout>
  );
}

function errorText(error: string, vi: boolean) {
  if (error === "invalid_code")
    return vi ? "Mã sai hoặc đã hết hạn. Hãy nhập mã mới nhất." : "Invalid or expired code. Enter the latest code.";
  if (error === "locked")
    return vi ? "Bạn đã thử quá nhiều lần. Vui lòng thử lại sau." : "Too many attempts. Try again later.";
  return vi ? "Không thể đăng nhập. Vui lòng thử lại." : "Couldn’t sign in. Please try again.";
}
