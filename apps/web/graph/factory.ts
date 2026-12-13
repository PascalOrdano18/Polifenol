// What the graph shows, read from the factory's files and from what is at work in it.
import {
  type FactoryAgent,
  type FactoryChange,
  type FactoryDefinitions,
  type FactoryFlow,
  type FactoryKind,
  factoryMainEnvironment,
  type FactoryPerson,
  type FactoryPlaceStatus,
  type FactoryRun,
  type FactoryServicePermission,
  type FactorySnapshot,
  type Member,
} from "@t3tools/contracts";
import * as Equal from "effect/Equal";

export type Run = FactoryRun;
export type Person = FactoryPerson & { id: string };
export type Task = { name: string; needs: ReadonlyArray<string> };
export type Agent = {
  id: string;
  entry: FactoryAgent;
  name: string;
  color: string;
  owner: string;
  tasks: Task[];
  /** Permissions its tasks take. */
  required: string[];
  /** Permissions it has. */
  allowed: ReadonlyArray<string>;
  runs: Run[];
};
/** A tile on the map. The key of all but a chat is also its name in layout.yaml. */
export type Node = {
  kind: "team" | "agent" | "place" | "chat";
  id: string;
  key: string;
  name: string;
  color: string;
  /** The agents it stands for. */
  members: Agent[];
  runs: Run[];
  /** What opening it shows. */
  inside: Node[];
  /** Key of the tile it opens from. */
  within: string | null;
};
/** Somewhere chats run. Its tile holds the ones that are not with an agent of the graph. */
export type Place = {
  id: string;
  name: string;
  main: boolean;
  /** Absent until it is heard from. */
  status: FactoryPlaceStatus | undefined;
};
export type Flow = FactoryFlow & { id: string };
export type Permission = FactoryServicePermission & { id: string; service: string; tool: string };
export type Service = {
  id: string;
  name: string;
  category: string;
  account: string;
  permissions: Permission[];
};
export type Graph = {
  definitions: FactoryDefinitions;
  people: Person[];
  /** What the map shows before opening a team. */
  nodes: Node[];
  agents: Map<string, Agent>;
  places: Map<string, Place>;
  /** Every chat at work, by its tile's key. */
  chats: Map<string, Node>;
  flows: Flow[];
  services: Service[];
  permissions: Map<string, Permission>;
};

const palette = {
  cyan: "light-dark(#0c859a, #70d4ee)",
  violet: "light-dark(#7239d0, #bb95ff)",
  slate: "light-dark(#48587b, #afc1ef)",
  blue: "light-dark(#235fd4, #72aaff)",
  emerald: "light-dark(#00785a, #57e0b1)",
  amber: "light-dark(#996009, #ffcc53)",
  pink: "light-dark(#b7296a, #ff83bb)",
  orange: "light-dark(#b54a16, #ff9856)",
  teal: "light-dark(#007b82, #48d5dc)",
  purple: "light-dark(#9741ba, #e698ff)",
  indigo: "light-dark(#5650c8, #afa0ff)",
  red: "light-dark(#c44359, #ff7d94)",
};
export const colorNames = Object.keys(palette) as (keyof typeof palette)[];

/** A named color follows the theme. Any other is used as written, and one is picked without any. */
export function colorOf(value: string | undefined, id: string) {
  if (value) return value in palette ? palette[value as keyof typeof palette] : value;
  let sum = 0;
  for (const letter of id) sum = (sum * 31 + letter.charCodeAt(0)) % 997;
  return palette[colorNames[sum % colorNames.length]!];
}

const activity: Run["state"][] = ["needs_you", "failed", "running", "starting", "waiting", "idle"];
/** What wants a look first, then the latest. */
const byActivity = (a: Run, b: Run) =>
  activity.indexOf(a.state) - activity.indexOf(b.state) || b.updated_at.localeCompare(a.updated_at);

export const chatKey = (run: Run) => "chat." + run.environment + "/" + run.id;

