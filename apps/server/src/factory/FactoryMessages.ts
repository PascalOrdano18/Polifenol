// Messages between sessions on different computers. A computer that reports to the factory's server
// can reach it, but not the other way round, so that server keeps each message until the computer
// it is for asks for its mail, which every computer does all the time.
import {
  CommandId,
  EnvironmentId,
  FACTORY_MESSAGES_BATCH,
  FACTORY_MESSAGES_COLLECT_ROUTE,
  FACTORY_MESSAGES_SEND_ROUTE,
  FACTORY_SESSIONS_MAX,
  FACTORY_SESSIONS_ROUTE,
  type FactoryCollectInput,
  FactoryMail,
  type FactoryMailItem,
  type FactoryMailOutcome,
  type FactoryMessage,
  type FactoryMessageDelivery,
  FactoryMessageError,
  FactoryMessageRefused,
  FactoryMessageSent,
  factoryMainEnvironment,
  type FactorySession,
  type FactorySessionRef,
  FactorySessions,
  isListedThreadLineage,
  MessageId,
  startsWithCommand,
  ThreadId,
} from "@t3tools/contracts";
import { randomUuidV4 } from "@t3tools/provider-core/server/randomUuid";
import { truncate } from "@t3tools/shared/String";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import { HttpClientResponse } from "effect/http";

import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as Factory from "./Factory.ts";
import * as FactoryFiles from "./FactoryFiles.ts";
import * as factoryLink from "./factoryLink.ts";
import { warn } from "./threadRuns.ts";

/** How long a computer's question for mail stays open. Proxies cut quiet requests after a minute. */
const COLLECT_WAIT = Duration.seconds(25);
const COLLECT_TIMEOUT = Duration.seconds(40);
const COLLECT_RETRY = Duration.seconds(10);
/** A message nobody picked up goes back to who sent it. */
const HELD_FOR = Duration.hours(24);
/** How long who wrote to whom is remembered, which is what lets a reply in. */
const REPLIES_FOR = Duration.days(30);
const TIDY_INTERVAL = Duration.minutes(10);
const MAX_WAITING = 200;
/** Messages in a row from other sessions, with no person in between, before a session stops. */
const MAX_UNATTENDED = 10;

export class FactoryMessages extends Context.Service<
  FactoryMessages,
  {
    /** Whether sessions here share a graph with other computers. Read on every `/mcp` request. */
    readonly connected: Effect.Effect<boolean>;
    /** The sessions on the graph this computer is on, newest first. */
    readonly sessions: (query?: string) => Effect.Effect<FactorySessions, FactoryMessageError>;
    /** Sends a message from a session here to one on another computer. */
    readonly send: (input: {
      readonly from: { readonly threadId: ThreadId; readonly title: string };
      readonly to: FactorySessionRef;
      readonly text: string;
    }) => Effect.Effect<FactoryMessageDelivery, FactoryMessageError>;
    /** As the factory's server: the sessions on its graph, for one of its computers. */
    readonly sessionsFor: (
      computer: EnvironmentId,
      query?: string,
    ) => Effect.Effect<FactorySessions, FactoryMessageError>;
    /** As the factory's server: delivers a message here, or keeps it for the computer it is for. */
    readonly passOn: (
      message: FactoryMessage,
    ) => Effect.Effect<FactoryMessageDelivery, FactoryMessageError>;
    /** As the factory's server: hands a computer its mail, waiting a while for some to arrive. */
    readonly collect: (
      input: FactoryCollectInput,
    ) => Effect.Effect<ReadonlyArray<FactoryMailItem>, FactoryMessageError>;
  }
>()("t3/factory/FactoryMessages") {}

interface MessageRow {
  readonly id: string;
  readonly kind: FactoryMailItem["kind"];
  readonly from_environment: string;
  readonly from_thread: string;
  readonly from_title: string;
  readonly to_environment: string;
  readonly to_thread: string;
  readonly text: string;
}
const toItem = (row: MessageRow): FactoryMailItem => ({
  id: row.id,
  kind: row.kind,
  from: {
    environmentId: EnvironmentId.make(row.from_environment),
    threadId: ThreadId.make(row.from_thread),
    title: row.from_title,
  },
  to: {
    environmentId: EnvironmentId.make(row.to_environment),
    threadId: ThreadId.make(row.to_thread),
  },
  text: row.text,
});

