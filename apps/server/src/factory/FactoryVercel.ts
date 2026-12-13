// Follows the Vercel projects that are places of the factory, with the token of the server's Vercel
// connection. Nothing is installed in them: a workflow is found by its runs, and becomes an agent
// the first time one is seen.
import {
  type FactoryAgent,
  type FactoryChange,
  type FactoryDefinitions,
  type FactoryId,
  type FactoryPlaceStatus,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { HttpClient } from "effect/http";

import * as VercelApp from "../integrations/VercelApp.ts";
import { forkParked } from "../serverActivation.ts";
import * as FactoryFiles from "./FactoryFiles.ts";
import { type FactoryPlace, freeId, idFrom } from "./FactoryPlaces.ts";
import * as threadRuns from "./threadRuns.ts";
import * as vercelRuns from "./vercelRuns.ts";

const INTERVAL = Duration.seconds(10);
/** What a person has to put right, or Vercel itself, is not asked about as often. */
const PROBLEM_INTERVAL = Duration.minutes(1);
/** How many reads in a row may fail before a project counts as offline. */
const MAX_MISSED = 3;

interface FollowedPlace {
  readonly status: FactoryPlaceStatus;
  readonly runs: vercelRuns.KnownRuns;
}
const NO_RUNS: vercelRuns.KnownRuns = new Map();

export class FactoryVercel extends Context.Service<
  FactoryVercel,
  {
    /** The Vercel places and what runs on them, then again each time that changes. */
    readonly changes: Stream.Stream<ReadonlyMap<FactoryId, FactoryPlace>>;
  }
>()("t3/factory/FactoryVercel") {}

const projectsIn = ({
  environments,
}: FactoryDefinitions): Record<FactoryId, vercelRuns.VercelProject> =>
  Object.fromEntries(
    Object.entries(environments).flatMap(
      ([id, { type, vercel_team: team, vercel_project: project }]) =>
        type === "vercel" && team !== undefined && project !== undefined
          ? [[id, { team, project }]]
          : [],
    ),
  );

/** The agent a workflow is. One that gives the whole name comes before one with just the function. */
const agentOf = (
  { agents }: FactoryDefinitions,
  environment: FactoryId,
  workflow: string,
): FactoryId | undefined => {
  const own = Object.entries(agents).filter(([, { runs_on }]) => runs_on === environment);
  const named = (name: string) => own.find(([, agent]) => agent.workflow === name)?.[0];
  return named(workflow) ?? named(vercelRuns.functionOf(workflow));
};

/** The runs of a place, each with the agent its workflow is. */
const placeFrom = (
  definitions: FactoryDefinitions,
  environment: FactoryId,
  { status, runs }: FollowedPlace,
): FactoryPlace => ({
  ...status,
  runs: Array.from(runs.values(), (known) => {
    const agent = agentOf(definitions, environment, vercelRuns.workflowOf(known));
    const run = vercelRuns.toFactoryRun(known);
    return agent === undefined ? run : { ...run, agent };
  }),
});

/** `Daily report` of `dailyReport`. */
const nameFrom = (workflow: string) => {
  const words = vercelRuns
    .functionOf(workflow)
    .replace(/([a-z0-9])([A-Z])/gu, "$1 $2")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .toLowerCase();
  return words.slice(0, 1).toUpperCase() + words.slice(1);
};

/** What puts the workflows that were not seen before in the files, or null when there are none. */
const additionsTo = (
  definitions: FactoryDefinitions,
  environment: FactoryId,
  runs: vercelRuns.KnownRuns,
): ReadonlyArray<FactoryChange> | null => {
  const before = definitions.environments[environment];
  if (before?.owner === undefined) return null;
  const { owner, workflows = [] } = before;
  const found = [...new Set(Array.from(runs.values(), vercelRuns.workflowOf))]
    .filter((workflow) => vercelRuns.isInCode(workflow) && !workflows.includes(workflow))
    .toSorted();
  if (found.length === 0) return null;
  const agents: Record<FactoryId, FactoryAgent> = {};
  for (const workflow of found) {
    if (agentOf(definitions, environment, workflow) !== undefined) continue;
    const name = nameFrom(workflow);
    const id = freeId(idFrom(name, "workflow"), { ...definitions.agents, ...agents });
    agents[id] = { name, owner, runs_on: environment, workflow };
  }
  return [
    {
      kind: "environments",
      id: environment,
      before,
      after: { ...before, workflows: [...workflows, ...found] },
    },
    ...Object.entries(agents).map(([id, after]): FactoryChange => ({
      kind: "agents",
      id,
      before: null,
      after,
    })),
  ];
};

const make = Effect.gen(function* () {
  const files = yield* FactoryFiles.FactoryFiles;
  const vercel = yield* VercelApp.VercelApp;
  const httpClient = yield* HttpClient.HttpClient;
  const followed = yield* SubscriptionRef.make<ReadonlyMap<FactoryId, FollowedPlace>>(new Map());

  const put = Effect.fnUntraced(function* (environment: FactoryId, place: FollowedPlace) {
    const before = yield* SubscriptionRef.get(followed);
    if (Equal.equals(before.get(environment), place)) return;
    yield* SubscriptionRef.set(followed, new Map(before).set(environment, place));
  });

  const addNew = Effect.fnUntraced(function* (environment: FactoryId, runs: vercelRuns.KnownRuns) {
    const { definitions, problems } = yield* files.current;
    const changes = problems.length > 0 ? null : additionsTo(definitions, environment, runs);
    if (changes === null) return;
    const place = definitions.environments[environment]?.name ?? environment;
    yield* files
      .edit({ changes, summary: `Add the workflows of ${place}` })
      .pipe(threadRuns.warn("Adding the workflows of a Vercel project failed"));
  });

  // Runs for as long as the place is followed: a span around it would never end.
  const follow = Effect.fnUntraced(function* (
    environment: FactoryId,
    project: vercelRuns.VercelProject,
    token: Option.Option<Redacted.Redacted>,
  ) {
    if (Option.isNone(token)) {
      return yield* put(environment, {
        status: { online: false, problem: "not_connected" },
        runs: NO_RUNS,
      });
    }
    let runs = NO_RUNS;
    let heard: { readonly last_seen?: string } = {};
    let missed = 0;
    return yield* Effect.gen(function* () {
      const answer = yield* Effect.result(vercelRuns.read(project, token.value, runs));
      if (Result.isSuccess(answer)) {
        runs = answer.success;
        heard = { last_seen: DateTime.formatIso(yield* DateTime.now) };
        missed = 0;
        // First, so that no run shows up without the agent it is about to get.
        yield* addNew(environment, runs);
        yield* put(environment, { status: { online: true }, runs });
        return yield* Effect.sleep(INTERVAL);
      }
      const { problem, message, cause } = answer.failure;
      missed += 1;
      if (problem === "unreachable" && heard.last_seen !== undefined && missed < MAX_MISSED) {
        return yield* Effect.sleep(INTERVAL);
      }
      yield* Effect.logWarning(message, { environment, cause });
      yield* put(environment, { status: { online: false, problem, ...heard }, runs: NO_RUNS });
      return yield* Effect.sleep(PROBLEM_INTERVAL);
    }).pipe(Effect.provideService(HttpClient.HttpClient, httpClient), Effect.forever);
  });

  const projects = files.changes.pipe(
    Stream.map(({ definitions }) => projectsIn(definitions)),
    Stream.changes,
  );
  yield* forkParked(
    Stream.zipLatest(projects, vercel.token).pipe(
      Stream.switchMap(([wanted, token]) =>
        Stream.fromEffectDrain(
          SubscriptionRef.set(followed, new Map()).pipe(
            Effect.andThen(
              Effect.forEach(
                Object.entries(wanted),
                ([id, project]) => follow(id, project, token),
                { concurrency: "unbounded", discard: true },
              ),
            ),
          ),
        ),
      ),
      Stream.runDrain,
      threadRuns.warn("Following the factory's Vercel projects stopped"),
    ),
  );

  const changes = Stream.zipLatestWith(
    files.changes,
    SubscriptionRef.changes(followed),
    ({ definitions }, places): ReadonlyMap<FactoryId, FactoryPlace> =>
      new Map(Array.from(places, ([id, place]) => [id, placeFrom(definitions, id, place)])),
  ).pipe(Stream.changes);

  return FactoryVercel.of({ changes });
});

export const layer = Layer.effect(FactoryVercel, make);
