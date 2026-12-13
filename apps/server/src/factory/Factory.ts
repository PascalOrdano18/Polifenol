// The factory as the graph shows it: what its files say, and what its agents are doing now.
import {
  CommandId,
  factoryAgentOfTags,
  factoryAgentTag,
  type FactoryDefinitions,
  type FactoryEditError,
  type FactoryEditInput,
  type FactoryRun,
  type FactoryRunState,
  type FactorySnapshot,
  FactoryStartError,
  type FactoryStartInput,
  MessageId,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2ThreadShell,
  ProviderInstanceId,
  ThreadId,
} from "@t3tools/contracts";
import { randomUuidV4 } from "@t3tools/provider-core/server/randomUuid";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import { truncate } from "@t3tools/shared/String";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import * as ServerConfig from "../config.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import { forkParked } from "../serverActivation.ts";
import * as FactoryFiles from "./FactoryFiles.ts";
import { stringifyEntries } from "./factoryYaml.ts";

// A turn starting or ending moves several records at once.
const SETTLE = "200 millis";
const STATUS_HEADING =
  "What each chat of the factory is doing, by thread. Written by the server: edits are overwritten.";

/** What the factory's files say, what its agents are doing, and the ways to change both. */
export class Factory extends Context.Service<
  Factory,
  {
    /** The whole of it now, then again after each change. */
    readonly changes: Stream.Stream<FactorySnapshot>;
    readonly edit: (input: FactoryEditInput) => Effect.Effect<void, FactoryEditError>;
    /** Start a chat with one of the agents, as its entry sets it up. */
    readonly start: (
      input: FactoryStartInput,
    ) => Effect.Effect<{ readonly thread: ThreadId }, FactoryStartError>;
  }
>()("t3/factory/Factory") {}

/** The environment whose server is this one. */
const mainEnvironment = (definitions: FactoryDefinitions) =>
  Object.entries(definitions.environments).find(([, { main }]) => main === true)?.[0];

const stateOf = (shell: OrchestrationV2ThreadShell): FactoryRunState => {
  const request = shell.pendingRuntimeRequest;
  if (request !== null && request.blocking !== false) return "needs_you";
  switch (shell.activityRunStatus) {
    case "preparing":
    case "starting":
      return "starting";
    case "running":
      return "running";
    case "waiting":
      return "waiting";
  }
  if (shell.hasActionableProposedPlan) return "needs_you";
  return shell.status === "failed" ? "failed" : "idle";
};

const runOf = (shell: OrchestrationV2ThreadShell): FactoryRun | null => {
  const agent = factoryAgentOfTags(shell.tags);
  if (agent === null || shell.deletedAt !== null || shell.archivedAt !== null) return null;
  if (shell.settledAt !== null) return null;
  return {
    thread: shell.id,
    project: shell.projectId,
    agent,
    title: shell.title,
    state: stateOf(shell),
    updated_at: DateTime.formatIso(shell.updatedAt),
  };
};

// Streaming items cannot change what a chat is doing.
const movesRun = (event: OrchestrationV2DomainEvent) =>
  event.type.startsWith("thread.") ||
  event.type === "run.created" ||
  event.type === "run.updated" ||
  event.type === "runtime-request.updated" ||
  event.type === "plan.updated";
const tagsOf = (event: OrchestrationV2DomainEvent) =>
  event.type.startsWith("thread.") && "tags" in event.payload
    ? (event.payload.tags as ReadonlyArray<string> | undefined)
    : undefined;

