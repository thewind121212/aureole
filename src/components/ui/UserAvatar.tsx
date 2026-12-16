import { useState } from "react";
import { api, type UserId } from "@/api";
import styles from "./UserAvatar.module.scss";

export function UserAvatar({ userId, name }: { userId: UserId; name: string }) {
  const [loaded, setLoaded] = useState<UserId | null>(null);
  return (
    <span className={styles.root} aria-hidden>
      {Array.from(name)[0]?.toUpperCase()}
      {userId > 0 && (
        <img
          key={userId}
          src={api.avatarUrl(userId)}
          alt=""
          hidden={loaded !== userId}
          onLoad={() => setLoaded(userId)}
          onError={() => setLoaded(null)}
        />
      )}
    </span>
  );
}
