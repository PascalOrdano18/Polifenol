import { expect, it } from "@effect/vitest";

import {
  agentAllowsIssue,
  agentAllowsRecipient,
  agentAllowsVercel,
  pickMentionedAgent,
} from "./agentAccess.ts";

const agent = {
  github: { role: "reviewer" as const, repositories: ["acme/app"] },
  linear: [
    { team: "POL", actions: ["read" as const, "comment" as const] },
    { team: "*", actions: ["read" as const] },
  ],
};

it("holds an agent to the actions granted on a Linear team", () => {
  expect(agentAllowsIssue(agent, "linear", "pol", "comment")).toBe(true);
  expect(agentAllowsIssue(agent, "linear", "POL", "create")).toBe(false);
  // The wildcard grants only what it lists, not what a named team adds.
  expect(agentAllowsIssue(agent, "linear", "ENG", "read")).toBe(true);
  expect(agentAllowsIssue(agent, "linear", "ENG", "comment")).toBe(false);
});

it("lets a reviewer read GitHub issues only in its repositories, and never write them", () => {
  expect(agentAllowsIssue(agent, "github", "acme/app", "read")).toBe(true);
  expect(agentAllowsIssue(agent, "github", "acme/app", "comment")).toBe(false);
  expect(agentAllowsIssue(agent, "github", "acme/other", "read")).toBe(false);
  expect(
    agentAllowsIssue(
      { ...agent, github: { role: "none", repositories: ["*"] } },
      "github",
      "acme/app",
      "read",
    ),
  ).toBe(false);
});

it("allows nothing on a tracker the definition does not cover", () => {
  expect(agentAllowsIssue(agent, "jira", "POL", "read")).toBe(false);
});

const listener = (name: string, channel: string, mentions = true) => ({
  name: name as never,
  slack: [{ channel, post: true, mentions }],
  slackMention: { taskId: "task-1" as never, conversation: "slack-thread" as const },
});

it("gives a channel's only listening agent every mention there", () => {
  const picked = pickMentionedAgent(
    [listener("fixer", "dev"), listener("writer", "docs"), listener("quiet", "dev", false)],
    "dev",
    "the login page is broken",
  );
  expect(picked).toMatchObject({ agent: { name: "fixer" } });
});

it("tells several agents in one channel apart by the name in the message", () => {
  const agents = [listener("fixer", "dev"), listener("pr-reviewer", "dev")];
  expect(pickMentionedAgent(agents, "dev", "<@U1> PR reviewer: look at #12")).toMatchObject({
    agent: { name: "pr-reviewer" },
  });
  // Naming no one starts no one: the caller asks which agent was meant.
  expect(pickMentionedAgent(agents, "dev", "<@U1> help")).toMatchObject({
    ambiguous: [{ name: "fixer" }, { name: "pr-reviewer" }],
  });
  expect(pickMentionedAgent(agents, "random", "fixer please")).toBeUndefined();
});

it("lets an agent read a Vercel project without letting it change production", () => {
  const projects = [
    { project: "web", actions: ["read" as const] },
    { project: "*", actions: ["read" as const, "rollback" as const] },
  ];
  expect(agentAllowsVercel(projects, "web", "read")).toBe(true);
  expect(agentAllowsVercel(projects, "web", "promote")).toBe(false);
  expect(agentAllowsVercel(projects, "api", "rollback")).toBe(true);
  // A definition saved before Vercel existed grants nothing.
  expect(agentAllowsVercel(undefined, "web", "read")).toBe(false);
});

it("holds an agent's email to the recipients it was given", () => {
  const patterns = ["ana@acme.com", "*@partner.io"];
  expect(agentAllowsRecipient(patterns, "Ana@Acme.com")).toBe(true);
  expect(agentAllowsRecipient(patterns, "bob@partner.io")).toBe(true);
  expect(agentAllowsRecipient(patterns, "bob@acme.com")).toBe(false);
  // A subdomain is another domain: `*@partner.io` does not cover it.
  expect(agentAllowsRecipient(patterns, "eve@evil.partner.io.attacker.com")).toBe(false);
  expect(agentAllowsRecipient(["*"], "anyone@anywhere.org")).toBe(true);
});