export function buildGraph(
  definitions: FactoryDefinitions,
  snapshot: Pick<FactorySnapshot, "runs" | "places">,
  /** What the connected server calls itself, for when the files don't. */
  serverName: string,
): Graph {
  const runs = [...snapshot.runs].sort(byActivity);
  const services = Object.entries(definitions.services).map(([id, service]): Service => ({
    id,
    name: service.name,
    category: service.category ?? "Other",
    account: service.account ?? "",
    permissions: Object.entries(service.permissions ?? {}).map(([permission, entry]) => ({
      ...entry,
      id: id + "." + permission,
      service: id,
      tool: service.name,
    })),
  }));
  const permissions = new Map(
    services.flatMap((service) => service.permissions.map((item) => [item.id, item] as const)),
  );
  // A service can be gone here for a moment, until the server says who still needs it.
  const known = (ids: readonly string[] = []) => ids.filter((id) => permissions.has(id));
  const agents = new Map(
    Object.entries(definitions.agents).map(([id, entry]) => {
      const tasks = (entry.tasks ?? []).map(({ name, needs }) => ({ name, needs: known(needs) }));
      const required = [...new Set(tasks.flatMap(({ needs }) => needs))];
      const agent: Agent = {
        id,
        entry,
        name: entry.name,
        color:
          entry.team === undefined
            ? colorOf(entry.color, id)
            : colorOf(definitions.teams[entry.team]?.color, entry.team),
        owner: entry.owner,
        tasks,
        required,
        allowed: entry.tools ? known(entry.tools) : required,
        runs: runs.filter((run) => run.agent === id),
      };
      return [id, agent] as const;
    }),
  );
  const teams = Object.entries(definitions.teams).map(([id, team]): Node => {
    const members = [...agents.values()].filter((agent) => agent.entry.team === id);
    return {
      kind: "team",
      id,
      key: "team." + id,
      name: team.name,
      color: colorOf(team.color, id),
      members,
      runs: members.flatMap((agent) => agent.runs),
      inside: members.map(agentNode),
      within: null,
    };
  });
  const main = factoryMainEnvironment(definitions);
  const places = new Map(
    [...new Set([...Object.keys(definitions.environments), ...Object.keys(snapshot.places)])].map(
      (id): [string, Place] => [
        id,
        {
          id,
          name: definitions.environments[id]?.name ?? (id === main ? serverName : id),
          main: id === main,
          status: snapshot.places[id],
        },
      ],
    ),
  );
  const chats = new Map(
    runs.map((run): [string, Node] => {
      const agent = run.agent === undefined ? undefined : agents.get(run.agent);
      const key = chatKey(run);
      return [
        key,
        {
          kind: "chat",
          id: run.id,
          key,
          name: run.title,
          color: agent?.color ?? palette.slate,
          members: agent ? [agent] : [],
          runs: [run],
          inside: [],
          within: agent ? "agent." + agent.id : "environment." + run.environment,
        },
      ];
    }),
  );
  const placeNodes = [...places.values()].flatMap(({ id, name, main, status }): Node[] => {
    const key = "environment." + id;
    const inside = [...chats.values()].filter((chat) => chat.within === key);
    // What was connected stays on the map while it is quiet, so it is clear that it is connected.
    const connected = status !== undefined || isVercel(definitions, id);
    if (inside.length === 0 && (main || !connected)) return [];
    return [
      {
        kind: "place",
        id,
        key,
        name,
        color: palette.slate,
        members: [],
        runs: inside.flatMap((chat) => chat.runs),
        inside,
        within: null,
      },
    ];
  });
  return {
    definitions,
    people: Object.entries(definitions.people).map(([id, person]) => ({ id, ...person })),
    nodes: [
      ...teams,
      ...[...agents.values()].filter((agent) => agent.entry.team === undefined).map(agentNode),
      ...placeNodes,
    ],
    agents,
    places,
    chats,
    flows: Object.entries(definitions.flows).map(([id, flow]) => ({ id, ...flow })),
    services,
    permissions,
  };
}

export function agentNode(agent: Agent): Node {
  return {
    kind: "agent",
    id: agent.id,
    key: "agent." + agent.id,
    name: agent.name,
    color: agent.color,
    members: [agent],
    runs: agent.runs,
    inside: [],
    within: agent.entry.team === undefined ? null : "team." + agent.entry.team,
  };
}

