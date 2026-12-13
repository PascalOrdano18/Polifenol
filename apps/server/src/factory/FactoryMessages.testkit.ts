import type { FactoryReportedRun, OrchestrationV2LinkedSender } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";
import { liveThreadShell } from "../mcp/McpToolAccess.testkit.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import { Factory, snapshotOf } from "./Factory.ts";
import * as FactoryFiles from "./FactoryFiles.ts";
import * as FactoryMessages from "./FactoryMessages.ts";
import * as FactoryPlaces from "./FactoryPlaces.ts";

/** A server whose chats take messages into `sent`, with `own` on its graph. */
export const serverWith = Effect.fnUntraced(function* (
  own: ReadonlyArray<FactoryReportedRun>,
  /** Who sent each of the last messages in its chats; undefined is a person. */
  senders: ReadonlyArray<OrchestrationV2LinkedSender | undefined> = [],
) {
  const sent = yield* Queue.unbounded<ThreadManagement.ThreadManagementSendInput>();
  const home = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped();
  const layerFactory = Layer.effect(
    Factory,
    Effect.gen(function* () {
      const files = yield* FactoryFiles.FactoryFiles;
      const places = yield* FactoryPlaces.FactoryPlaces;
      const runs = new Map(own.map((run) => [run.thread!, run]));
      return Factory.of({
        changes: Stream.zipLatestWith(files.changes, places.changes, (state, computers) =>
          snapshotOf(state, runs, computers),
        ),
        edit: files.edit,
        start: () => Effect.die("unused"),
      });
    }),
  );
  return {
    sent,
    layer: FactoryMessages.layer.pipe(
      Layer.provideMerge(layerFactory),
      Layer.provideMerge(FactoryPlaces.layer),
      Layer.provideMerge(FactoryFiles.layer),
      Layer.provide(ServerConfig.layerTest(home, home)),
      Layer.provide(VcsProcess.layer),
      Layer.provide(Layer.mock(ProjectService.ProjectService)({})),
      Layer.provide(
        Layer.mock(ThreadManagement.ThreadManagementService)({
          getThreadShell: (threadId) => Effect.succeed(liveThreadShell(threadId, {})),
          getThreadRecords: () =>
            Effect.succeed({
              messages: senders.map((linkedSender) => ({ linkedSender })),
            } as never),
          sendToThread: (input) => Queue.offer(sent, input).pipe(Effect.as({} as never)),
        }),
      ),
    ),
  };
});
