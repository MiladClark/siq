// node --experimental-strip-types --test tests/role-permissions.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { createRoleSchema, updateRoleSchema } from "../apps/web/src/lib/validators.ts";
import {
  ALL_PERMISSIONS_TRUE,
  PERMISSION_DEFINITIONS,
  computeEffectivePermissions,
} from "../packages/shared/src/lib/permissions.ts";

function effective(permissions) {
  return computeEffectivePermissions({
    userId: "member",
    ownerId: "owner",
    serverRoles: [{ id: "role", isDefault: false, permissions }],
    assignedRoleIds: ["role"],
  });
}

test("the role editor covers every effective permission once", () => {
  assert.deepEqual(
    PERMISSION_DEFINITIONS.map(({ key }) => key).sort(),
    Object.keys(ALL_PERMISSIONS_TRUE).sort(),
  );
});

for (const { key } of PERMISSION_DEFINITIONS) {
  test(`${key} survives role creation and explicit on/off updates`, () => {
    const role = createRoleSchema.parse({ name: "Test", permissions: { [key]: true } });
    assert.deepEqual(role.permissions, { [key]: true });
    for (const value of [false, true]) {
      const patch = updateRoleSchema.parse({ permissions: { [key]: value } });
      assert.deepEqual(patch.permissions, { [key]: value });
      Object.assign(role.permissions, patch.permissions);
      assert.equal(effective(role.permissions)[key], value);
    }
    assert.equal(updateRoleSchema.safeParse({ permissions: { [key]: "false" } }).success, false);
  });
}

test("Move Members does not grant other moderation permissions", () => {
  const permissions = effective({ moveMembers: true });
  assert.deepEqual(Object.keys(permissions).filter((key) => permissions[key]), ["moveMembers"]);
  assert.equal(effective({}).moveMembers, false);
});
