import {
  IntegrationError,
  type AgentVercelAction,
  type AgentVercelProject,
  type IntegrationVercel,
} from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { HttpClient, HttpClientRequest } from "effect/http";

import { agentAllowsVercel } from "../agents/agentAccess.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import { requestJson, ServiceRequestError } from "./serviceRequest.ts";

const API = "https://api.vercel.com";
const CREATE_URL = "https://vercel.com/account/settings/tokens";
const SECRET_NAME = "integration-vercel";
// A project made after connecting shows up for agents this soon, without reconnecting.
const PROJECTS_TTL_MS = 60_000;
const MAX_LOG_LINES = 200;

const ProjectRef = Schema.Struct({ id: Schema.String, name: Schema.String });
const Stored = Schema.Struct({
  token: Schema.String,
  account: Schema.String,
  /** Null for a personal account, where the API takes no team. */
  teamId: Schema.NullOr(Schema.String),
  projects: Schema.Array(ProjectRef),
});
type Stored = typeof Stored.Type;
const StoredJson = Schema.fromJsonString(Stored);
const decodeStored = Schema.decodeEffect(StoredJson);
const encodeStored = Schema.encodeEffect(StoredJson);

const User = Schema.Struct({ user: Schema.Struct({ username: Schema.String }) });
const Teams = Schema.Struct({
  teams: Schema.Array(Schema.Struct({ id: Schema.String, slug: Schema.String })),
});
const Projects = Schema.Struct({ projects: Schema.Array(ProjectRef) });
const Deployment = Schema.Struct({
  uid: Schema.optional(Schema.String),
  id: Schema.optional(Schema.String),
  url: Schema.optional(Schema.NullOr(Schema.String)),
  projectId: Schema.optional(Schema.String),
  state: Schema.optional(Schema.String),
  readyState: Schema.optional(Schema.String),
  target: Schema.optional(Schema.NullOr(Schema.String)),
  created: Schema.optional(Schema.Number),
  createdAt: Schema.optional(Schema.Number),
  errorMessage: Schema.optional(Schema.NullOr(Schema.String)),
  meta: Schema.optional(
    Schema.Struct({
      githubCommitRef: Schema.optional(Schema.String),
      githubCommitSha: Schema.optional(Schema.String),
      githubCommitMessage: Schema.optional(Schema.String),
    }),
  ),
});
type Deployment = typeof Deployment.Type;
const Deployments = Schema.Struct({ deployments: Schema.Array(Deployment) });
const Events = Schema.Array(
  Schema.Struct({
    text: Schema.optional(Schema.String),
    payload: Schema.optional(Schema.Struct({ text: Schema.optional(Schema.String) })),
  }),
);

export interface VercelDeployment {
  readonly id: string;
  readonly project: string;
  readonly url: string | null;
  readonly state: string;
  /** `production`, or `preview` for a branch deploy. */
  readonly target: string;
  readonly branch: string | null;
  readonly commit: string | null;
  readonly createdAt: string | null;
  readonly error: string | null;
}

/** What the calling agent may do on Vercel; undefined for a thread that is no agent's. */
type Access = ReadonlyArray<AgentVercelProject> | undefined;

/** A Vercel token an admin pastes once. Agents see deployments through it, never the token. */
export class VercelApp extends Context.Service<
  VercelApp,
  {
    /** Whether a token is saved. Read on every `/mcp` request, so it never calls Vercel. */
    readonly connected: Effect.Effect<boolean>;
    readonly describe: Effect.Effect<IntegrationVercel>;
    readonly subscribe: Stream.Stream<IntegrationVercel>;
    /** The saved token now and after each change, for what this server itself reads from Vercel. */
    readonly token: Stream.Stream<Option.Option<Redacted.Redacted>>;
    /** Saves a token Vercel accepts, or forgets it with null. */
    readonly connect: (token: string | null) => Effect.Effect<void, IntegrationError>;
    readonly deployments: (
      input: { readonly project: string; readonly limit: number },
      access: Access,
    ) => Effect.Effect<ReadonlyArray<VercelDeployment>, ServiceRequestError>;
    /** One deployment, with the end of its build log when asked for. */
    readonly deployment: (
      input: { readonly deployment: string; readonly logs: boolean },
      access: Access,
    ) => Effect.Effect<
      VercelDeployment & { readonly log: ReadonlyArray<string> | null },
      ServiceRequestError
    >;
    /** Points production at a deployment (`promote`), or back at an earlier one (`rollback`). */
    readonly release: (
      input: { readonly deployment: string; readonly action: "promote" | "rollback" },
      access: Access,
    ) => Effect.Effect<VercelDeployment, ServiceRequestError>;
  }