const make = Effect.gen(function* () {
  const files = yield* FactoryFiles.FactoryFiles;
  const config = yield* ServerConfig.ServerConfig;
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const launches = yield* ThreadLaunch.ThreadLaunchService;
  const path = yield* Path.Path;
  const runs = yield* SubscriptionRef.make<ReadonlyMap<ThreadId, FactoryRun>>(new Map());
  const lock = yield* Semaphore.make(1);
  /** Chats that may have moved since they were last read. */
  const moved = new Set<ThreadId>();

  const refresh = Effect.fn("Factory.refresh")(function* () {
    const threadIds = [...moved];
    if (threadIds.length === 0) return;
    moved.clear();
    const snapshot = yield* threads.getShellSnapshot({ location: "active", threadIds });
    const before = yield* SubscriptionRef.get(runs);
    const after = new Map(before);
    for (const threadId of threadIds) after.delete(threadId);
    for (const shell of snapshot.threads) {
      const run = runOf(shell);
      if (run !== null) after.set(shell.id, run);
    }
    if (!Equal.equals(before, after)) yield* SubscriptionRef.set(runs, after);
  }, lock.withPermits(1));

  const warn =
    (message: string) =>
    <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      Effect.catchCause(effect, (cause) => Effect.logWarning(message, Cause.pretty(cause)));

  yield* forkParked(
    orchestrator.streamDomainEvents.pipe(
      Stream.filterEffect((event) =>
        Effect.map(SubscriptionRef.get(runs), (known) => {
          if (!movesRun(event)) return false;
          if (!known.has(event.threadId) && factoryAgentOfTags(tagsOf(event)) === null) {
            return false;
          }
          moved.add(event.threadId);
          return true;
        }),
      ),
      Stream.debounce(SETTLE),
      Stream.runForEach(() => refresh().pipe(warn("Reading what the factory's agents do failed"))),
    ),
  );
  // A factory without agents has no chats to look for, and reading every chat is not free.
  yield* forkParked(
    files.changes.pipe(
      Stream.filter(({ definitions }) => Object.keys(definitions.agents).length > 0),
      Stream.take(1),
      Stream.runForEach(() =>
        threads.getShellSnapshot({ location: "active", unsettledOnly: true }).pipe(
          Effect.tap(({ threads: shells }) =>
            Effect.sync(() => {
              for (const shell of shells) if (runOf(shell) !== null) moved.add(shell.id);
            }),
          ),
          Effect.andThen(refresh()),
          warn("Looking for the factory's chats failed"),
        ),
      ),
    ),
  );

  // Outside the factory's folder, so what is happening never shows up in its git history.
  const writeStatus = Effect.fn("Factory.writeStatus")(function* (
    environment: string,
    current: ReadonlyMap<ThreadId, FactoryRun>,
  ) {
    const entries = Object.fromEntries(
      [...current.values()].map(({ thread, ...run }) => [thread, run]),
    );
    yield* writeFileStringAtomically({
      filePath: path.join(config.factoryStatusDir, `${environment}.yaml`),
      contents: stringifyEntries(STATUS_HEADING, entries),
    });
  });
  yield* forkParked(
    files.changes.pipe(
      Stream.map(({ definitions }) => mainEnvironment(definitions)),
      Stream.changes,
      Stream.switchMap((environment) =>
        environment === undefined
          ? Stream.empty
          : SubscriptionRef.changes(runs).pipe(
              Stream.map((current) => [environment, current] as const),
            ),
      ),
      Stream.runForEach(([environment, current]) =>
        writeStatus(environment, current).pipe(warn("Writing the factory's status failed")),
      ),
    ),
  );

  const start = Effect.fn("Factory.start")(function* (input: FactoryStartInput) {
    const { definitions } = yield* files.current;
    const agent = definitions.agents[input.agent];
    if (agent === undefined) {
      return yield* new FactoryStartError({ agent: input.agent, reason: "unknown_agent" });
    }
    if (agent.runs_on !== mainEnvironment(definitions)) {
      return yield* new FactoryStartError({ agent: input.agent, reason: "runs_elsewhere" });
    }
    const newId = randomUuidV4;
    return yield* Effect.gen(function* () {
      const { threadId } = yield* launches.launch({
        commandId: CommandId.make(yield* newId),
        threadId: ThreadId.make(yield* newId),
        projectId: input.project,
        title: truncate(input.prompt),
        generateTitle: true,
        modelSelection: {
          instanceId: ProviderInstanceId.make(agent.provider),
          model: agent.model,
        },
        runtimeMode: agent.permissions,
        interactionMode: "default",
        workspaceStrategy: { type: "root" },
        initialMessage: {
          messageId: MessageId.make(yield* newId),
          text: input.prompt,
          attachments: [],
        },
        createdBy: "user",
        creationSource: "web",
      });
      yield* threads.dispatch({
        type: "thread.tag.set",
        commandId: CommandId.make(yield* newId),
        threadId,
        tag: factoryAgentTag(input.agent),
        tagged: true,
      });
      return { thread: threadId };
    }).pipe(
      Effect.mapError(
        (cause) => new FactoryStartError({ agent: input.agent, reason: "launch_failed", cause }),
      ),
    );
  });

  return Factory.of({
    changes: Stream.zipLatestWith(
      files.changes,
      SubscriptionRef.changes(runs),
      (state, current) => ({
        ...state,
        runs: [...current.values()],
      }),
    ),
    edit: files.edit,
    start,
  });
});

export const layer = Layer.effect(Factory, make).pipe(Layer.provide(FactoryFiles.layer));
