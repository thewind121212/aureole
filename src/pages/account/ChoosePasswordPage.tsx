import { PasswordForm } from "./PasswordForm";
import { Navigate, useLocation, useNavigate } from "react-router";
import { api } from "@/api";
import { useCurrentUser } from "@/app/CurrentUser";
import { paths } from "@/app/paths";
import { AuthLayout } from "./AuthLayout";
import { safeNext } from "./next";
import styles from "./authForm.module.scss";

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
  if (status === "signed_out") return <Navigate to={paths.signIn()} replace />;
  if (status === "signed_in" && user && !user.must_change_password) return <Navigate to={next} replace />;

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
      <PasswordForm temporary initialPassword={state.currentPassword} onSaved={() => navigate(next, { replace: true })} />
    </AuthLayout>
  );
}
