// What the workflows of a Vercel project are doing. These are the requests that Vercel's own
// package for reading runs makes (`@workflow/world-vercel`): it documents the package and not the
// requests, so an answer that is not understood counts as Vercel not being reachable.
import {
  FACTORY_REPORT_MAX_RUNS,
  type FactoryPlaceProblem,
  type FactoryReportedRun,
  type FactoryRunState,
} from "@t3tools/contracts";
import { routineSpan } from "@t3tools/shared/observability";
import * as Effect from "effect/Effect";
import type * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

const API = "https://api.vercel.com/v1/workflow/v2/analytics";
const TIMEOUT = "15 seconds";
const PAGE_SIZE = 100;
/** How far back the first look goes. What is open further back than this is not found. */
const MAX_PAGES = 5;
const CONCURRENCY = 5;

export interface VercelProject {
  readonly team: string;
  readonly project: string;
}

export class VercelReadError extends Schema.TaggedError<VercelReadError>()("VercelReadError", {
  problem: Schema.Literals(["token_refused", "not_found", "unreachable"]),
  cause: Schema.optionalKey(Schema.Defect()),
}) {
  override get message(): string {
    return `Vercel could not be read: ${this.problem satisfies FactoryPlaceProblem}.`;
  }
}

const isVercelReadError = Schema.is(VercelReadError);

const WorkflowRun = Schema.Struct({
  runId: Schema.String,
  status: Schema.String,
  workflowName: Schema.String,
  attributes: Schema.Record(Schema.String, Schema.String),
  createdAt: Schema.String,
  /** When its newest event happened. */
  updatedAt: Schema.String,
});
type WorkflowRun = typeof WorkflowRun.Type;

const WorkflowEvent = Schema.Struct({
  eventType: Schema.String,
  /** The step, hook or wait it is about. */
  correlationId: Schema.NullOr(Schema.String),
  isSystem: Schema.NullOr(Schema.Boolean),
  createdAt: Schema.String,
});
type WorkflowEvent = typeof WorkflowEvent.Type;

const pageOf = <S extends Schema.Top>(item: S) =>
  Schema.Struct({ data: Schema.Array(item), cursor: Schema.NullOr(Schema.String) });
const RunPage = pageOf(WorkflowRun);
const EventPage = pageOf(WorkflowEvent);

/** A run as it was last read. */
export interface KnownRun {
  readonly run: WorkflowRun;
  readonly state: FactoryRunState;
  /** The newest event `state` is based on. Events can trail the run they belong to. */
  readonly through: string | null;
}
export type KnownRuns = ReadonlyMap<string, KnownRun>;

const isOpen = ({ status }: WorkflowRun) => status === "pending" || status === "running";

/** What a running workflow is doing, from its newest events, the newest first. */
const stateFrom = (
  events: ReadonlyArray<WorkflowEvent>,
  { isWhole, needsSomeone }: { readonly isWhole: boolean; readonly needsSomeone: boolean },
): FactoryRunState => {
  const latest = new Map<string, WorkflowEvent>();
  for (const event of events) {
    const { correlationId } = event;
    if (correlationId !== null && !latest.has(correlationId)) latest.set(correlationId, event);
  }
  const open = [...latest.values()];
  const has = (...types: ReadonlyArray<string>) =>
    open.some(({ eventType }) => types.includes(eventType));
  const asked = needsSomeone ? "needs_you" : "waiting";
  if (has("step_created", "step_started")) return "running";
  // Vercel uses hooks of its own, such as to wait for another workflow.
  if (open.some((event) => event.eventType === "hook_created" && event.isSystem !== true)) {
    return asked;
  }
  if (has("wait_created", "hook_created", "step_retrying")) return "waiting";
  // A hook can be answered again and again, as by the messages of a chat.
  if (has("hook_received")) return asked;
  // Between two steps, or held by something that began before the events read here.
  return isWhole ? "running" : "waiting";
};

const makeGet = (
  httpClient: HttpClient.HttpClient,
  project: VercelProject,
  token: Redacted.Redacted,
) =>
  Effect.fn("vercelRuns.get", { attributes: routineSpan })(
    function* <A>(
      schema: Schema.Codec<A, unknown>,
      path: string,
      params: Readonly<Record<string, string>> = {},
    ) {
      const response = yield* HttpClientRequest.get(`${API}${path}`).pipe(
        HttpClientRequest.setUrlParams(params),
        HttpClientRequest.bearerToken(token),
        HttpClientRequest.setHeaders({
          accept: "application/json",
          "x-vercel-environment": "production",
          "x-vercel-project-id": project.project,
          "x-vercel-team-id": project.team,
        }),
        httpClient.execute,
      );
      if (response.status === 401 || response.status === 403) {
        return yield* new VercelReadError({ problem: "token_refused" });
      }
      // Vercel asks for payment for a run from further back than the team's plan shows.
      if (response.status === 404 || response.status === 402) {
        return yield* new VercelReadError({ problem: "not_found" });
      }
      const read = HttpClientResponse.schemaBodyJson(schema);
      return yield* read(yield* HttpClientResponse.filterStatusOk(response));
    },
    Effect.timeout(TIMEOUT),
    Effect.mapError((cause) =>
      isVercelReadError(cause) ? cause : new VercelReadError({ problem: "unreachable", cause }),
    ),
    Effect.provideService(HttpClient.TracerPropagationEnabled, false),
  );

