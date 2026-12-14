import { Heart } from "lucide-react";
import { useState } from "react";
import { useCurrentUser } from "@/app/CurrentUser";
import { useLanguage } from "@/app/Language";
import { IconButton } from "@/components/ui/IconButton";
import type { MediaCardData } from "./cardModels";

interface Saved {
  key: string;
  card: MediaCardData;
}

export function favorites(user?: number): Saved[] {
  if (user == null) return [];
  try {
    const entries = JSON.parse(localStorage.getItem("aureole.favorites." + user) ?? "[]");
    return Array.isArray(entries) ? entries.filter(e => e?.card?.to && e.key) : [];
  } catch { return []; }
}

export function Favorite({ card, tmdb, kind }: { card: MediaCardData; tmdb?: string | null; kind: string }) {
  const id = useCurrentUser().user?.id;
  const vi = useLanguage().language === "vi";
  const key = kind + ":" + (tmdb && tmdb !== "0" ? tmdb : card.to);
  const [saved, setSaved] = useState(() => favorites(id));
  const [error, setError] = useState(false);
  const active = saved.some(e => e.key === key);
  function toggle() {
    const all = favorites(id);
    const next = active ? all.filter(e => e.key !== key) : [{ key, card }, ...all.filter(e => e.key !== key)];
    try {
      localStorage.setItem("aureole.favorites." + id, JSON.stringify(next));
      setSaved(next);
      setError(false);
    } catch { setError(true); }
  }
  return <>
    <IconButton icon={Heart} size="lg" aria-pressed={active} onClick={toggle}
      style={active ? { color: "#ff6386", borderColor: "#ff6386" } : undefined}
      label={active ? (vi ? "Bỏ yêu thích" : "Remove from favorites") : (vi ? "Yêu thích" : "Add to favorites")} />
    {error && <small role="alert">{vi ? "Không lưu được trên trình duyệt này" : "Browser storage unavailable"}</small>}
  </>;
}
