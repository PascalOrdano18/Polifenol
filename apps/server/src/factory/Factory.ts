// The factory as the graph shows it: what its files say, and what is at work in it now.
import {
  CommandId,
  factoryAgentTag,
  type FactoryEditError,
  type FactoryEditInput,
  type FactoryId,
  factoryMainEnvironment,
  type FactoryPlaceStatus,
  type FactoryReportedRun,
  type FactoryRun,
  type FactorySnapshot,
  FactoryStartError,
  type FactoryStartInput,
  type MemberId,
  MessageId,
  ProviderInstanceId,
  ThreadId,
} from "@t3tools/contracts";
import { randomUuidV4 } from "@t3tools/provider-core/server/randomUuid";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import { truncate } from "@t3tools/shared/String";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import * as ServerConfig from "../config.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ThreadMessageIntake from "../orchestration-v2/ThreadMessageIntake.ts";
import * as DocumentText from "../provider/DocumentText.ts";
import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as FactoryFiles from "./FactoryFiles.ts";
import * as FactoryPlaces from "./FactoryPlaces.ts";
import * as FactoryVercel from "./FactoryVercel.ts";
import { stringifyEntries } from "./factoryYaml.ts";
import * as threadRuns from "./threadRuns.ts";

const STATUS_HEADING =
  "What this place is doing, by run. Written by the server: edits are overwritten.";

/** What the factory's files say, what its agents are doing, and the ways to change both. */
export class Factory extends Context.Service<
  Factory,
  {
    /** The whole of it now, then again after each change. */
    readonly changes: Stream.Stream<FactorySnapshot>;
    readonly edit: (
      input: FactoryEditInput,
      author?: string,
    ) => Effect.Effect<void, FactoryEditError>;
    /** Start a chat with one of the agents, as its entry sets it up, on the member's own account. */
    readonly start: (
      input: FactoryStartInput,
      member: MemberId,
    ) => Effect.Effect<{ readonly thread: ThreadId }, FactoryStartError>;
  }
>()("t3/factory/Factory") {}

/** Where everything in a snapshot comes from: the files, this server's chats, the other places. */
export const snapshotOf = (
  files: FactoryFiles.FactoryFilesState,
  runs: ReadonlyMap<ThreadId, FactoryReportedRun>,
  places: ReadonlyMap<FactoryId, FactoryPlaces.FactoryPlace>,
): FactorySnapshot => {
  const { agents, environments } = files.definitions;
  const main = factoryMainEnvironment(files.definitions);
  const snapshot: {
    runs: Array<FactoryRun>;
    places: Record<FactoryId, FactoryPlaceStatus>;
  } = {
    runs: Array.from(runs.values(), (run) => ({ ...run, environment: main })),
    places: { [main]: { online: true } },
  };
  for (const [environment, { runs: reported, ...status }] of places) {
    if (!Object.hasOwn(environments, environment) || environment === main) continue;
    snapshot.places[environment] = status;
    for (const { agent, ...run } of reported) {
      // A computer speaks for the agents that run on it, not for those of other places.
      const own = agent !== undefined && agents[agent]?.runs_on === environment;
      snapshot.runs.push({ ...run, environment, ...(own ? { agent } : {}) });
    }
  }
  return { ...files, ...snapshot };
};

const make = Effect.gen(function* () {
  const files = yield* FactoryFiles.FactoryFiles;
  const config = yield* ServerConfig.ServerConfig;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const intakeContext = yield* Effect.context<
    | ThreadManagement.ThreadManagementService
    | ThreadLaunch.ThreadLaunchService
    | FileSystem.FileSystem
    | ServerConfig.ServerConfig
    | ServerSettings.ServerSettingsService
    | DocumentText.DocumentText
  >();
  const places = yield* FactoryPlaces.FactoryPlaces;
  const projects = yield* FactoryVercel.FactoryVercel;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const chats = yield* threadRuns.make;

  yield* forkParked(chats.follow);
  yield* forkParked(chats.find);

  const changes = Stream.zipLatestWith(
    Stream.zipLatest(files.changes, SubscriptionRef.changes(chats.runs)),
    Stream.zipLatest(places.changes, projects.changes),
    ([state, runs], [computers, onVercel]) =>
      snapshotOf(state, runs, new Map([...computers, ...onVercel])),
  );

  // Outside the factory's folder, so what is happening never shows up in its git history.
  const writeStatus = Effect.fn("Factory.writeStatus")(function* (
    written: Map<FactoryId, string>,
    { places: current, runs }: FactorySnapshot,
  ) {
    const fileOf = (environment: FactoryId) =>
      path.join(config.factoryStatusDir, `${environment}.yaml`);
    for (const environment of written.keys()) {
      if (Object.hasOwn(current, environment)) continue;
      yield* fileSystem.remove(fileOf(environment), { force: true });
      written.delete(environment);
    }
    for (const [environment, status] of Object.entries(current)) {
      const contents = stringifyEntries(STATUS_HEADING, {
        ...status,
        runs: Object.fromEntries(
          runs.flatMap(({ environment: place, id, ...run }) =>
            place === environment ? [[id, run]] : [],
          ),
        ),
      });
      if (written.get(environment) === contents) continue;
      yield* writeFileStringAtomically({
        filePath: fileOf(environment),
        contents,
      });
      written.set(environment, contents);
    }
  });
  yield* forkParked(
    Effect.gen(function* () {
      // What a place did before this start is not known to still be so.
      yield* fileSystem
        .remove(config.factoryStatusDir, { recursive: true, force: true })
        .pipe(threadRuns.warn("Clearing the factory's old status failed"));
      const written = new Map<FactoryId, string>();
      yield* Stream.runForEach(changes, (snapshot) =>
        writeStatus(written, snapshot).pipe(threadRuns.warn("Writing the factory's status failed")),
      );
    }),
  );

  const start = Effect.fn("Factory.start")(function* (input: FactoryStartInput, member: MemberId) {
    const { definitions } = yield* files.current;
    const agent = definitions.agents[input.agent];
    if (agent === undefined) {
      return yield* new FactoryStartError({ agent: input.agent, reason: "unknown_agent" });
    }
    const { provider, model, permissions } = agent;
    if (
      agent.runs_on !== factoryMainEnvironment(definitions) ||
      provider === undefined ||
      model === undefined ||
      permissions === undefined
    ) {
      return yield* new FactoryStartError({ agent: input.agent, reason: "runs_elsewhere" });
    }
    const newId = randomUuidV4;
    return yield* Effect.gen(function* () {
      const { threadId } = yield* ThreadMessageIntake.launchThread({
        commandId: CommandId.make(yield* newId),
        threadId: ThreadId.make(yield* newId),
        projectId: input.project,
        title: truncate(input.prompt),
        generateTitle: true,
        modelSelection: {
          instanceId: ProviderInstanceId.make(provider),
          model,
        },
        runtimeMode: permissions,
        interactionMode: "default",
        workspaceStrategy: { type: "root" },
        initialMessage: {
          messageId: MessageId.make(yield* newId),
          text: input.prompt,
          attachments: [],
        },
        createdBy: "user",
        creationSource: "web",
        senderMemberId: member,
      }).pipe(Effect.provide(intakeContext));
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
        (cause) =>
          new FactoryStartError({
            agent: input.agent,
            reason:
              cause._tag === "EnvironmentAuthorizationError" ? "other_account" : "launch_failed",
            cause,
          }),
      ),
    );
  });

  return Factory.of({ changes, edit: files.edit, start });
});

export const layer = Layer.effect(Factory, make);
