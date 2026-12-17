import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Permissions, UserResponse } from "@/api";
import {
  may,
  maxQualityOf,
  offersQuality,
  PERMISSIONS,
  permissionsFromStamp,
  qualityWithin,
  samePermissions,
  withPermission,
} from "./permissions.ts";

function account(role: UserResponse["role"], permissions: Permissions): UserResponse {
  return { id: 7, name: "ngan", role, permissions } as UserResponse;
}

const defaults: Permissions = { granted: ["explore", "live_tv", "create_rooms", "friends"], max_quality: "1080p" };

describe("may", () => {
  it("lets a user use only what was granted", () => {
    const user = account("user", defaults);
    assert.equal(may(user, "explore"), true);
    assert.equal(may(user, "download"), false);
  });

  it("lets the super admin use everything, whatever is stored", () => {
    const owner = account("super_admin", { granted: [], max_quality: "720p" });
    for (const permission of PERMISSIONS) assert.equal(may(owner, permission), true, permission);
    assert.equal(maxQualityOf(owner), "original");
  });

  it("lets no one use anything while signed out", () => {
    assert.equal(may(null, "explore"), false);
    assert.equal(maxQualityOf(null), "1080p");
  });
});

describe("offersQuality", () => {
  it("offers everything to an account allowed the original", () => {
    for (const value of ["auto", "original", "2160p-25m", "1080p-8m", "360p-600k"]) {
      assert.equal(offersQuality(value, "original", 2160), true, value);
    }
  });

  it("hides tiers above the limit and keeps Auto", () => {
    assert.equal(offersQuality("auto", "720p", 2160), true);
    assert.equal(offersQuality("2160p-25m", "1080p", 2160), false);
    assert.equal(offersQuality("1080p-8m", "1080p", 2160), true);
    assert.equal(offersQuality("1080p-8m", "720p", 2160), false);
    assert.equal(offersQuality("720p-4m", "720p", 2160), true);
    assert.equal(offersQuality("480p-1.2m", "720p", 2160), true);
  });

  it("offers the original file only when it fits the limit", () => {
    assert.equal(offersQuality("original", "1080p", 1080), true);
    assert.equal(offersQuality("original", "1080p", 2160), false);
    assert.equal(offersQuality("original", "720p", 1080), false);
    assert.equal(offersQuality("original", "720p", 0), false, "unknown size is not offered");
  });
});

describe("qualityWithin", () => {
  it("turns a saved tier past the limit into Auto and keeps the rest", () => {
    assert.equal(qualityWithin("2160p-25m", "1080p"), "auto");
    assert.equal(qualityWithin("1080p-8m", "720p"), "auto");
    assert.equal(qualityWithin("1080p-8m", "1080p"), "1080p-8m");
    assert.equal(qualityWithin("2160p-25m", "original"), "2160p-25m");
    // The server plays the original file whenever it fits, else Auto.
    assert.equal(qualityWithin("original", "720p"), "original");
    assert.equal(qualityWithin("auto", "720p"), "auto");
  });
});

describe("permissionsFromStamp", () => {
  it("reads the server's x-permissions header", () => {
    assert.deepEqual(permissionsFromStamp("1080p explore live_tv create_rooms friends"), defaults);
    assert.deepEqual(permissionsFromStamp("720p"), { granted: [], max_quality: "720p" });
    assert.equal(permissionsFromStamp(""), null);
    assert.equal(permissionsFromStamp("4k explore"), null);
  });
});

describe("withPermission", () => {
  it("grants and takes away, keeping the admin page's order", () => {
    const more = withPermission(defaults, "ai_search", true);
    assert.deepEqual(more.granted, ["explore", "live_tv", "ai_search", "create_rooms", "friends"]);
    const fewer = withPermission(more, "explore", false);
    assert.deepEqual(fewer.granted, ["live_tv", "ai_search", "create_rooms", "friends"]);
    assert.equal(fewer.max_quality, "1080p");
    assert.deepEqual(defaults.granted, ["explore", "live_tv", "create_rooms", "friends"], "the input is unchanged");
  });

  it("compares sets, not order", () => {
    const reordered: Permissions = { granted: ["friends", "explore", "create_rooms", "live_tv"], max_quality: "1080p" };
    assert.equal(samePermissions(defaults, reordered), true);
    assert.equal(samePermissions(defaults, { ...reordered, max_quality: "720p" }), false);
    assert.equal(samePermissions(defaults, withPermission(defaults, "friends", false)), false);
  });
});
