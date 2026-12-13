// The chats of this server as runs of the factory: the ones people see, and what each is doing.
import {
  type FactoryReportedRun,
  type FactoryRunState,
  factoryAgentOfTags,
  isListedThreadLineage,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2ThreadShell,
  type ThreadId,
} from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";

// A turn starting or ending moves several records at once.
const SETTLE = "200 millis";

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

/** Whether people see the chat among the open ones: not a subagent's, and not settled. */
const isOpen = (shell: OrchestrationV2ThreadShell) =>
  isListedThreadLineage(shell.lineage) &&
  shell.deletedAt === null &&
  shell.archivedAt === null &&
  shell.settledAt === null;

const runOf = (shell: OrchestrationV2ThreadShell): FactoryReportedRun => {
  const agent = factoryAgentOfTags(shell.tags);
  return {
    id: shell.id,
    ...(agent === null ? {} : { agent }),
    thread: shell.id,
    project: shell.projectId,
    provider: shell.modelSelection.instanceId,
    model: shell.modelSelection.model,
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

/** Log a failure of background work instead of ending it. */
export const warn =
  (message: string) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.catchCause(effect, (cause) => Effect.logWarning(message, Cause.pretty(cause)));

export const make = Effect.gen(function* () {
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const runs = yield* SubscriptionRef.make<ReadonlyMap<ThreadId, FactoryReportedRun>>(new Map());
  const lock = yield* Semaphore.make(1);
  /** Chats that may have moved since they were last read. */
  const moved = new Set<ThreadId>();

  const refresh = Effect.fn("threadRuns.refresh")(function* () {
    const threadIds = [...moved];
    if (threadIds.length === 0) return;
    moved.clear();
    const snapshot = yield* threads.getShellSnapshot({ location: "active", threadIds });
    const before = yield* SubscriptionRef.get(runs);
    const after = new Map(before);
    for (const threadId of threadIds) after.delete(threadId);
    for (const shell of snapshot.threads) if (isOpen(shell)) after.set(shell.id, runOf(shell));
    if (!Equal.equals(before, after)) yield* SubscriptionRef.set(runs, after);
  }, lock.withPermits(1));

  /** Keeps `runs` current for as long as it runs. */
  const follow = orchestrator.streamDomainEvents.pipe(
    Stream.filter(movesRun),
    Stream.tap((event) => Effect.sync(() => moved.add(event.threadId))),
    Stream.debounce(SETTLE),
    Stream.runForEach(() => refresh().pipe(warn("Reading what this server's chats do failed"))),
  );

  /** Finds the chats that are there already. */
  const find = threads.getShellSnapshot({ location: "active", unsettledOnly: true }).pipe(
    Effect.tap(({ threads: shells }) =>
      Effect.sync(() => {
        for (const shell of shells) if (isOpen(shell)) moved.add(shell.id);
      }),
    ),
    Effect.andThen(refresh()),
    warn("Looking for this server's chats failed"),
  );

  return { runs, follow, find };
});
