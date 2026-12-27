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

test("server ownership cannot be assigned by granting a role", () => {
  for (const key of ["administrator", "manageRoles"]) {
    assert.equal(createRoleSchema.safeParse({ name: "bad", permissions: { [key]: true } }).success, false);
    assert.equal(updateRoleSchema.safeParse({ permissions: { [key]: true } }).success, false);
    assert.equal(effective({ [key]: true }).kickMembers, false);
  }
  assert.equal(effective({ kickMembers: true }).banMembers, false);
  assert.equal(effective({ banMembers: true }).kickMembers, false);
});

test("only the owner bypasses role checks, legacy seed roles do not grant permissions", () => {
  const params = {
    ownerId: "owner",
    serverRoles: [
      { id: "admin", name: "Admin", position: 10, isDefault: false,
        permissions: { administrator: true, kickMembers: true } },
      { id: "everyone", isDefault: true, permissions: { banMembers: true } },
    ],
    assignedRoleIds: ["admin", "everyone"],
  };
  assert.deepEqual(computeEffectivePermissions({ ...params, userId: "owner" }), ALL_PERMISSIONS_TRUE);
  const regular = computeEffectivePermissions({ ...params, userId: "member" });
  assert.equal(regular.kickMembers, false);
  assert.equal(regular.banMembers, false);
  assert.equal(regular.sendMessages, true);
  assert.equal(regular.connectVoice, true);
});
