import type { AgentDefinition } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { applyGrant, grantsOf } from "./polifenolGrants";

const agent = {
  name: "fixer",
  description: "",
  tasks: [],
  github: { role: "writer", repositories: ["*"] },
  slack: [{ channel: "dev", post: true, mentions: false }],
  linear: [{ team: "POL", actions: ["read", "comment"] }],
} as unknown as AgentDefinition;

it("narrows an agent to one repository when a single one is granted", () => {
  expect(applyGrant(agent, "github:writer:acme/app", true).github).toEqual({
    role: "writer",
    repositories: ["acme/app"],
    ci: true,
  });
});

it("moves an agent to the other app without keeping the first app's repositories", () => {
  expect(applyGrant(agent, "github:reviewer:acme/app", true).github).toEqual({
    role: "reviewer",
    repositories: ["acme/app"],
    ci: true,
  });
});

it("leaves an agent with no GitHub access once its last repository is removed", () => {
  expect(applyGrant(agent, "github:writer:*", false).github.role).toBe("none");
});

it("removes posting along with reading, and keeps reading when only posting is removed", () => {
  expect(applyGrant(agent, "slack:read:dev", false).slack).toEqual([]);
  expect(applyGrant(agent, "slack:post:dev", false).slack).toEqual([
    { channel: "dev", post: false, mentions: false },
  ]);
  // Answering mentions in a new channel includes reading it, and nothing else.
  expect(applyGrant(agent, "slack:mention:support", true).slack).toContainEqual({
    channel: "support",
    post: false,
    mentions: true,
  });
});

it("grants a Linear action on one team without widening any other", () => {
  const next = applyGrant(agent, "linear:create:ENG", true);
  expect(
    grantsOf(next)
      .filter((id) => id.startsWith("linear:"))
      .toSorted(),
  ).toEqual(["linear:comment:POL", "linear:create:ENG", "linear:read:POL"]);
});

it("takes CI away without touching the agent's repositories", () => {
  const next = applyGrant(agent, "github:ci:*", false);
  expect(next.github).toEqual({ role: "writer", repositories: ["*"], ci: false });
  expect(grantsOf(next)).not.toContain("github:ci:*");
});

it("grants one Vercel action on one project, and reading does not include releasing", () => {
  const next = applyGrant(agent, "vercel:read:web", true);
  expect(next.vercel).toEqual([{ project: "web", actions: ["read"] }]);
  expect(grantsOf(next)).not.toContain("vercel:promote:web");
});

it("gives an agent a mailbox on its first email grant and removes it with its last", () => {
  const granted = applyGrant(agent, "email:send:*@acme.com", true);
  expect(granted.email).toEqual({ address: "fixer", recipients: ["*@acme.com"], read: false });
  expect(applyGrant(granted, "email:send:*@acme.com", false).email).toBeNull();
});

it("grants asking in the feed without granting plain posts", () => {
  const asking = applyGrant(agent, "feed:ask:*", true);
  expect(asking.feed).toEqual({ post: false, ask: true });
  expect(grantsOf(asking)).toContain("feed:ask:*");
  expect(grantsOf(asking)).not.toContain("feed:post:*");
});