const decodeRefusal = Schema.decodeUnknownOption(FactoryMessageRefused);
const failed = (cause: unknown) => new FactoryMessageError({ reason: "failed", cause });

/** Stops two sessions that would keep answering each other with nobody looking. */
export const assertAttended = Effect.fn("FactoryMessages.assertAttended")(function* (
  threads: ThreadManagement.ThreadManagementService["Service"],
  threadId: ThreadId,
) {
  const { messages } = yield* threads
    .getThreadRecords(threadId, ["messages"], {
      messageRoles: ["user"],
      recentMessageLimit: MAX_UNATTENDED,
    })
    .pipe(Effect.mapError(failed));
  if (
    messages.length >= MAX_UNATTENDED &&
    messages.slice(-MAX_UNATTENDED).every(({ linkedSender }) => linkedSender !== undefined)
  ) {
    return yield* new FactoryMessageError({ reason: "unattended" });
  }
});

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const settings = yield* ServerSettings.ServerSettingsService;
  const serverEnvironment = yield* ServerEnvironment.ServerEnvironment;
  const factory = yield* Factory.Factory;
  const files = yield* FactoryFiles.FactoryFiles;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const projects = yield* ProjectService.ProjectService;
  const post = yield* factoryLink.makePost;
  const here = yield* serverEnvironment.getEnvironmentId;
  /** Names each computer that new mail came in for. */
  const arrivals = yield* PubSub.sliding<EnvironmentId>(256);

  const getSettings = settings.getSettings.pipe(Effect.mapError(failed));

  const store = Effect.fn("FactoryMessages.store")(function* (
    { id, kind, from, to, text }: FactoryMailItem,
    waiting: boolean,
  ) {
    const now = DateTime.formatIso(yield* DateTime.now);
    yield* sql`
      INSERT OR IGNORE INTO factory_messages (
        id, kind, from_environment, from_thread, from_title, to_environment, to_thread,
        text, sent_at, waiting
      ) VALUES (
        ${id}, ${kind}, ${from.environmentId}, ${from.threadId}, ${from.title},
        ${to.environmentId}, ${to.threadId}, ${waiting ? text : ""}, ${now}, ${waiting ? 1 : 0}
      )
    `;
    if (waiting) yield* PubSub.publish(arrivals, to.environmentId);
  }, Effect.mapError(failed));

  /** Whether one session wrote to the other before, so that a message back is a reply. */
  const hasWritten = (from: FactorySessionRef, to: FactorySessionRef) =>
    sql<{ readonly written: number }>`
      SELECT EXISTS (
        SELECT 1 FROM factory_messages
        WHERE kind = 'message'
          AND from_environment = ${from.environmentId} AND from_thread = ${from.threadId}
          AND to_environment = ${to.environmentId} AND to_thread = ${to.threadId}
      ) AS written
    `.pipe(
      Effect.map(([row]) => row?.written === 1),
      Effect.mapError(failed),
    );

  /** Puts a message in the chat here that it is for, which starts or steers that chat's turn. */
  const deliver = Effect.fn("FactoryMessages.deliver")(function* (item: FactoryMailItem) {
    const { threadId } = item.to;
    const shell = yield* threads.getThreadShell(threadId).pipe(Effect.mapError(failed));
    if (
      shell === null ||
      shell.deletedAt !== null ||
      shell.archivedAt !== null ||
      !isListedThreadLineage(shell.lineage)
    ) {
      return yield* new FactoryMessageError({ reason: "unknown_session" });
    }
    // Checked against what was sent from here, not against what the server says is a reply.
    const invited =
      (item.kind === "message" && (yield* getSettings).factoryMessagesEnabled) ||
      (yield* hasWritten({ environmentId: here, threadId }, item.from));
    if (!invited) return yield* new FactoryMessageError({ reason: "not_accepting" });
    yield* threads
      .sendToThread({
        projectId: shell.projectId,
        // The same for a message handed over twice, which then counts once.
        commandId: CommandId.make(`factory-message:${item.id}`),
        messageId: MessageId.make(`factory-message:${item.id}`),
        threadId,
        ...(item.kind === "message"
          ? { linkedSender: { ...item.from, answerBySending: true } }
          : {}),
        // Another computer's agent writes prose here; it does not run this chat's commands.
        text: startsWithCommand(item.text) ? `Message: ${item.text}` : item.text,
        attachments: [],
        mode: "auto",
        createdBy: "agent",
        creationSource: "mcp",
      })
      .pipe(Effect.mapError(failed));
  });

  const giveBack = Effect.fn("FactoryMessages.giveBack")(function* (
    { id, kind, from, to, text }: FactoryMailItem,
    why: string,
  ) {
    if (kind === "returned") return;
    const item: FactoryMailItem = {
      id: `${id}:returned`,
      kind: "returned",
      from: { ...to, title: "" },
      to: { environmentId: from.environmentId, threadId: from.threadId },
      text: `Your message “${truncate(text, 120)}” did not reach its session. ${why} Do not send it again unless that changed.`,
    };
    if (from.environmentId !== here) return yield* store(item, true);
    yield* deliver(item).pipe(warn("Saying that a message did not arrive failed"));
  });

  const close = Effect.fn("FactoryMessages.close")(function* (
    computer: EnvironmentId,
    { id, refused }: FactoryMailOutcome,
  ) {
    const [row] = yield* sql<MessageRow>`
      SELECT * FROM factory_messages
      WHERE id = ${id} AND to_environment = ${computer} AND waiting = 1
    `.pipe(Effect.mapError(failed));
    if (row === undefined) return;
    if (refused !== undefined) {
      yield* giveBack(toItem(row), new FactoryMessageError({ reason: refused }).message);
    }
    yield* sql`UPDATE factory_messages SET waiting = 0, text = '' WHERE id = ${id}`.pipe(
      Effect.mapError(failed),
    );
  });

  const snapshot = Stream.runHead(factory.changes).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.fail(new FactoryMessageError({ reason: "failed" })),
        onSome: Effect.succeed,
      }),
    ),
  );

  const sessionsFor: FactoryMessages["Service"]["sessionsFor"] = Effect.fn(
    "FactoryMessages.sessionsFor",
  )(function* (computer, query = "") {
    const { definitions, places, runs } = yield* snapshot;
    const { label } = yield* serverEnvironment.getDescriptor;
    const main = factoryMainEnvironment(definitions);
    const mainTakes = (yield* getSettings).factoryMessagesEnabled;
    const ownProjects = new Set(
      runs.flatMap(({ project, project_title }) =>
        project !== undefined && project_title === undefined ? project : [],
      ),
    );
    const shells =
      ownProjects.size === 0
        ? []
        : yield* projects
            .listShells({ projectIds: [...ownProjects] })
            .pipe(Effect.mapError(failed));
    const titles = new Map(shells.map(({ id, title }) => [id, title]));
    const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
    const found = runs
      .flatMap((run): ReadonlyArray<FactorySession> => {
        const entry = definitions.environments[run.environment];
        const environmentId =
          run.environment === main
            ? here
            : entry?.t3_environment && EnvironmentId.make(entry.t3_environment);
        if (!environmentId || run.thread === undefined) return [];
        const project =
          run.project_title ?? (run.project === undefined ? undefined : titles.get(run.project));
        const agent = run.agent === undefined ? undefined : definitions.agents[run.agent]?.name;
        const name = entry?.name ?? (run.environment === main ? label : run.environment);
        const about = [run.title, name, project, agent].join(" ").toLowerCase();
        if (!words.every((word) => about.includes(word))) return [];
        return [
          {
            environmentId,
            threadId: run.thread,
            title: run.title,
            computer: name,
            ...(project === undefined ? {} : { project }),
            ...(agent === undefined ? {} : { agent }),
            state: run.state,
            updatedAt: run.updated_at,
            takesMessages:
              environmentId === computer ||
              (run.environment === main
                ? mainTakes
                : places[run.environment]?.takes_messages === true),
          },
        ];
      })
      .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return {
      sessions: found.slice(0, FACTORY_SESSIONS_MAX),
      omitted: Math.max(0, found.length - FACTORY_SESSIONS_MAX),
      offline: Object.entries(definitions.environments).flatMap(([id, { type, name }]) =>
        type === "t3" && id !== main && places[id]?.online !== true ? [name ?? id] : [],
      ),
    };
  });

  const passOn: FactoryMessages["Service"]["passOn"] = Effect.fn("FactoryMessages.passOn")(
    function* (message) {
      const { from, to } = message;
      const item: FactoryMailItem = { ...message, kind: "message" };
      if (to.environmentId === here) {
        yield* deliver(item);
        // Kept as who wrote to whom: the answer from here is then a reply.
        yield* store(item, false);
        return "delivered";
      }
      const { definitions, places, runs } = yield* snapshot;
      const place = Object.entries(definitions.environments).find(
        ([, entry]) => entry.t3_environment === to.environmentId,
      )?.[0];
      if (place === undefined) return yield* new FactoryMessageError({ reason: "unknown_session" });
      const status = places[place];
      // A computer that is off decides when it gets the message. So does one that is written back
      // to, whose session may have left the graph meanwhile.
      if (status?.online === true && !(yield* hasWritten(to, from))) {
        if (!runs.some((run) => run.environment === place && run.thread === to.threadId)) {
          return yield* new FactoryMessageError({ reason: "unknown_session" });
        }
        if (status.takes_messages !== true) {
          return yield* new FactoryMessageError({ reason: "not_accepting" });
        }
      }
      const [waiting] = yield* sql<{ readonly count: number }>`
        SELECT COUNT(*) AS count FROM factory_messages
        WHERE to_environment = ${to.environmentId} AND waiting = 1
      `.pipe(Effect.mapError(failed));
      if ((waiting?.count ?? 0) >= MAX_WAITING) {
        return yield* new FactoryMessageError({ reason: "mailbox_full" });
      }
      yield* store(item, true);
      return status?.online === true ? "sent" : "held";
    },
  );

  const collect: FactoryMessages["Service"]["collect"] = Effect.fn("FactoryMessages.collect")(
    function* ({ environment_id: computer, outcomes }) {
      yield* Effect.forEach(outcomes, (outcome) => close(computer, outcome), { discard: true });
      const mail = sql<MessageRow>`
        SELECT * FROM factory_messages
        WHERE to_environment = ${computer} AND waiting = 1
        ORDER BY sent_at, rowid LIMIT ${FACTORY_MESSAGES_BATCH}
      `.pipe(
        Effect.map((rows) => rows.map(toItem)),
        Effect.mapError(failed),
      );
      // Before the first look, so that nothing arrives unseen between the look and the wait.
      const arriving = yield* PubSub.subscribe(arrivals);
      const there = yield* mail;
      if (there.length > 0) return there;
      yield* PubSub.take(arriving).pipe(
        Effect.repeat({ until: (arrivedFor) => arrivedFor === computer }),
        Effect.timeoutOption(COLLECT_WAIT),
      );
      return yield* mail;
    },
    Effect.scoped,
  );

  /** Asks the server this computer reports to. */
  const ask = Effect.fn("FactoryMessages.ask")(
    function* <A>(
      server: EnvironmentId,
      route: string,
      body: unknown,
      answer: Schema.Decoder<A>,
      wait?: Duration.Duration,
    ) {
      const { response } = yield* post(server, route, body, wait);
      if (response.status === 200) {
        return yield* HttpClientResponse.schemaBodyJson(answer)(response);
      }
      const refusal = decodeRefusal(yield* response.json);
      return yield* new FactoryMessageError({
        reason: Option.isSome(refusal) ? refusal.value.error : "server_unreachable",
      });
    },
    Effect.scoped,
    Effect.mapError((cause) =>
      cause._tag === "FactoryMessageError"
        ? cause
        : new FactoryMessageError({ reason: "server_unreachable", cause }),
    ),
  );

  const sessions: FactoryMessages["Service"]["sessions"] = Effect.fn("FactoryMessages.sessions")(
    function* (query) {
      const { factoryReportsTo: server } = yield* getSettings;
      if (server === null) return yield* sessionsFor(here, query);
      return yield* ask(
        server,
        FACTORY_SESSIONS_ROUTE,
        { environment_id: here, ...(query === undefined ? {} : { query }) },
        FactorySessions,
      );
    },
  );

  const send: FactoryMessages["Service"]["send"] = Effect.fn("FactoryMessages.send")(function* ({
    from,
    to,
    text,
  }) {
    yield* assertAttended(threads, from.threadId);
    const message: FactoryMessage = {
      id: yield* randomUuidV4.pipe(Effect.mapError(failed)),
      from: { environmentId: here, ...from },
      to,
      text,
    };
    const { environments } = (yield* files.current).definitions;
    if (Object.values(environments).some((entry) => entry.t3_environment === to.environmentId)) {
      return yield* passOn(message);
    }
    const { factoryReportsTo: server } = yield* getSettings;
    if (server === null) return yield* new FactoryMessageError({ reason: "not_connected" });
    // First: a quick reply is let in only once this is known to have been sent.
    yield* store({ ...message, kind: "message" }, false);
    const { delivery } = yield* ask(
      server,
      FACTORY_MESSAGES_SEND_ROUTE,
      message,
      FactoryMessageSent,
    );
    return delivery;
  });

  const connected = Effect.gen(function* () {
    if ((yield* settings.getSettings).factoryReportsTo !== null) return true;
    const { environments } = (yield* files.current).definitions;
    return Object.values(environments).some(
      ({ main, t3_environment: computer }) =>
        main !== true && computer !== undefined && computer !== here,
    );
  }).pipe(Effect.orElseSucceed(() => false));

  // Runs for as long as the computer reports: a span around it would never end.
  const collectFrom = Effect.fnUntraced(function* (server: EnvironmentId) {
    let outcomes: ReadonlyArray<FactoryMailOutcome> = [];
    return yield* Effect.gen(function* () {
      const { messages } = yield* ask(
        server,
        FACTORY_MESSAGES_COLLECT_ROUTE,
        { environment_id: here, outcomes } satisfies FactoryCollectInput,
        FactoryMail,
        COLLECT_TIMEOUT,
      );
      outcomes = yield* Effect.forEach(messages, (item) =>
        deliver(item).pipe(
          Effect.as<FactoryMailOutcome>({ id: item.id }),
          Effect.catchTags({
            FactoryMessageError: (error) =>
              Effect.logWarning("A message for a session here was not delivered", {
                reason: error.reason,
                cause: error.cause,
              }).pipe(Effect.as<FactoryMailOutcome>({ id: item.id, refused: error.reason })),
          }),
        ),
      );
    }).pipe(
      Effect.catchTags({
        // The reporter already says on the link why that server cannot be reached.
        FactoryMessageError: ({ reason }) =>
          Effect.logDebug("Asking for messages from other sessions failed", { reason }).pipe(
            Effect.andThen(Effect.sleep(COLLECT_RETRY)),
          ),
      }),
      Effect.forever,
    );
  });

  const settingsChanges = yield* settings.subscribeChanges;
  yield* forkParked(
    Stream.concat(Stream.fromEffect(settings.getSettings), settingsChanges).pipe(
      Stream.map(({ factoryReportsTo }) => factoryReportsTo),
      Stream.changes,
      Stream.switchMap((server) =>
        server === null ? Stream.empty : Stream.fromEffectDrain(collectFrom(server)),
      ),
      Stream.runDrain,
      warn("Asking for messages from other sessions stopped"),
    ),
  );

  const tidy = Effect.fn("FactoryMessages.tidy")(function* () {
    const now = yield* DateTime.now;
    const before = (age: Duration.Duration) =>
      DateTime.formatIso(DateTime.subtractDuration(now, age));
    const expired = yield* sql<MessageRow>`
      SELECT * FROM factory_messages WHERE waiting = 1 AND sent_at < ${before(HELD_FOR)}
    `;
    yield* Effect.forEach(expired, (row) =>
      giveBack(toItem(row), "Its computer was not on for a day.").pipe(
        Effect.andThen(
          sql`UPDATE factory_messages SET waiting = 0, text = '' WHERE id = ${row.id}`,
        ),
      ),
    );
    yield* sql`
      DELETE FROM factory_messages WHERE waiting = 0 AND sent_at < ${before(REPLIES_FOR)}
    `;
  });
  yield* forkParked(
    tidy().pipe(
      warn("Clearing old messages between sessions failed"),
      Effect.andThen(Effect.sleep(TIDY_INTERVAL)),
      Effect.forever,
    ),
  );

  return FactoryMessages.of({ connected, sessions, send, sessionsFor, passOn, collect });
});

export const layer = Layer.effect(FactoryMessages, make);
