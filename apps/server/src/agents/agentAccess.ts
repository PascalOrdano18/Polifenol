import {
  AGENT_ACCESS_ALL,
  type AgentDefinition,
  type AgentIssueAction,
  type AgentVercelAction,
} from "@t3tools/contracts";

const same = (left: string, right: string) => left.toLowerCase() === right.toLowerCase();

/**
 * Whether an agent may do `action` on issues of one tracker scope: a Linear team key, or a GitHub
 * `owner/name`. A tracker the definition has no entry for is not allowed at all.
 */
export function agentAllowsIssue(
  agent: Pick<AgentDefinition, "github" | "linear">,
  tracker: string,
  scope: string,
  action: AgentIssueAction,
): boolean {
  if (tracker === "linear")
    return agent.linear.some(
      (entry) =>
        (entry.team === AGENT_ACCESS_ALL || same(entry.team, scope)) &&
        entry.actions.includes(action),
    );
  if (tracker === "github") {
    const { role, repositories } = agent.github;
    if (role === "none") return false;
    if (!repositories.some((name) => name === AGENT_ACCESS_ALL || same(name, scope))) return false;
    // The reviewer app has no permission on issues beyond reading them.
    return action === "read" || role === "writer";
  }
  return false;
}

/**
 * Which agent a mention of the shared Slack bot is for. Agents listen per channel, so one
 * listener gets every mention there; several are told apart by the name written in the message.
 */
export function pickMentionedAgent<
  A extends Pick<AgentDefinition, "name" | "slack" | "slackMention">,
>(
  agents: ReadonlyArray<A>,
  channel: string,
  text: string,
): { readonly agent: A } | { readonly ambiguous: ReadonlyArray<A> } | undefined {
  const listening = agents.filter(
    (agent) =>
      agent.slackMention !== null &&
      agent.slack.some((entry) => entry.mentions && same(entry.channel.replace(/^#/, ""), channel)),
  );
  if (listening.length === 0) return undefined;
  if (listening.length === 1) return { agent: listening[0]! };
  // "pr-reviewer" is also matched when written "pr reviewer"; the earliest name in the text wins.
  const words = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  const named = listening
    .map((agent) => ({ agent, at: words.indexOf(` ${agent.name.replace(/-/g, " ")} `) }))
    .filter((match) => match.at >= 0)
    .toSorted((left, right) => left.at - right.at);
  return named.length > 0 ? { agent: named[0]!.agent } : { ambiguous: listening };
}

/** Whether an agent may do `action` on one Vercel project. No entry for it means no access. */
export function agentAllowsVercel(
  projects: AgentDefinition["vercel"],
  project: string,
  action: AgentVercelAction,
): boolean {
  return (projects ?? []).some(
    (entry) =>
      (entry.project === AGENT_ACCESS_ALL || same(entry.project, project)) &&
      entry.actions.includes(action),
  );
}

/**
 * Whether an address is one an agent may write to. A pattern is an exact address, `*@domain` for
 * everyone at a domain, or `*` for anyone.
 */
export function agentAllowsRecipient(patterns: ReadonlyArray<string>, address: string): boolean {
  const to = address.trim().toLowerCase();
  const domain = to.slice(to.lastIndexOf("@") + 1);
  return patterns.some((pattern) => {
    const allowed = pattern.trim().toLowerCase();
    return (
      allowed === AGENT_ACCESS_ALL ||
      allowed === to ||
      (allowed.startsWith("*@") && allowed.slice(2) === domain)
    );
  });
}
