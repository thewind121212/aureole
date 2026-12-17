import { useState } from "react";
import { X } from "lucide-react";
import { api, type FriendRequestView } from "@/api";
import { useLanguage } from "@/app/Language";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { friendError } from "./roomHelpers";
import { useAnnounceFriendsChanged } from "./useFriends";

export function FriendRequestActions({ request }: { request: FriendRequestView }) {
  const vi = useLanguage().language === "vi";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const announceFriendsChanged = useAnnounceFriendsChanged();
  const { user_id, username } = request;

  async function answer(accept: boolean) {
    setBusy(true);
    setError(null);
    try {
      if (accept) await api.acceptFriendRequest(user_id);
      else await api.deleteFriend(user_id);
      announceFriendsChanged();
    } catch (cause) {
      setError(friendError(cause, vi));
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        size="sm"
        disabled={busy}
        aria-label={vi ? `Chấp nhận lời mời của ${username}` : `Accept friend request from ${username}`}
        onClick={() => void answer(true)}
      >
        {vi ? "Chấp nhận" : "Accept"}
      </Button>
      <IconButton
        variant="ghost"
        icon={X}
        disabled={busy}
        label={vi ? `Từ chối lời mời của ${username}` : `Decline friend request from ${username}`}
        onClick={() => void answer(false)}
      />
      {error && <p role="alert">{error}</p>}
    </>
  );
}
