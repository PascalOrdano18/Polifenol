import type { AgentDefinition, PolifenolLiveState } from "@t3tools/contracts";
import { useEffect, useState } from "react";
import { applyGrant, grantsOf } from "../src/polifenolGrants";
import { agents, groupOf, nodeFor, type Agent, type Node } from "./factory";
import { granted, minimum, permissions, providers, type Access } from "./permissions";

export type Permission = { tool: string; action: string; resource: string; purpose: string };

/** Where Connections reads services, agents and grants from: the demo data, or this environment. */
export type Source = {
  live: boolean;
  providers: Record<string, { category: string; account: string }>;
  permissions: Record<string, Permission>;
  agents: Agent[];
  granted: (agent: Agent) => string[];
  /** What an agent's tasks need; a grant outside it is flagged as extra. */
  minimum: (agent: Agent) => string[];
  change: (agent: Agent, ids: string[]) => void;
  groupOf: (name: string) => { name: string };
  nodeFor: (name: string) => Node;
};

export function demoSource(
  access: Access,
  changeAccess: (name: string, ids: string[]) => void,
): Source {
  return {
    live: false,
    providers,
    permissions,
    agents,
    granted: (agent) => granted(agent, access),
    minimum,
    change: (agent, ids) => changeAccess(agent.name, ids),
    groupOf,
    nodeFor,
  };
}

const settingsUrl = "/settings/agent-integrations";
const saved = "polifenol:agent-saved";
const all = "*";

const issueActions = {
  read: ["Read issues", "The agent may list and read issues of this team."],
  create: ["Create issues", "The agent may file new issues in this team."],
  comment: ["Comment on issues", "The agent may comment on this team's issues."],
  status: ["Change issue status", "The agent may move this team's issues between states."],
} as const;
type IssueAction = keyof typeof issueActions;

/** Every permission the server can enforce here, one entry per action on one resource. */
function catalogOf(
  { github, slack, linear, vercel, email }: PolifenolLiveState["integrations"],
  agents: PolifenolLiveState["agents"],
) {
  const catalog: Source["permissions"] = {};
  const roles = {
    writer: [
      "Push branches and open pull requests",
      "The agent acts as the agent app, with a token GitHub limits to this repository.",
    ],
    reviewer: [
      "Review and approve pull requests",
      "The agent acts as the reviewer app, which cannot push code.",
    ],
  } as const;
  for (const app of github) {
    const [action, purpose] = roles[app.role];
    const installed = app.status === "connected";
    catalog[`github:${app.role}:${all}`] = {
      tool: "GitHub",
      action,
      resource: installed
        ? `Every repository of ${app.name}`
        : `${app.role === "writer" ? "Agent" : "Reviewer"} app · not set up`,
      purpose: purpose.replace("this repository", "the repositories it is installed on"),
    };
    for (const repository of app.repositories)
      catalog[`github:${app.role}:${repository}`] = {
        tool: "GitHub",
        action,
        resource: repository,
        purpose,
      };
  }
  for (const channel of slack.channels) {
    catalog[`slack:read:${channel}`] = {
      tool: "Slack",
      action: "Read messages",
      resource: "#" + channel,
      purpose: "The agent may read this channel and its threads.",
    };
    catalog[`slack:post:${channel}`] = {
      tool: "Slack",
      action: "Post messages",
      resource: "#" + channel,
      purpose: "The agent may post and reply in this channel. Posting includes reading.",
    };
    catalog[`slack:mention:${channel}`] = {
      tool: "Slack",
      action: "Be started by mentions",
      resource: "#" + channel,
      purpose:
        "A mention of the bot in this channel starts this agent, once it has a task to run on mentions.",
    };
  }
  const teams = [
    { key: all, name: "Every team" },
    ...linear.teams.map((team) => ({ key: team.key, name: `${team.key} · ${team.name}` })),
  ];
  for (const team of teams)
    for (const action of Object.keys(issueActions) as IssueAction[])
      catalog[`linear:${action}:${team.key}`] = {
        tool: "Linear",
        action: issueActions[action][0],
        resource: linear.status === "connected" ? team.name : team.name + " · Linear not connected",
        purpose: issueActions[action][1],
      };
  catalog[`github:ci:${all}`] = {
    tool: "GitHub",
    action: "Read CI results",
    resource: github.some((app) => app.ci)
      ? "The repositories it can use"
      : "Not granted to the apps yet · set up in Settings",
    purpose: "The agent may read checks, workflow runs and their logs, to see why a build failed.",
  };
  const vercelActions = {
    read: ["Read deployments and build logs", "The agent may see this project's deployments."],
    promote: ["Promote to production", "The agent may point production at a deployment."],
    rollback: ["Roll back production", "The agent may point production back at an earlier one."],
  } as const;
  for (const project of [all, ...vercel.projects])
    for (const action of Object.keys(vercelActions) as (keyof typeof vercelActions)[])
      catalog[`vercel:${action}:${project}`] = {
        tool: "Vercel",
        action: vercelActions[action][0],
        resource:
          (project === all ? "Every project" : project) +
          (vercel.status === "connected" ? "" : " · Vercel not connected"),
        purpose: vercelActions[action][1],
      };
  catalog[`email:read:${all}`] = {
    tool: "Email",
    action: "Read its own mail",
    resource: email.domain ? "Its address @" + email.domain : "Email not connected",
    purpose: "The agent may read what is sent to its own address, and nobody else's.",
  };
  // Recipients are free text, so the list is the usual choices plus whatever agents already have.
  const recipients = new Set([
    ...(email.domain ? ["*@" + email.domain] : []),
    all,
    ...agents.flatMap((agent) => agent.email?.recipients ?? []),
  ]);
  for (const recipient of recipients)
    catalog[`email:send:${recipient}`] = {
      tool: "Email",
      action: "Send email",
      resource: recipient === all ? "To anyone" : "To " + recipient,
      purpose: "The agent may write to these recipients from its own address.",
    };
  return catalog;
}

