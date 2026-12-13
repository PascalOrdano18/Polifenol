import * as Schema from "effect/Schema";

import { ScheduledTaskId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const AgentName = TrimmedNonEmptyString.check(
  Schema.isMaxLength(60),
  Schema.isPattern(/^[a-z0-9][a-z0-9-]*$/),
).annotate({ description: "Lowercase letters, digits and hyphens." });
export type AgentName = typeof AgentName.Type;

/** Every repository, channel or team the connection reaches, where a list takes a wildcard. */
export const AGENT_ACCESS_ALL = "*";

/**
 * Which GitHub app the agent acts as, and on which repositories. GitHub itself enforces both: the
 * agent's token is minted for that app and narrowed to these repositories.
 */
export const AgentGitHubAccess = Schema.Struct({
  /** The writer pushes and opens pull requests; the reviewer approves them; `none` has no token. */
  role: Schema.Literals(["writer", "reviewer", "none"]),
  /** `owner/name` each, or `*` for every repository the app is installed on. */
  repositories: Schema.Array(Schema.String.check(Schema.isMaxLength(200))).check(
    Schema.isMaxLength(200),
  ),
  /**
   * Whether it may read CI results (checks, workflow runs and their logs) on those repositories.
   * Absent in definitions saved before this existed, which reads as allowed.
   */
  ci: Schema.optionalKey(Schema.Boolean),
});
export type AgentGitHubAccess = typeof AgentGitHubAccess.Type;

export const AgentSlackChannel = Schema.Struct({
  /** A channel name without `#`. */
  channel: Schema.String.check(Schema.isMaxLength(80)),
  /** Reading is what listing the channel grants; posting is granted separately. */
  post: Schema.Boolean,
  /** A mention of the bot in this channel starts this agent. */
  mentions: Schema.Boolean,
});
export type AgentSlackChannel = typeof AgentSlackChannel.Type;

export const AgentIssueAction = Schema.Literals(["read", "create", "comment", "status"]);
export type AgentIssueAction = typeof AgentIssueAction.Type;

export const AgentLinearTeam = Schema.Struct({
  /** A team key such as `POL`, or `*` for every team. */
  team: Schema.String.check(Schema.isMaxLength(40)),
  actions: Schema.Array(AgentIssueAction),
});
export type AgentLinearTeam = typeof AgentLinearTeam.Type;

export const AgentVercelAction = Schema.Literals(["read", "promote", "rollback"]);
export type AgentVercelAction = typeof AgentVercelAction.Type;

export const AgentVercelProject = Schema.Struct({
  /** A project name, or `*` for every project the token reaches. */
  project: Schema.String.check(Schema.isMaxLength(120)),
  /** `read` covers deployments and build logs; going to production is granted separately. */
  actions: Schema.Array(AgentVercelAction),
});
export type AgentVercelProject = typeof AgentVercelProject.Type;

/**
 * The agent's own mailbox on the connected domain: the address it sends from and receives at,
 * and who it may write to. It only ever reads mail sent to its own address.
 */
export const AgentEmailAccess = Schema.Struct({
  /** The part before `@`, such as `fixer`. */
  address: Schema.String.check(Schema.isMaxLength(64), Schema.isPattern(/^[a-z0-9][a-z0-9._-]*$/)),
  /** Who it may send to: an address, `*@domain` for a whole domain, or `*` for anyone. */
  recipients: Schema.Array(Schema.String.check(Schema.isMaxLength(200))).check(
    Schema.isMaxLength(100),
  ),
  read: Schema.Boolean,
});
export type AgentEmailAccess = typeof AgentEmailAccess.Type;

/** Posting updates and asking people for decisions are granted separately. */
export const AgentFeedAccess = Schema.Struct({ post: Schema.Boolean, ask: Schema.Boolean });
export type AgentFeedAccess = typeof AgentFeedAccess.Type;

/**
 * One agent: the tasks that start it, and what it may do in each connected service. A thread
 * started by one of its tasks runs with exactly this access; any other thread is nobody's agent.
 */
export const AgentDefinition = Schema.Struct({
  name: AgentName,
  description: Schema.String.check(Schema.isMaxLength(500)),
  /** The scheduled, webhook or Slack-mention tasks that wake this agent. */
  tasks: Schema.Array(ScheduledTaskId).check(Schema.isMaxLength(50)),
  github: AgentGitHubAccess,
  /** The Slack channels it may use, out of the workspace's allowed ones. */
  slack: Schema.Array(AgentSlackChannel).check(Schema.isMaxLength(100)),
  /** What it may do with issues, team by team. */
  linear: Schema.Array(AgentLinearTeam).check(Schema.isMaxLength(100)),
  /**
   * How a Slack mention starts it: which webhook task runs, and whether each Slack thread keeps
   * one agent thread of its own (`slack-thread`) or the task's own setting decides (`task`).
   * Null while mentions start nothing.
   */
  slackMention: Schema.NullOr(
    Schema.Struct({
      taskId: ScheduledTaskId,
      conversation: Schema.Literals(["slack-thread", "task"]),
    }),
  ),
  /** What it may do on Vercel, project by project. Absent reads as nothing. */
  vercel: Schema.optionalKey(Schema.Array(AgentVercelProject).check(Schema.isMaxLength(100))),
  /** Its mailbox. Absent or null reads as no email. */
  email: Schema.optionalKey(Schema.NullOr(AgentEmailAccess)),
  /** What it may put in the team's feed. Absent reads as nothing. */
  feed: Schema.optionalKey(AgentFeedAccess),
});
export type AgentDefinition = typeof AgentDefinition.Type;

export const AgentDefinitionList = Schema.Struct({ agents: Schema.Array(AgentDefinition) });
export type AgentDefinitionList = typeof AgentDefinitionList.Type;

export const AgentDefinitionRemoveInput = Schema.Struct({ name: AgentName });
export type AgentDefinitionRemoveInput = typeof AgentDefinitionRemoveInput.Type;
