import * as Schema from "effect/Schema";

import { EnvironmentId, ProjectId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { RuntimeMode } from "./providerPolicy.ts";

/** The files an entry can point into. `permissions` are the ones listed under each service. */
export type FactoryReference = "people" | "teams" | "environments" | "agents" | "permissions";

const FactoryPlaceType = Schema.Literals(["t3", "vercel"]);
export type FactoryPlaceType = typeof FactoryPlaceType.Type;

declare module "effect/Schema" {
  namespace Annotations {
    interface Annotations {
      /** What the value names. The server checks that it exists, and forms offer those that do. */
      readonly factoryReference?: FactoryReference;
      /** The type of place the field is for. There it is needed, and elsewhere it has no meaning. */
      readonly factoryPlaceType?: FactoryPlaceType;
    }
  }
}

const TEXT_MAX_LENGTH = 2_000;
// Without the `u` flag a pattern is left out of the JSON Schema that editors read.
const isId = Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,47}$/u, {
  expected: "an id: lowercase letters, digits and dashes, up to 48",
});

// Annotated after the checks: that is where a reader of the schema finds them.
const text = (description: string) =>
  Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(TEXT_MAX_LENGTH)).annotate({
    description,
  });
const reference = (factoryReference: FactoryReference, description: string) =>
  Schema.String.check(isId).annotate({ description, factoryReference });

/** The name entries refer to each other by. It stays the same when the shown name changes. */
export const FactoryId = Schema.String.check(isId).annotate({
  description: "Short id in lowercase, such as code-review.",
});
export type FactoryId = typeof FactoryId.Type;
const isFactoryId = Schema.is(FactoryId);

/** A service's permission, as `service.permission`. */
export const FactoryPermissionId = Schema.String.check(
  Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,47}\.[a-z0-9][a-z0-9-]{0,47}$/u, {
    expected: "a service's permission, such as github.edit-api",
  }),
).annotate({
  description: "A permission of a service, such as github.edit-api.",
  factoryReference: "permissions",
});
export type FactoryPermissionId = typeof FactoryPermissionId.Type;

export const FactoryPerson = Schema.Struct({
  name: text("Full name."),
  color: Schema.optionalKey(text("Color of their avatar.")),
  photo: Schema.optionalKey(text("Address of a picture of them.")),
  member: Schema.optionalKey(
    text("Which member of the organization they are. Filled in when they are given an agent."),
  ),
});
export type FactoryPerson = typeof FactoryPerson.Type;

export const FactoryTeam = Schema.Struct({
  name: text("Name shown on the graph."),
  color: Schema.optionalKey(text("Color of the team on the graph.")),
});
export type FactoryTeam = typeof FactoryTeam.Type;

// They go into the headers of requests and into links.
const vercelName = (description: string) =>
  Schema.String.check(
    Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/u, {
      expected: "a name as in the address, such as my-project",
    }),
  ).annotate({ description, factoryPlaceType: "vercel" });

export const FactoryEnvironment = Schema.Struct({
  type: FactoryPlaceType.annotate({
    description: "t3 for a computer running the T3 server, vercel for Vercel Workflows.",
  }),
  name: Schema.optionalKey(text("Name shown on the graph.")),
  main: Schema.optionalKey(
    Schema.Boolean.annotate({ description: "The server that keeps these files." }),
  ),
  t3_environment: Schema.optionalKey(
    text("Which computer it is. Filled in when the computer first says what runs on it."),
  ),
  vercel_team: Schema.optionalKey(
    vercelName("The team on Vercel, as in the address: vercel.com/<team>/<project>."),
  ),
  vercel_project: Schema.optionalKey(
    vercelName("The project on Vercel, as in the address: vercel.com/<team>/<project>."),
  ),
  owner: Schema.optionalKey(
    reference("people", "Person responsible for the agents that come from its workflows.").annotate(
      {
        factoryPlaceType: "vercel",
      },
    ),
  ),
  workflows: Schema.optionalKey(
    Schema.Array(Schema.String).annotate({
      description:
        "The workflows of the project that were added as agents. Filled in as each is first seen; take one out to have it added again.",
    }),
  ),
});
export type FactoryEnvironment = typeof FactoryEnvironment.Type;

export const FactoryServicePermission = Schema.Struct({
  action: text("What it allows, such as Read messages."),
  resource: text("What it applies to, such as #product."),
  purpose: Schema.optionalKey(text("Why an agent would need it.")),
});
export type FactoryServicePermission = typeof FactoryServicePermission.Type;