export function nodeAt(graph: Graph, key: string | null): Node | null {
  if (key === null) return null;
  const agent = key.startsWith("agent.") ? graph.agents.get(key.slice(6)) : undefined;
  if (agent) return agentNode(agent);
  return graph.chats.get(key) ?? graph.nodes.find((node) => node.key === key) ?? null;
}

/** The team an agent is in, or the agent itself without one. */
export function groupOf(graph: Graph, agent: Agent): Node {
  return (
    graph.nodes.find((node) => node.kind === "team" && node.id === agent.entry.team) ??
    agentNode(agent)
  );
}

export const isVercel = ({ environments }: FactoryDefinitions, place: string) =>
  environments[place]?.type === "vercel";
/** Where a Vercel project's workflows are on Vercel, or one run of them. */
export function vercelUrl({ environments }: FactoryDefinitions, place: string, run?: string) {
  const { vercel_team: team, vercel_project: project } = environments[place] ?? {};
  const workflows = `https://vercel.com/${team}/${project}/workflows`;
  return run === undefined
    ? workflows
    : `${workflows}/runs/${encodeURIComponent(run)}?environment=production`;
}
/** What an agent is at work: the model it starts with, or the file and function of its workflow. */
export const engineOf = ({ model, workflow }: FactoryAgent) =>
  model ?? workflow?.replace(/^workflow\/\/(\.\/)?/, "").replaceAll("//", " · ") ?? "";

export const agentName = (graph: Graph, id: string) => graph.agents.get(id)?.name ?? id;
export const personName = (graph: Graph, id: string) => graph.definitions.people[id]?.name ?? id;
export const placeName = (graph: Graph, id: string) => graph.places.get(id)?.name ?? id;

/** Names of the services a node's agents can reach. */
export function integrations(graph: Graph, node: Node) {
  return [
    ...new Set(
      node.members.flatMap((agent) =>
        agent.allowed.flatMap((id) => graph.permissions.get(id)?.service ?? []),
      ),
    ),
  ];
}

export function connections(graph: Graph, node: Node) {
  const ids = new Set(node.members.map((agent) => agent.id));
  return graph.flows.filter((flow) => ids.has(flow.from) || ids.has(flow.to));
}

const needsAnswer = (run: Run) => run.state === "needs_you";
/** The node's chats waiting on somebody. */
export const waitingIn = (node: Node) => node.runs.filter(needsAnswer);
/** The ones waiting on this person, as the owner of the agent. Nobody knows whose the others are. */
export const waitingOn = (node: Node, person: string | null) =>
  node.members
    .filter((agent) => agent.owner === person)
    .flatMap((agent) => agent.runs.filter(needsAnswer));

export type Status = "Running" | "Waiting" | "Failed" | "Idle";
const runStatus: Record<Run["state"], Status> = {
  starting: "Running",
  running: "Running",
  waiting: "Running",
  needs_you: "Waiting",
  failed: "Failed",
  idle: "Idle",
};
export const statusOfRun = (run: Run) => runStatus[run.state];
export function nodeStatus(node: Node): Status {
  const found = new Set(node.runs.map(statusOfRun));
  return (["Waiting", "Running", "Failed"] as const).find((status) => found.has(status)) ?? "Idle";
}

/** A short id for a new entry, taken from its name and free in its file. */
export function newId(name: string, taken: object) {
  const base =
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+/, "")
      .slice(0, 44)
      .replace(/-+$/, "") || "new";
  let id = base;
  for (let count = 2; id in taken; count++) id = base + "-" + count;
  return id;
}

/**
 * The people in the file, with the organization's members among them. A member nobody wrote down
 * gets the entry they would have, and saving an agent of theirs writes it.
 */
export function withMembers(
  people: FactoryDefinitions["people"],
  members: readonly Member[],
): FactoryDefinitions["people"] {
  const all: Record<string, FactoryPerson> = { ...people };
  const linked = new Set(Object.values(people).map(({ member }) => member));
  for (const { id, displayName, removedAt } of members) {
    if (removedAt !== undefined || linked.has(id)) continue;
    const written = Object.keys(all).find(
      (key) => all[key]!.member === undefined && all[key]!.name === displayName,
    );
    const key = written ?? newId(displayName, all);
    all[key] = { name: displayName, ...all[key], member: id };
  }
  return all;
}