>()("t3/integrations/VercelApp") {}

const ACTION_PHRASES: Record<AgentVercelAction, string> = {
  read: "read deployments of",
  promote: "promote a deployment of",
  rollback: "roll back",
};

const make = Effect.gen(function* () {
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const http = yield* HttpClient.HttpClient;
  const changes = yield* PubSub.sliding<void>(1);
  let cached: Option.Option<Stored> | undefined;
  let projectsReadAt = 0;

  const stored = Effect.suspend(() =>
    cached !== undefined
      ? Effect.succeed(cached)
      : secrets.get(SECRET_NAME).pipe(
          Effect.flatMap(
            Option.match({
              onNone: () => Effect.succeedNone,
              onSome: (bytes) => decodeStored(new TextDecoder().decode(bytes)).pipe(Effect.asSome),
            }),
          ),
          Effect.orElseSucceed(() => Option.none<Stored>()),
          Effect.tap((value) => Effect.sync(() => (cached = value))),
        ),
  );

  const call = <S extends Schema.Top>(
    app: Pick<Stored, "token" | "teamId">,
    method: "GET" | "POST",
    path: string,
    schema: S,
  ) => {
    const url = new URL(`${API}${path}`);
    if (app.teamId !== null) url.searchParams.set("teamId", app.teamId);
    return requestJson(
      http,
      "Vercel",
      HttpClientRequest.make(method)(url.toString()).pipe(HttpClientRequest.bearerToken(app.token)),
      schema,
    );
  };

  const listProjects = (app: Pick<Stored, "token" | "teamId">) =>
    call(app, "GET", "/v10/projects?limit=100", Projects).pipe(
      Effect.map(({ projects }) => projects.toSorted((a, b) => a.name.localeCompare(b.name))),
    );

  /** The saved connection with a recent project list. A failed refresh keeps the last one. */
  const current = Effect.gen(function* () {
    const app = yield* stored;
    if (Option.isNone(app)) return app;
    const now = yield* Clock.currentTimeMillis;
    if (now - projectsReadAt < PROJECTS_TTL_MS) return app;
    projectsReadAt = now;
    const projects = yield* listProjects(app.value).pipe(Effect.option);
    if (Option.isSome(projects)) cached = Option.some({ ...app.value, projects: projects.value });
    return cached ?? app;
  });

  const requireApp = current.pipe(
    Effect.flatMap(
      Option.match({
        onNone: () =>
          Effect.fail(new ServiceRequestError({ service: "Vercel", reason: "not-connected" })),
        onSome: Effect.succeed,
      }),
    ),
  );

  const describe = Effect.map(
    current,
    Option.match({
      onNone: (): IntegrationVercel => ({
        status: "not-connected",
        account: null,
        projects: [],
        createUrl: CREATE_URL,
      }),
      onSome: (app): IntegrationVercel => ({
        status: "connected",
        account: app.account,
        projects: app.projects.map((project) => project.name),
        createUrl: CREATE_URL,
      }),
    }),
  );

  const storage = <A, E>(effect: Effect.Effect<A, E>) =>
    effect.pipe(Effect.mapError((cause) => new IntegrationError({ reason: "storage", cause })));
  const rejected = (error: ServiceRequestError) =>
    new IntegrationError({ reason: error.reason === "unavailable" ? "unavailable" : "rejected" });

  const connect = Effect.fn("VercelApp.connect")(function* (token: string | null) {
    if (token === null) {
      yield* storage(secrets.remove(SECRET_NAME));
      cached = Option.none();
    } else {
      const { user } = yield* call({ token, teamId: null }, "GET", "/v2/user", User).pipe(
        Effect.mapError(rejected),
      );
      // A team-scoped token lists exactly its team; a personal one may list none.
      const teams = yield* call({ token, teamId: null }, "GET", "/v2/teams?limit=20", Teams).pipe(
        Effect.map((result) => result.teams),
        Effect.orElseSucceed(() => []),
      );
      const team = teams[0];
      const app = { token, teamId: team?.id ?? null };
      const projects = yield* listProjects(app).pipe(Effect.mapError(rejected));
      const saved: Stored = { ...app, account: team?.slug ?? user.username, projects };
      yield* storage(
        encodeStored(saved).pipe(
          Effect.flatMap((json) => secrets.set(SECRET_NAME, new TextEncoder().encode(json))),
        ),
      );
      cached = Option.some(saved);
      projectsReadAt = yield* Clock.currentTimeMillis;
    }
    yield* PubSub.publish(changes, undefined);
  });

  /** The one place access is checked, so every tool is held to the agent's own projects. */
  const allow = (access: Access, project: string, action: AgentVercelAction) =>
    access === undefined || agentAllowsVercel(access, project, action)
      ? Effect.void
      : Effect.fail(
          new ServiceRequestError({
            service: "Vercel",
            reason: "not-allowed",
            detail: `${ACTION_PHRASES[action]} the Vercel project ${project}`,
          }),
        );

  const present = (app: Stored, deployment: Deployment, project: string): VercelDeployment => {
    const created = deployment.createdAt ?? deployment.created;
    return {
      id: deployment.uid ?? deployment.id ?? "",
      project,
      url: deployment.url ? `https://${deployment.url}` : null,
      state: deployment.readyState ?? deployment.state ?? "UNKNOWN",
      target: deployment.target ?? "preview",
      branch: deployment.meta?.githubCommitRef ?? null,
      commit: deployment.meta?.githubCommitSha ?? null,
      createdAt: created === undefined ? null : DateTime.formatIso(DateTime.makeUnsafe(created)),
      error: deployment.errorMessage ?? null,
    };
  };

  const unknownProject = (name: string) =>
    new ServiceRequestError({
      service: "Vercel",
      reason: "refused",
      detail: `no project named ${name}`,
    });

  /** A deployment and the project it belongs to, which is what access is granted by. */
  const load = Effect.fnUntraced(function* (app: Stored, idOrUrl: string) {
    const id = idOrUrl.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    const deployment = yield* call(
      app,
      "GET",
      `/v13/deployments/${encodeURIComponent(id)}`,
      Deployment,
    );
    const project = app.projects.find((candidate) => candidate.id === deployment.projectId);
    if (project === undefined) return yield* unknownProject(deployment.projectId ?? "unknown");
    return { deployment, project };
  });

  const deployments: VercelApp["Service"]["deployments"] = Effect.fn("VercelApp.deployments")(
    function* (input, access) {
      const app = yield* requireApp;
      const project = app.projects.find(
        (candidate) => candidate.name.toLowerCase() === input.project.toLowerCase(),
      );
      if (project === undefined) return yield* unknownProject(input.project);
      yield* allow(access, project.name, "read");
      const result = yield* call(
        app,
        "GET",
        `/v6/deployments?projectId=${encodeURIComponent(project.id)}&limit=${input.limit}`,
        Deployments,
      );
      return result.deployments.map((deployment) => present(app, deployment, project.name));
    },
  );

  const deployment: VercelApp["Service"]["deployment"] = Effect.fn("VercelApp.deployment")(
    function* (input, access) {
      const app = yield* requireApp;
      const found = yield* load(app, input.deployment);
      yield* allow(access, found.project.name, "read");
      const shown = present(app, found.deployment, found.project.name);
      if (!input.logs) return { ...shown, log: null };
      const events = yield* call(
        app,
        "GET",
        `/v3/deployments/${encodeURIComponent(shown.id)}/events?builds=1&direction=backward&limit=${MAX_LOG_LINES}`,
        Events,
      );
      const lines = events.flatMap((event) => {
        const text = event.text ?? event.payload?.text;
        return text ? [text] : [];
      });
      return { ...shown, log: lines };
    },
  );

  const release: VercelApp["Service"]["release"] = Effect.fn("VercelApp.release")(
    function* (input, access) {
      const app = yield* requireApp;
      const found = yield* load(app, input.deployment);
      yield* allow(access, found.project.name, input.action);
      const shown = present(app, found.deployment, found.project.name);
      const project = encodeURIComponent(found.project.id);
      yield* call(
        app,
        "POST",
        input.action === "promote"
          ? `/v10/projects/${project}/promote/${encodeURIComponent(shown.id)}`
          : `/v1/projects/${project}/rollback/${encodeURIComponent(shown.id)}`,
        Schema.Unknown,
      );
      return shown;
    },
  );

  const watch = <A>(read: Effect.Effect<A>) =>
    Stream.unwrap(
      Effect.gen(function* () {
        // Subscribed before the first read, so a change in between is not missed.
        const subscription = yield* PubSub.subscribe(changes);
        return Stream.concat(
          Stream.fromEffect(read),
          Stream.fromSubscription(subscription).pipe(Stream.mapEffect(() => read)),
        );
      }),
    );

  return VercelApp.of({
    connected: Effect.map(stored, Option.isSome),
    describe,
    subscribe: watch(describe),
    token: watch(
      Effect.map(
        stored,
        Option.map(({ token }) => Redacted.make(token)),
      ),
    ),
    connect,
    deployments,
    deployment,
    release,
  });
});

export const layer = Layer.effect(VercelApp, make);
