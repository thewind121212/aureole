import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { installStorage, MemoryStorage } from "../test/fakeDom.ts";
import { createStorageMirror } from "./storageMirror.ts";

function storageEvent(key: string | null): Event {
  return Object.assign(new Event("storage"), { key });
}

describe("createStorageMirror", () => {
  it("holds what read returned, and reads again only on reload", () => {
    const storage = installStorage(new MemoryStorage({ a: "1" }));
    const mirror = createStorageMirror(() => ({ a: storage.getItem("a") }), ["a"], new EventTarget());
    storage.setItem("a", "2");
    assert.equal(mirror.getState().a, "1");
    mirror.reload();
    assert.equal(mirror.getState().a, "2");
  });

  it("reloads when another tab changes a mirrored key or clears storage, and not for other keys", () => {
    const storage = installStorage(new MemoryStorage({ a: "1", b: "x" }));
    const tabs = new EventTarget();
    let reads = 0;
    const mirror = createStorageMirror(() => {
      reads += 1;
      return { a: storage.getItem("a") };
    }, ["a"], tabs);
    let heard = 0;
    mirror.subscribe(() => {
      heard += 1;
    });

    storage.setItem("b", "y");
    tabs.dispatchEvent(storageEvent("b"));
    assert.equal(reads, 1);

    storage.setItem("a", "2");
    tabs.dispatchEvent(storageEvent("a"));
    assert.equal(mirror.getState().a, "2");

    storage.clear();
    tabs.dispatchEvent(storageEvent(null));
    assert.equal(mirror.getState().a, null);
    assert.equal(reads, 3);
    assert.equal(heard, 2);
  });

  it("works without a window, as in node", () => {
    installStorage(new MemoryStorage());
    const mirror = createStorageMirror(() => ({ n: 1 }), ["n"], undefined);
    assert.deepEqual(mirror.getState(), { n: 1 });
  });
});