/** One entry as it should be; null to take it out. */
export type Change = {
  kind: FactoryKind;
  id: string;
  after: unknown;
  /** The entry as the person saw it, when that was before now. */
  before?: unknown;
};

export const entryAt = (definitions: FactoryDefinitions, kind: FactoryKind, id: string): unknown =>
  (definitions[kind] as Record<string, unknown>)[id] ?? null;

export const toFactoryChange = (
  definitions: FactoryDefinitions,
  { kind, id, after, before = entryAt(definitions, kind, id) }: Change,
) => ({ kind, id, before, after }) as FactoryChange;

/** Everything that goes when an entry does. Other references stop it, and the server says which. */
export function removal(
  definitions: FactoryDefinitions,
  kind: Exclude<FactoryKind, "layout">,
  id: string,
): Change[] {
  const changes: Change[] = [{ kind, id, after: null }];
  const unplace = (key: string) => {
    if (key in definitions.layout) changes.push({ kind: "layout", id: key, after: null });
  };
  if (kind === "agents") {
    for (const [flow, { from, to }] of Object.entries(definitions.flows))
      if (from === id || to === id) changes.push({ kind: "flows", id: flow, after: null });
    unplace("agent." + id);
  }
  if (kind === "environments") {
    unplace("environment." + id);
    // They are the project's workflows, so without it there is nothing they stand for.
    const own = isVercel(definitions, id)
      ? Object.keys(definitions.agents).filter((agent) => definitions.agents[agent]!.runs_on === id)
      : [];
    for (const change of own.flatMap((agent) => removal(definitions, "agents", agent)))
      // A flow between two of them goes with either.
      if (!changes.some((other) => other.kind === change.kind && other.id === change.id))
        changes.push(change);
  }
  if (kind === "teams") {
    for (const [agent, { team, ...entry }] of Object.entries(definitions.agents)) {
      if (team !== id) continue;
      changes.push({ kind: "agents", id: agent, after: entry });
      // Its position was inside the team.
      unplace("agent." + agent);
    }
    unplace("team." + id);
  }
  return changes;
}

/**
 * An edit the server has not shown back yet. The graph shows `after` for as long as the server
 * still has one of the values it replaces.
 */
export type Pending = { kind: FactoryKind; id: string; replaces: unknown[]; after: unknown };
export type PendingEdits = Readonly<Record<string, Pending>>;

const waitsFor = (definitions: FactoryDefinitions, { kind, id, replaces, after }: Pending) => {
  const current = entryAt(definitions, kind, id);
  return !Equal.equals(current, after) && replaces.some((value) => Equal.equals(current, value));
};

/** The edits the server has not caught up with, or the same object when that is all of them. */
export function unsettled(definitions: FactoryDefinitions, edits: PendingEdits): PendingEdits {
  const entries = Object.entries(edits);
  const left = entries.filter(([, edit]) => waitsFor(definitions, edit));
  return left.length === entries.length ? edits : Object.fromEntries(left);
}

export function withEdits(definitions: FactoryDefinitions, edits: PendingEdits) {
  const next: Record<string, Record<string, unknown>> = {};
  for (const { kind, id, after } of Object.values(edits)) {
    const entries = (next[kind] ??= { ...definitions[kind] });
    if (after === null) delete entries[id];
    else entries[id] = after;
  }
  return { ...definitions, ...next } as FactoryDefinitions;
}

export function addEdits(
  edits: PendingEdits,
  shown: FactoryDefinitions,
  changes: Change[],
): PendingEdits {
  const next = { ...edits };
  for (const { kind, id, after } of changes) {
    const key = kind + "/" + id;
    next[key] = {
      kind,
      id,
      after,
      replaces: [...(edits[key]?.replaces ?? []), entryAt(shown, kind, id)],
    };
  }
  return next;
}

/** What the side panel shows: a node by its key, or a flow by its id. */
export type Selection = { node: string } | { flow: string };

/** An agent with these permissions. With just what its tasks take, the list is left out. */
export function withTools({ id, entry, required }: Agent, tools: readonly string[]): Change {
  const { tools: _, ...rest } = entry;
  const least = tools.length === required.length && tools.every((item) => required.includes(item));
  return { kind: "agents", id, after: least ? rest : { ...rest, tools } };
}
