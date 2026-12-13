import { useState } from "react";
import { useNavigate } from "react-router";
import { api } from "@/api";
import { useCurrentUser } from "./CurrentUser";
import { paths } from "./paths";

export function useSignOut() {
  const { setUser } = useCurrentUser();
  const navigate = useNavigate();
  const [logout, setLogout] = useState<"idle" | "pending" | "failed">("idle");
  async function signOut() {
    setLogout("pending");
    try {
      await api.signOut();
      setUser(null);
      navigate(paths.signIn(), { replace: true });
    } catch {
      setLogout("failed");
    }
  }
  return { logout, signOut };
}
