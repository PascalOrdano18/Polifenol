import {
  AgentDefinition,
  IntegrationError,
  ScheduledTaskId,
  ThreadId,
  type AgentDefinitionList,
  type AgentName,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";

const FILE_NAME = "agents.json";
const ORIGINS_NAME = "agent-thread-origins";
// A thread older than this many newer ones is treated as nobody's agent again.
const MAX_ORIGINS = 5_000;

const DefinitionsJson = Schema.fromJsonString(
  Schema.Struct({ agents: Schema.Array(AgentDefinition) }),
);
const decodeDefinitions = Schema.decodeEffect(DefinitionsJson);
const OriginsJson = Schema.fromJsonString(Schema.Array(Schema.Tuple([ThreadId, ScheduledTaskId])));
const decodeOrigins = Schema.decodeEffect(OriginsJson);
const encodeOrigins = Schema.encodeEffect(OriginsJson);

/**
 * The agents of this environment and what each may do. They live in one readable file, so the
 * whole set can be reviewed and versioned like any other configuration. A thread belongs to an
 * agent when one of the agent's tasks started it.
 */
export class AgentDefinitions extends Context.Service<
  AgentDefinitions,
  {
    readonly list: Effect.Effect<AgentDefinitionList>;
    readonly subscribe: Stream.Stream<AgentDefinitionList>;
    readonly save: (agent: AgentDefinition) => Effect.Effect<void, IntegrationError>;
    readonly remove: (name: AgentName) => Effect.Effect<void, IntegrationError>;
    /** Remembers which task started a thread, which is what ties the thread to an agent. */
    readonly recordOrigin: (threadId: ThreadId, taskId: ScheduledTaskId) => Effect.Effect<void>;
    /** The agent a thread runs as, or none for a thread no agent's task started. */
    readonly forThread: (threadId: ThreadId) => Effect.Effect<Option.Option<AgentDefinition>>;
  }
>()("t3/agents/AgentDefinitions") {}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const sql = yield* Effect.serviceOption(SqlClient.SqlClient);
  const changes = yield* PubSub.sliding<void>(1);
  const file = path.join(config.stateDir, FILE_NAME);

  // Read on every use: the file may be edited by hand or replaced from version control.
  const list = fs.readFileString(file).pipe(
    Effect.flatMap(decodeDefinitions),
    Effect.orElseSucceed((): AgentDefinitionList => ({ agents: [] })),
  );

  const write = (agents: ReadonlyArray<AgentDefinition>) =>
    fs
      .writeFileString(
        file,
        // Indented and sorted, so a change shows up as a small diff.
        `${JSON.stringify({ agents: agents.toSorted((a, b) => a.name.localeCompare(b.name)) }, null, 2)}\n`,
      )
      .pipe(
        Effect.mapError((cause) => new IntegrationError({ reason: "storage", cause })),
        Effect.andThen(PubSub.publish(changes, undefined)),
        Effect.asVoid,
      );

  const save = Effect.fn("AgentDefinitions.save")(function* (agent: AgentDefinition) {
    const { agents } = yield* list;
    // A task wakes one agent, so saving it here takes it from any other.
    const others = agents
      .filter((other) => other.name !== agent.name)
      .map((other) => ({
        ...other,
        tasks: other.tasks.filter((task) => !agent.tasks.includes(task)),
      }));
    yield* write([...others, agent]);
  });

  const remove = Effect.fn("AgentDefinitions.remove")(function* (name: AgentName) {
    const { agents } = yield* list;
    yield* write(agents.filter((agent) => agent.name !== name));
  });

  const origins = new Map<ThreadId, ScheduledTaskId>(
    yield* secrets.get(ORIGINS_NAME).pipe(
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.succeed([]),
          onSome: (bytes) => decodeOrigins(new TextDecoder().decode(bytes)),
        }),
      ),
      Effect.orElseSucceed(() => []),
    ),
  );

  const recordOrigin = Effect.fn("AgentDefinitions.recordOrigin")(function* (
    threadId: ThreadId,
    taskId: ScheduledTaskId,
  ) {
    if (origins.get(threadId) === taskId) return;
    origins.delete(threadId);
    origins.set(threadId, taskId);
    while (origins.size > MAX_ORIGINS) origins.delete(origins.keys().next().value!);
    yield* encodeOrigins([...origins]).pipe(
      Effect.flatMap((json) => secrets.set(ORIGINS_NAME, new TextEncoder().encode(json))),
      Effect.ignore,
    );
  });

  /**
   * The task that started a thread. The record made at launch can land a moment after the
   * thread's first session is prepared, so the thread's own messages, which name the task that
   * sent them, are the fallback.
   */
  const originOf = Effect.fnUntraced(function* (threadId: ThreadId) {
    const recorded = origins.get(threadId);
    if (recorded !== undefined || Option.isNone(sql)) return recorded;
    const rows = yield* sql.value<{ readonly task_id: string | null }>`
      SELECT json_extract(payload_json, '$.scheduledTaskId') AS task_id
      FROM orchestration_v2_projection_messages
      WHERE thread_id = ${threadId}
        AND json_extract(payload_json, '$.scheduledTaskId') IS NOT NULL
      LIMIT 1
    `.pipe(Effect.orElseSucceed(() => []));
    const found = rows[0]?.task_id;
    return found ? ScheduledTaskId.make(found) : undefined;
  });

  const forThread = Effect.fn("AgentDefinitions.forThread")(function* (threadId: ThreadId) {
    const taskId = yield* originOf(threadId);
    if (taskId === undefined) return Option.none<AgentDefinition>();
    const { agents } = yield* list;
    return Option.fromNullishOr(agents.find((agent) => agent.tasks.includes(taskId)));
  });

  return AgentDefinitions.of({
    list,
    subscribe: Stream.unwrap(
      Effect.gen(function* () {
        // Subscribed before the first read, so a change in between is not missed.
        const subscription = yield* PubSub.subscribe(changes);
        return Stream.concat(
          Stream.fromEffect(list),
          Stream.fromSubscription(subscription).pipe(Stream.mapEffect(() => list)),
        );
      }),
    ),
    save,
    remove,
    recordOrigin,
    forThread,
  });
});

export const layer = Layer.effect(AgentDefinitions, make);