/** What the project does now, given what was known of it before. */
export const read = Effect.fn("vercelRuns.read", { attributes: routineSpan })(function* (
  project: VercelProject,
  token: Redacted.Redacted,
  known: KnownRuns,
): Effect.fn.Return<KnownRuns, VercelReadError, HttpClient.HttpClient> {
  const get = makeGet(yield* HttpClient.HttpClient, project, token);
  // A project whose runs could just be listed exists, so it is the run that is gone.
  const unlessGone = <A>(effect: Effect.Effect<A, VercelReadError>) =>
    effect.pipe(
      Effect.catchIf(
        ({ problem }) => problem === "not_found",
        () => Effect.succeed(null),
      ),
    );

  const runs = new Map<string, WorkflowRun>();
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const listed: typeof RunPage.Type = yield* get(RunPage, "/runs", {
      limit: String(PAGE_SIZE),
      sortOrder: "desc",
      ...(cursor === null ? {} : { cursor }),
    });
    for (const run of listed.data) runs.set(run.runId, run);
    cursor = listed.cursor;
    // The newest come first, so what is older than a known run was seen before.
    if (cursor === null || listed.data.some(({ runId }) => known.has(runId))) break;
  }
  const unlisted = [...known.values()].filter(({ run }) => !runs.has(run.runId));
  const refreshed = yield* Effect.forEach(
    unlisted,
    ({ run }) =>
      isOpen(run)
        ? unlessGone(get(WorkflowRun, `/runs/${encodeURIComponent(run.runId)}`))
        : Effect.succeed(run),
    { concurrency: CONCURRENCY },
  );
  for (const run of refreshed) if (run !== null) runs.set(run.runId, run);

  // Of a workflow's runs that ended, only the last one says something about it now.
  const ended = new Set<string>();
  const shown = [...runs.values()]
    .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))
    .filter((run) => {
      if (isOpen(run)) return true;
      if (ended.has(run.workflowName)) return false;
      ended.add(run.workflowName);
      return true;
    })
    .slice(0, FACTORY_REPORT_MAX_RUNS);

  const follow = Effect.fnUntraced(function* (
    run: WorkflowRun,
  ): Effect.fn.Return<KnownRun, VercelReadError> {
    if (run.status === "failed") return { run, state: "failed", through: null };
    if (run.status === "pending") return { run, state: "starting", through: null };
    if (!isOpen(run)) return { run, state: "idle", through: null };
    const before = known.get(run.runId);
    if (before?.through === run.updatedAt) return { ...before, run };
    const events = yield* unlessGone(
      get(EventPage, `/runs/${encodeURIComponent(run.runId)}/events`, {
        limit: String(PAGE_SIZE),
        sortOrder: "desc",
      }),
    );
    const state = stateFrom(events?.data ?? [], {
      isWhole: events?.cursor == null,
      needsSomeone: (run.attributes.needs ?? "") !== "",
    });
    return { run, state, through: events?.data[0]?.createdAt ?? null };
  });
  const followed = yield* Effect.forEach(shown, follow, { concurrency: CONCURRENCY });
  return new Map(followed.map((item) => [item.run.runId, item]));
});

/**
 * The workflow a run is of, as `workflow//./workflows/release//release`. One from a package also
 * says which version of it, which is left out so that a new version is not another workflow.
 */
export const workflowOf = ({ run }: KnownRun) =>
  run.workflowName.replace(/(?<=[^/])@[^/@]+(?=\/\/)/u, "");

/** Vercel gives a workflow made up while the project runs a name with the hash of its code. */
export const isInCode = (workflow: string) =>
  workflow.startsWith("workflow//") && !workflow.startsWith("workflow//dynamic/");

/** Its function: `release` of `workflow//./workflows/release//release`. */
export const functionOf = (workflow: string) => {
  const [, module = "", ...name] = workflow.split("//");
  const last = (path: string) => path.split("/").at(-1) ?? "";
  const called = last(name.join("//"));
  // Vercel calls a default export by its file.
  return (called === "default" ? last(module) : called) || workflow;
};

// Vercel writes a time as 2026-12-13 18:23:41.762, in UTC.
const isoFrom = (time: string) =>
  /(?:Z|[+-]\d{2}:?\d{2})$/u.test(time) ? time : `${time.replace(" ", "T")}Z`;

export const toFactoryRun = (known: KnownRun): FactoryReportedRun => ({
  id: known.run.runId,
  title: known.run.attributes.title || functionOf(workflowOf(known)),
  state: known.state,
  updated_at: isoFrom(known.run.updatedAt),
});