export const FactoryService = Schema.Struct({
  name: text("Name of the service, such as GitHub."),
  category: Schema.optionalKey(text("Heading it's listed under.")),
  account: Schema.optionalKey(text("Account the company uses.")),
  permissions: Schema.optionalKey(Schema.Record(FactoryId, FactoryServicePermission)),
});
export type FactoryService = typeof FactoryService.Type;

export const FactoryTask = Schema.Struct({
  name: text("What the agent does."),
  needs: Schema.optionalKey(
    Schema.Array(FactoryPermissionId).annotate({ description: "Service permissions it takes." }),
  ),
});
export type FactoryTask = typeof FactoryTask.Type;

export const FactoryAgent = Schema.Struct({
  name: text("Name shown on the graph."),
  team: Schema.optionalKey(reference("teams", "Team it belongs to.")),
  color: Schema.optionalKey(text("Color on the graph when it has no team.")),
  owner: reference("people", "Person responsible for it."),
  runs_on: reference("environments", "Where it runs."),
  provider: Schema.optionalKey(
    text("Provider on that machine, such as codex or claudeAgent.").annotate({
      factoryPlaceType: "t3",
    }),
  ),
  model: Schema.optionalKey(text("Model it starts with.").annotate({ factoryPlaceType: "t3" })),
  permissions: Schema.optionalKey(
    RuntimeMode.annotate({
      description: "How much it may do without asking.",
      factoryPlaceType: "t3",
    }),
  ),
  workflow: Schema.optionalKey(
    text(
      "The workflow it is in the Vercel project: the name of its function, such as release, or its whole name there.",
    ).annotate({ factoryPlaceType: "vercel" }),
  ),
  tasks: Schema.optionalKey(Schema.Array(FactoryTask)),
  tools: Schema.optionalKey(
    Schema.Array(FactoryPermissionId).annotate({
      description: "Service permissions it has. Leave out to give only what its tasks need.",
    }),
  ),
});
export type FactoryAgent = typeof FactoryAgent.Type;

export const FactoryFlow = Schema.Struct({
  from: reference("agents", "Agent it starts at."),
  to: reference("agents", "Agent it leads to."),
  /**
   * handoff: when `from` finishes, `to` starts with its result. trigger: when `from` finishes,
   * `to` starts with `message`. summon: `from` starts `to` and waits for its answer. message:
   * `from` sends `to` a note without starting it. webhook: an outside event starts `to`.
   */
  type: Schema.Literals(["handoff", "trigger", "summon", "message", "webhook"]).annotate({
    description: "How one agent leads to the other.",
  }),
  when: Schema.optionalKey(text("Event that sets it off.")),
  message: Schema.optionalKey(text("What the receiving agent is told.")),
});
export type FactoryFlow = typeof FactoryFlow.Type;
export type FactoryFlowType = FactoryFlow["type"];

const FactoryFraction = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }));
/** Where a team, agent or environment sits in what holds it: the map, or its team. */
export const FactoryPosition = Schema.Struct({
  x: FactoryFraction.annotate({ description: "From 0 on the left to 1 on the right." }),
  y: FactoryFraction.annotate({ description: "From 0 at the top to 1 at the bottom." }),
});
export type FactoryPosition = typeof FactoryPosition.Type;
/** What a position belongs to, as `team.<id>`, `agent.<id>` or `environment.<id>`. */
export const FactoryPlaceId = Schema.String.check(
  Schema.isPattern(/^(team|agent|environment)\.[a-z0-9][a-z0-9-]{0,47}$/u, {
    expected: "team.<id>, agent.<id> or environment.<id>",
  }),
);

/**
 * Every file of the factory, and what one entry of it holds. Each is a map from id to entry.
 * A name is added here together with the code that gives it a meaning.
 */
export const FACTORY_ENTRIES = {
  people: FactoryPerson,
  teams: FactoryTeam,
  environments: FactoryEnvironment,
  services: FactoryService,
  agents: FactoryAgent,
  flows: FactoryFlow,
  layout: FactoryPosition,
} as const;
export type FactoryKind = keyof typeof FACTORY_ENTRIES;
export const FACTORY_KINDS = Object.keys(FACTORY_ENTRIES) as ReadonlyArray<FactoryKind>;
export const factoryFileName = (kind: FactoryKind) => `${kind}.yaml`;

