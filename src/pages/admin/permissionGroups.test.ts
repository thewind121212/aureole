import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PERMISSIONS } from "../../app/permissions.ts";
import { PERMISSION_GROUPS } from "./permissionGroups.ts";

describe("the admin page's permission groups", () => {
  it("list every permission once, and the picture limit", () => {
    const keys = PERMISSION_GROUPS.flatMap((group) => group.rows.map((row) => row.key));
    assert.deepEqual(keys.filter((key) => key !== "max_quality").sort(), [...PERMISSIONS].sort());
    assert.equal(new Set(keys).size, keys.length);
    assert.equal(keys.filter((key) => key === "max_quality").length, 1);
  });

  it("list permissions in the order the server keeps them", () => {
    const keys = PERMISSION_GROUPS.flatMap((group) => group.rows.map((row) => row.key)).filter(
      (key) => key !== "max_quality",
    );
    assert.deepEqual(keys, [...PERMISSIONS]);
  });
});