function liveSource(state: PolifenolLiveState, save: (agent: AgentDefinition) => void): Source {
  const { github, slack, linear, vercel, email } = state.integrations;
  const writer = github.find((app) => app.role === "writer");
  const titles = new Map(state.tasks.map((task) => [task.id, task.title]));
  const catalog = catalogOf(state.integrations, state.agents);
  const definitions = new Map(state.agents.map((agent) => [agent.name as string, agent]));
  // A grant for something no longer offered, such as a channel taken off the allowlist, is hidden.
  const grants = (definition: AgentDefinition) =>
    grantsOf(definition).filter((id) => catalog[id] !== undefined);
  const liveAgents = state.agents.map((definition): Agent => {
    const tasks = definition.tasks.map((id) => titles.get(id) ?? "Deleted task");
    return {
      name: definition.name,
      // The graph's people are demo data, so a live agent shows what starts it instead.
      owner: (tasks.length ? "Started by " + tasks.join(", ") : "No tasks yet") as Agent["owner"],
      model: "",
      task: definition.description,
      assignments: [
        {
          task: definition.description || "Granted to this agent",
          needs: grants(definition) as Agent["assignments"][number]["needs"],
        },
      ],
    };
  });
  const missing = "Not connected · set up in Settings";
  return {
    live: true,
    providers: {
      GitHub: {
        category: "Engineering",
        account: writer?.status === "connected" ? (writer.account ?? "Connected") : missing,
      },
      Linear: { category: "Engineering", account: linear.account ?? missing },
      Slack: { category: "Workspace", account: slack.team ?? missing },
      Email: { category: "Workspace", account: email.domain ?? missing },
      Vercel: { category: "Infrastructure", account: vercel.account ?? missing },
    },
    permissions: catalog,
    agents: liveAgents,
    granted: (agent) => grants(definitions.get(agent.name)!),
    minimum: (agent) => grants(definitions.get(agent.name)!),
    change: (agent, ids) => {
      const current = definitions.get(agent.name)!;
      const before = grants(current);
      let next = current;
      for (const id of before) if (!ids.includes(id)) next = applyGrant(next, id, false);
      for (const id of ids) if (!before.includes(id)) next = applyGrant(next, id, true);
      save(next);
    },
    groupOf: (name) => ({ name }),
    nodeFor: (name) => ({
      name,
      color: "var(--color-accent)",
      x: 0,
      y: 0,
      members: liveAgents.filter((agent) => agent.name === name),
    }),
  };
}

/**
 * This environment's real connections and agents, or null while the page runs as a standalone
 * demo, is signed out, or the server has not answered yet.
 */
export function useLiveSource(): { source: Source | null; settingsUrl: string } {
  const [state, setState] = useState<PolifenolLiveState | null>(null);
  useEffect(() => {
    let mounted = true;
    const load = () =>
      void fetch("/api/polifenol/live", { signal: AbortSignal.timeout(5000) })
        .then((response) =>
          response.ok && response.headers.get("content-type")?.includes("application/json")
            ? (response.json() as Promise<PolifenolLiveState>)
            : null,
        )
        .catch(() => null)
        .then((next) => {
          if (mounted) setState(next);
        });
    load();
    // Connections are set up in another tab, so coming back re-reads them.
    window.addEventListener("focus", load);
    window.addEventListener(saved, load);
    return () => {
      mounted = false;
      window.removeEventListener("focus", load);
      window.removeEventListener(saved, load);
    };
  }, []);
  const save = (agent: AgentDefinition) =>
    void fetch("/api/polifenol/agents", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(agent),
    }).then(() => window.dispatchEvent(new Event(saved)));
  return { source: state ? liveSource(state, save) : null, settingsUrl };
}
