import type { AgentDefinition } from "@t3tools/contracts";

const all = "*";
type IssueAction = AgentDefinition["linear"][number]["actions"][number];
type VercelAction = NonNullable<AgentDefinition["vercel"]>[number]["actions"][number];

// The graph names each permission `service:kind:resource`: `github:writer:acme/app`,
// `slack:post:dev`, `linear:create:POL`, `vercel:promote:web`, `email:send:*@acme.com`,
// `feed:ask:*`. A
// resource of `*` is every one the service reaches.

/** A definition as the ids of the catalog entries it grants. */
export function grantsOf(definition: AgentDefinition) {
  const { github, slack, linear, vercel, email, feed } = definition;
  return [
    ...(github.role === "none"
      ? []
      : [
          ...github.repositories.map((repository) => `github:${github.role}:${repository}`),
          // Saved before CI existed reads as allowed, as the server treats it.
          ...((github.ci ?? true) ? [`github:ci:${all}`] : []),
        ]),
    ...slack.flatMap(({ channel, post, mentions }) => [
      `slack:read:${channel}`,
      ...(post ? [`slack:post:${channel}`] : []),
      ...(mentions ? [`slack:mention:${channel}`] : []),
    ]),
    ...linear.flatMap(({ team, actions }) => actions.map((action) => `linear:${action}:${team}`)),
    ...(vercel ?? []).flatMap(({ project, actions }) =>
      actions.map((action) => `vercel:${action}:${project}`),
    ),
    ...(email
      ? [
          ...(email.read ? [`email:read:${all}`] : []),
          ...email.recipients.map((recipient) => `email:send:${recipient}`),
        ]
      : []),
    ...(feed?.post ? [`feed:post:${all}`] : []),
    ...(feed?.ask ? [`feed:ask:${all}`] : []),
  ];
}

/** One grant or removal applied to a definition, keeping it to what was asked and no more. */
export function applyGrant(
  definition: AgentDefinition,
  id: string,
  enable: boolean,
): AgentDefinition {
  const [service, kind, ...rest] = id.split(":");
  const resource = rest.join(":");
  if (service === "github" && kind === "ci") {
    // CI is read with the agent's GitHub app, so an agent with no app has none to read.
    if (definition.github.role === "none") return definition;
    return { ...definition, github: { ...definition.github, ci: enable } };
  }
  if (service === "feed") {
    const current = definition.feed ?? { post: false, ask: false };
    return { ...definition, feed: { ...current, [kind === "ask" ? "ask" : "post"]: enable } };
  }
  if (service === "vercel") {
    const action = kind as VercelAction;
    const projects = definition.vercel ?? [];
    const others = projects.filter((entry) => entry.project !== resource);
    const existing = projects.find((entry) => entry.project === resource)?.actions ?? [];
    const actions = enable
      ? [...existing.filter((item) => item !== action), action]
      : existing.filter((item) => item !== action);
    return {
      ...definition,
      vercel: actions.length ? [...others, { project: resource, actions }] : others,
    };
  }
  if (service === "email") {
    if (!enable && !definition.email) return definition;
    // The first email grant gives the agent a mailbox, named after it.
    const mailbox = definition.email ?? { address: definition.name, recipients: [], read: false };
    const next =
      kind === "read"
        ? { ...mailbox, read: enable }
        : {
            ...mailbox,
            recipients: enable
              ? [...mailbox.recipients.filter((item) => item !== resource), resource]
              : mailbox.recipients.filter((item) => item !== resource),
          };
    // A mailbox that can neither read nor write to anyone is no access, so it is taken away.
    return { ...definition, email: next.read || next.recipients.length ? next : null };
  }
  if (service === "github") {
    const role = kind as "writer" | "reviewer";
    const same = definition.github.role === role;
    const current = same ? definition.github.repositories : [];
    const repositories = enable
      ? // An agent acts as one app, and "every repository" replaces a list of names.
        resource === all
        ? [all]
        : [...current.filter((name) => name !== all && name !== resource), resource]
      : current.filter((name) => name !== resource);
    if (!enable && !same) return definition;
    return {
      ...definition,
      github: repositories.length
        ? { role, repositories, ci: definition.github.ci ?? true }
        : { role: "none", repositories: [] },
    };
  }
  if (service === "slack") {
    const others = definition.slack.filter((entry) => entry.channel !== resource);
    const existing = definition.slack.find((entry) => entry.channel === resource);
    // Posting and answering mentions both include reading, so removing "read" removes the channel.
    if (kind === "read")
      return {
        ...definition,
        slack: enable
          ? [...others, existing ?? { channel: resource, post: false, mentions: false }]
          : others,
      };
    if (!enable && !existing) return definition;
    const entry = existing ?? { channel: resource, post: false, mentions: false };
    return {
      ...definition,
      slack: [...others, { ...entry, [kind === "post" ? "post" : "mentions"]: enable }],
    };
  }
  const action = kind as IssueAction;
  const others = definition.linear.filter((entry) => entry.team !== resource);
  const existing = definition.linear.find((entry) => entry.team === resource)?.actions ?? [];
  const actions = enable
    ? [...existing.filter((item) => item !== action), action]
    : existing.filter((item) => item !== action);
  return {
    ...definition,
    linear: actions.length ? [...others, { team: resource, actions }] : others,
  };
}