export const FactoryDefinitions = Schema.Struct({
  people: Schema.Record(FactoryId, FactoryPerson),
  teams: Schema.Record(FactoryId, FactoryTeam),
  environments: Schema.Record(FactoryId, FactoryEnvironment),
  services: Schema.Record(FactoryId, FactoryService),
  agents: Schema.Record(FactoryId, FactoryAgent),
  flows: Schema.Record(FactoryId, FactoryFlow),
  layout: Schema.Record(FactoryPlaceId, FactoryPosition),
});
export type FactoryDefinitions = typeof FactoryDefinitions.Type;
export const EMPTY_FACTORY: FactoryDefinitions = {
  people: {},
  teams: {},
  environments: {},
  services: {},
  agents: {},
  flows: {},
  layout: {},
};

/** The environment whose server keeps the files, or the id it will get while it has no entry. */
export const factoryMainEnvironment = ({
  environments,
}: Pick<FactoryDefinitions, "environments">): FactoryId => {
  const declared = Object.entries(environments).find(([, { main }]) => main === true);
  if (declared !== undefined) return declared[0];
  let id = "main-server";
  for (let copy = 2; Object.hasOwn(environments, id); copy += 1) id = `main-server-${copy}`;
  return id;
};

export const FactoryProblem = Schema.Struct({
  file: Schema.String,
  message: Schema.String,
  line: Schema.optionalKey(Schema.Int),
});
export type FactoryProblem = typeof FactoryProblem.Type;

export const FactoryRunState = Schema.Literals([
  "starting",
  "running",
  "waiting",
  "needs_you",
  "idle",
  "failed",
]);
export type FactoryRunState = typeof FactoryRunState.Type;

/** Something at work in one of the factory's places: one of its agents, or a person's own chat. */
export const FactoryRun = Schema.Struct({
  /** Its name within its place: that of a chat or of a workflow run. */
  id: Schema.String,
  environment: FactoryId,
  /** Absent for work that is not one of the factory's agents. */
  agent: Schema.optionalKey(FactoryId),
  /** The chat to open, on the server of its place. */
  thread: Schema.optionalKey(ThreadId),
  project: Schema.optionalKey(ProjectId),
  project_title: Schema.optionalKey(Schema.String),
  provider: Schema.optionalKey(Schema.String),
  model: Schema.optionalKey(Schema.String),
  title: Schema.String,
  state: FactoryRunState,
  updated_at: Schema.String,
});
export type FactoryRun = typeof FactoryRun.Type;

/** Why a Vercel project cannot be read: no account is connected, or what Vercel said to it. */
export const FactoryPlaceProblem = Schema.Literals([
  "not_connected",
  "token_refused",
  "not_found",
  "unreachable",
]);
export type FactoryPlaceProblem = typeof FactoryPlaceProblem.Type;

/** Whether what a place is doing is known. While it is offline, it is not, so it has no runs. */
export const FactoryPlaceStatus = Schema.Struct({
  online: Schema.Boolean,
  problem: Schema.optionalKey(FactoryPlaceProblem),
  /** When an offline place was last heard from. */
  last_seen: Schema.optionalKey(Schema.String),
  /** Whether its sessions take messages from those of other places, and not only replies. */
  takes_messages: Schema.optionalKey(Schema.Boolean),
});
export type FactoryPlaceStatus = typeof FactoryPlaceStatus.Type;

export const FactorySnapshot = Schema.Struct({
  /** The folder the files are in, on the server. */
  directory: Schema.String,
  /** The last version that was whole. A file being wrong does not change it. */
  definitions: FactoryDefinitions,
  /** Why the files as they are now were not taken. Empty when they were. */
  problems: Schema.Array(FactoryProblem),
  runs: Schema.Array(FactoryRun),
  /** The main environment, and the others heard from since the server started, by id. */
  places: Schema.Record(FactoryId, FactoryPlaceStatus),
});
export type FactorySnapshot = typeof FactorySnapshot.Type;

export const FactorySubscribeInput = Schema.Struct({});

/** One entry as the person saw it and as they want it; null where there is none. */
export const FactoryChange = Schema.Struct({
  kind: Schema.Literals([
    "people",
    "teams",
    "environments",
    "services",
    "agents",
    "flows",
    "layout",
  ]),
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  before: Schema.NullOr(Schema.Json),
  after: Schema.NullOr(Schema.Json),
});
export type FactoryChange = typeof FactoryChange.Type;

