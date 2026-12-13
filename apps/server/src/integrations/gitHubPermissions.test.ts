import { expect, it } from "@effect/vitest";

import { grantsCi, tokenPermissions } from "./gitHubPermissions.ts";

const withCi = {
  contents: "write",
  pull_requests: "write",
  issues: "write",
  metadata: "read",
  checks: "read",
  actions: "read",
  statuses: "read",
};
const beforeCi = { contents: "write", pull_requests: "write", issues: "write", metadata: "read" };

it("leaves CI out of the token of an agent that may not read it", () => {
  expect(tokenPermissions("writer", false, withCi)).toEqual(beforeCi);
  expect(tokenPermissions("writer", true, withCi)).toEqual(withCi);
});

it("never asks for a permission the installation was not granted", () => {
  // Asking for one fails the token, which would cut an older app's agents off from GitHub.
  expect(tokenPermissions("writer", true, beforeCi)).toEqual(beforeCi);
  expect(grantsCi(beforeCi)).toBe(false);
  expect(grantsCi(withCi)).toBe(true);
});

it("keeps the reviewer read-only on code whatever the installation allows", () => {
  expect(tokenPermissions("reviewer", false, withCi)).toEqual({
    contents: "read",
    pull_requests: "write",
    metadata: "read",
  });
});
