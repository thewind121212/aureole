import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CHAT_ECHO_TIMEOUT_MS,
  FULLSCREEN_HINT_KEY,
  PendingChat,
  PONG_TIMEOUT_MS,
  PongWatchdog,
  tapInRoom,
  isAutoplayBlocked,
  isOwnEcho,
  isNearBottom,
  isSystemPause,
  markFullscreenHintShown,
  notificationItems,
  friendError,
  roomError,
  shouldShowFullscreenHint,
} from "./roomHelpers.ts";

describe("isOwnEcho (#7)", () => {
  it("tells this tab from another tab of the same account", () => {
    assert.equal(isOwnEcho(4, 4, 1, 1), true);
    assert.equal(isOwnEcho(5, 4, 1, 1), false, "the host's other device is followed, not ignored");
    assert.equal(isOwnEcho(undefined, 4, 1, 1), true, "an older server: fall back to the account");
    assert.equal(isOwnEcho(null, null, 2, 1), false);
  });
});

describe("PongWatchdog (#9)", () => {
  it("calls an open socket dead when a ping gets no pong in time", () => {
    const dog = new PongWatchdog();
    assert.equal(dog.isDead(0), false);
    dog.notePing(1_000);
    dog.notePing(5_000); // a second ping does not restart the wait
    assert.equal(dog.isDead(1_000 + PONG_TIMEOUT_MS - 1), false);
    assert.equal(dog.isDead(1_000 + PONG_TIMEOUT_MS), true);
    dog.notePong();
    assert.equal(dog.isDead(60_000), false);
  });
});

describe("PendingChat (#9)", () => {
  it("gives back lines the server never echoed, and forgets echoed ones", () => {
    const chat = new PendingChat();
    chat.sent("hello", 0);
    chat.sent("anyone?", 100);
    chat.confirmed("hello");
    assert.deepEqual(chat.takeExpired(CHAT_ECHO_TIMEOUT_MS - 1), []);
    assert.deepEqual(chat.takeExpired(CHAT_ECHO_TIMEOUT_MS + 100), ["anyone?"]);
    assert.deepEqual(chat.takeExpired(99_999), []);
    chat.sent("one", 0);
    chat.sent("two", 0);
    assert.deepEqual(chat.takeAll(), ["one", "two"]);
    assert.deepEqual(chat.takeAll(), []);
  });
});

describe("isSystemPause (#3)", () => {
  it("treats pauses while hidden, or just after coming back, as the browser's", () => {
    assert.equal(isSystemPause(true, 99_999), true);
    assert.equal(isSystemPause(false, 300), true);
    assert.equal(isSystemPause(false, 5_000), false);
  });
});

describe("tapInRoom (#5)", () => {
  it("starts a stuck video locally when the room plays; everything else is a room command", () => {
    assert.equal(tapInRoom(true, true), "play_locally");
    assert.equal(tapInRoom(true, false), "command");
    assert.equal(tapInRoom(false, true), "command");
    assert.equal(tapInRoom(false, false), "command");
    // A finished video: play means watch again, which is the room's call.
    assert.equal(tapInRoom(true, true, true), "command");
  });
});

describe("isAutoplayBlocked (#5)", () => {
  it("mutes only for a blocked autoplay, never for an interrupted play()", () => {
    assert.equal(isAutoplayBlocked({ name: "NotAllowedError" }), true);
    assert.equal(isAutoplayBlocked({ name: "AbortError" }), false);
    assert.equal(isAutoplayBlocked(new Error("boom")), false);
    assert.equal(isAutoplayBlocked(null), false);
  });
});

describe("fullscreen hint (#13)", () => {
  it("shows once, and only to members without playback control", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    assert.equal(shouldShowFullscreenHint(storage, true), false);
    assert.equal(shouldShowFullscreenHint(storage, false), true);
    markFullscreenHintShown(storage);
    assert.equal(store.get(FULLSCREEN_HINT_KEY), "1");
    assert.equal(shouldShowFullscreenHint(storage, false), false);
  });
});

describe("isNearBottom (#6)", () => {
  it("auto-scrolls only a reader who is already at the latest messages", () => {
    assert.equal(isNearBottom({ scrollTop: 920, clientHeight: 300, scrollHeight: 1_240 }), true);
    assert.equal(isNearBottom({ scrollTop: 400, clientHeight: 300, scrollHeight: 1_240 }), false);
  });
});

describe("notifications (#14)", () => {
  const sample = {
    room_invites: [{ room_id: "r1", room_name: "Movie Night", host_name: "linh", invited_at: 1 }],
    friend_requests: [{ user_id: 7, username: "mai", direction: "incoming" as const, created_at: 2 }],
    knocks: [{ room_id: "r2", room_name: "Anime", user_id: 8, username: "khoa", requested_at: 3 }],
  };

  it("translates room activity while preserving room and user names", () => {
    assert.deepEqual(notificationItems(sample, true).map(item => item.text), [
      "linh mời bạn vào phòng Movie Night",
      "mai đã gửi lời mời kết bạn",
      "khoa xin vào phòng Anime",
    ]);
  });

  it("turns each pending thing into a line with a stable key", () => {
    const items = notificationItems(sample);
    assert.deepEqual(
      items.map((i) => i.text),
      [
        "linh invited you to Movie Night",
        "mai sent you a friend request",
        "khoa is knocking on Anime",
      ],
    );
    assert.equal(new Set(items.map((i) => i.key)).size, 3);
    assert.equal(items[0]!.roomId, "r1");
    assert.deepEqual(items[1]!.friendRequest, sample.friend_requests[0]);
    assert.equal(items[2]!.friendRequest, undefined);
  });

  it("treats a later request from the same person as new in the bell", () => {
    const again = { ...sample, friend_requests: [{ ...sample.friend_requests[0]!, created_at: 42 }] };
    assert.notEqual(notificationItems(again)[1]!.key, notificationItems(sample)[1]!.key);
  });
});

describe("friend code feedback", () => {
  it("explains code errors in the selected language", () => {
    const invalid = new Error("a friend code is 8 letters and digits, like K7XQ-29FD");
    assert.match(friendError(invalid, true), /Mã bạn bè.*K7XQ-29FD/);
    assert.match(friendError(invalid, false), /^A friend code/);
    assert.match(friendError(new Error("that is your own friend code"), true), /của bạn/);
    assert.match(friendError(new Error("no one has the friend code K7XQ-29FD"), true), /Không tìm thấy.*K7XQ-29FD/);
    assert.equal(friendError(new Error("connection lost"), true), "Connection lost");
  });
});

describe("room errors", () => {
  it("uses the same translation for a server response and a live room event", () => {
    const event = { code: "forbidden", message: "Host only" };
    const response = Object.assign(new Error(event.message), { code: event.code });
    assert.match(roomError(event, true), /không có quyền/);
    assert.equal(roomError(response, true), roomError(event, true));
    assert.equal(roomError(response, false), "Host only");
  });
});
