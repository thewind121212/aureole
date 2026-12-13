import { ExternalLink, Star } from "lucide-react";
import { useLanguage } from "@/app/Language";
import { Badge } from "@/components/ui/Badge";
import styles from "./TitleMetadata.module.scss";

export function ImdbLink({ id, name }: { id?: string | null; name: string }) {
  const { language } = useLanguage();
  const direct = id && /^tt\d{7,}$/.test(id);
  const href = direct
    ? `https://www.imdb.com/title/${id}/`
    : `https://www.imdb.com/find/?q=${encodeURIComponent(name)}&s=tt`;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={styles.imdbLink}>
      {direct ? "IMDb" : language === "vi" ? "Tìm trên IMDb" : "Search IMDb"}
      <ExternalLink aria-hidden />
    </a>
  );
}

export function Rating({
  score,
  votes,
  overlay = false,
}: {
  score?: number | null;
  votes?: number;
  overlay?: boolean;
}) {
  const { language } = useLanguage();
  const rated = score != null && score > 0 && score <= 10;
  const value = rated ? score.toFixed(1) : language === "vi" ? "Chưa có điểm" : "Not rated";
  return (
    <Badge surface={overlay ? "overlay" : "plain"} tone={rated ? "warning" : "neutral"} icon={Star}>
      <span title={value}>
        {overlay && !rated ? (
          <>
            <span aria-hidden>—</span>
            <span className="visually-hidden">{value}</span>
          </>
        ) : (
          value
        )}
      </span>
      {rated && votes != null && votes > 0 ? ` (${votes.toLocaleString(language)})` : ""}
    </Badge>
  );
}