export const FactoryEditInput = Schema.Struct({
  /** Taken together or not at all. */
  changes: Schema.Array(FactoryChange).check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  /** Says in the history what was done. */
  summary: TrimmedNonEmptyString.check(Schema.isMaxLength(200)),
});
export type FactoryEditInput = typeof FactoryEditInput.Type;

/** Someone else changed the entry first. */
export class FactoryConflictError extends Schema.TaggedError<FactoryConflictError>()(
  "FactoryConflictError",
  { file: Schema.String, id: Schema.String },
) {
  override get message(): string {
    return `${this.id} in ${this.file} changed since you opened it.`;
  }
}

/** The change would leave files that do not hold together, or they already do not. */
export class FactoryInvalidError extends Schema.TaggedError<FactoryInvalidError>()(
  "FactoryInvalidError",
  { problems: Schema.Array(FactoryProblem) },
) {
  override get message(): string {
    return this.problems.map(({ file, message }) => `${file}: ${message}`).join("\n");
  }
}

export class FactoryWriteError extends Schema.TaggedError<FactoryWriteError>()(
  "FactoryWriteError",
  { stage: Schema.Literals(["read", "write", "commit"]), cause: Schema.Defect() },
) {
  override get message(): string {
    return this.stage === "commit"
      ? "The change could not be committed to git, so the files were put back."
      : `The factory files could not be ${this.stage === "read" ? "read" : "written"}.`;
  }
}

export const FactoryEditError = Schema.Union([
  FactoryConflictError,
  FactoryInvalidError,
  FactoryWriteError,
]);
export type FactoryEditError = typeof FactoryEditError.Type;

export const FactoryStartInput = Schema.Struct({
  agent: FactoryId,
  project: ProjectId,
  prompt: TrimmedNonEmptyString,
});
export type FactoryStartInput = typeof FactoryStartInput.Type;
export const FactoryStartResult = Schema.Struct({ thread: ThreadId });

export class FactoryStartError extends Schema.TaggedError<FactoryStartError>()(
  "FactoryStartError",
  {
    agent: FactoryId,
    reason: Schema.Literals(["unknown_agent", "runs_elsewhere", "other_account", "launch_failed"]),
    cause: Schema.optionalKey(Schema.Defect()),
  },
) {
  override get message(): string {
    switch (this.reason) {
      case "unknown_agent":
        return `${this.agent} is not in agents.yaml.`;
      case "runs_elsewhere":
        return `${this.agent} does not run on this server.`;
      case "other_account":
        return `${this.agent} runs on another member's account, so only they can start it.`;
      case "launch_failed":
        return `${this.agent} could not be started.`;
    }
  }
}

/** The tag on a chat that says which agent of the factory works in it. */
const AGENT_TAG = "agent:";
export const factoryAgentTag = (agent: FactoryId) => `${AGENT_TAG}${agent}`;
export const factoryAgentOfTags = (tags: ReadonlyArray<string> | undefined): FactoryId | null => {
  const tag = tags?.find((value) => value.startsWith(AGENT_TAG) && isFactoryId(value.slice(6)));
  return tag === undefined ? null : tag.slice(AGENT_TAG.length);
};

/**
 * Where a computer linked to this server says what runs on it, signed in with the link's own
 * session as on `/mcp`. Each report replaces the one before.
 */
export const FACTORY_REPORT_ROUTE = "/api/links/factory";
export const FACTORY_REPORT_MAX_RUNS = 500;

const { environment: _, ...reportedRunFields } = FactoryRun.fields;
export const FactoryReportedRun = Schema.Struct(reportedRunFields);
export type FactoryReportedRun = typeof FactoryReportedRun.Type;

export const FactoryReport = Schema.Struct({
  environment_id: EnvironmentId,
  /** What the computer calls itself, to name its entry when it has none. */
  label: TrimmedNonEmptyString.check(Schema.isMaxLength(200)),
  runs: Schema.Array(FactoryReportedRun).check(Schema.isMaxLength(FACTORY_REPORT_MAX_RUNS)),
  takes_messages: Schema.optionalKey(Schema.Boolean),
});
export type FactoryReport = typeof FactoryReport.Type;
