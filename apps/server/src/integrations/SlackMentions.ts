import { ThreadId } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import { pickMentionedAgent } from "../agents/agentAccess.ts";
import * as AgentDefinitions from "../agents/AgentDefinitions.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ScheduledTasks from "../scheduledTasks/ScheduledTaskService.ts";
import * as SlackApp from "./SlackApp.ts";

// Slack closes a connection after a few hours and expects a new one; a failed one is retried.
const RECONNECT_DELAY = Duration.seconds(5);

const Envelope = Schema.Struct({
  type: Schema.String,
  envelope_id: Schema.optional(Schema.String),
  payload: Schema.optional(
    Schema.Struct({
      event_id: Schema.optional(Schema.String),
      event: Schema.optional(
        Schema.Struct({
          type: Schema.String,
          channel: Schema.optional(Schema.String),
          text: Schema.optional(Schema.String),
          ts: Schema.optional(Schema.String),
          thread_ts: Schema.optional(Schema.String),
        }),
      ),
    }),
  ),
});
const decodeEnvelope = Schema.decodeUnknownOption(Schema.fromJsonString(Envelope));

const CONVERSATIONS_NAME = "integration-slack-conversations";
// Oldest Slack threads are forgotten first; a reply in one then starts a new agent thread.
const MAX_CONVERSATIONS = 500;
const ConversationsJson = Schema.fromJsonString(
  Schema.Array(Schema.Tuple([Schema.String, ThreadId])),
);
const decodeConversations = Schema.decodeEffect(ConversationsJson);
const encodeConversations = Schema.encodeEffect(ConversationsJson);

/**
 * Listens for mentions of the Slack bot and starts the agent that listens in that channel, so a
 * mention starts an agent the way any other event does. Slack sends events over a connection
 * this server opens, so the machine needs no public address.
 */
export class SlackMentions extends Context.Service<SlackMentions, {}>()(
  "t3/integrations/SlackMentions",
) {}

const conversationKey = (
  agent: string,
  mention: { readonly channel: string; readonly conversation: string },
) => `${agent}:${mention.channel}:${mention.conversation}`;

const make = Effect.gen(function* () {
  const slack = yield* SlackApp.SlackApp;
  const agents = yield* AgentDefinitions.AgentDefinitions;
  const tasks = yield* ScheduledTasks.ScheduledTaskService;
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const runFork = Effect.runForkWith(yield* Effect.context<never>());

  // Which agent thread each Slack thread talks to, kept across restarts.
  const conversations = new Map<string, ThreadId>(
    yield* secrets.get(CONVERSATIONS_NAME).pipe(
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.succeed([]),
          onSome: (bytes) => decodeConversations(new TextDecoder().decode(bytes)),
        }),
      ),
      Effect.orElseSucceed(() => []),
    ),
  );
  const remember = Effect.fnUntraced(function* (key: string, threadId: ThreadId) {
    if (conversations.get(key) === threadId) return;
    conversations.delete(key);
    conversations.set(key, threadId);
    while (conversations.size > MAX_CONVERSATIONS)
      conversations.delete(conversations.keys().next().value!);
    yield* encodeConversations([...conversations]).pipe(
      Effect.flatMap((json) => secrets.set(CONVERSATIONS_NAME, new TextEncoder().encode(json))),
      Effect.ignore,
    );
  });

  const handle = Effect.fn("SlackMentions.handle")(function* (
    raw: string,
    mention: {
      readonly eventId: string;
      readonly channel: string;
      readonly conversation: string;
      readonly text: string;
    },
  ) {
    const channel = yield* slack.nameOf(mention.channel);
    if (Option.isNone(channel)) return;
    const { agents: all } = yield* agents.list;
    let picked = pickMentionedAgent(all, channel.value, mention.text);
    if (picked === undefined) {
      yield* Effect.logInfo("slack-mentions.ignored", { reason: "no-agent-listens-here" });
      return;
    }
    if ("ambiguous" in picked) {
      // A reply in a Slack thread one of them already answers goes to that agent.
      const engaged = picked.ambiguous.filter((agent) =>
        conversations.has(conversationKey(agent.name, mention)),
      );
      if (engaged.length !== 1) {
        const names = picked.ambiguous.map((agent) => agent.name);
        yield* slack
          .send({
            channel: mention.channel,
            thread: mention.conversation,
            text: `Several agents listen in this channel: ${names.join(", ")}. Mention me again with one of their names, such as "${names[0]}: …".`,
          })
          .pipe(Effect.ignore);
        return;
      }
      picked = { agent: engaged[0]! };
    }
    const { agent } = picked;
    // Checked by the picker; narrowed again for the compiler.
    if (agent.slackMention === null) return;
    const { taskId, conversation } = agent.slackMention;
    if (conversation === "task") {
      const result = yield* tasks.deliverEvent({ taskId, bodyText: raw });
      yield* Effect.logInfo("slack-mentions.delivered", {
        agent: agent.name,
        outcome: result._tag,
      });
      return;
    }
    const key = conversationKey(agent.name, mention);
    const threadId = yield* tasks.runConversation({
      taskId,
      bodyText: raw,
      eventId: mention.eventId,
      threadId: conversations.get(key) ?? null,
    });
    yield* remember(key, threadId);
    yield* Effect.logInfo("slack-mentions.delivered", { agent: agent.name, threadId });
  });

  /** One connection, from open until Slack or the network closes it. */
  const listen = (socketUrl: string) =>
    Effect.callback<void>((resume) => {
      const socket = new WebSocket(socketUrl);
      socket.addEventListener("message", (message) => {
        const text = typeof message.data === "string" ? message.data : "";
        const envelope = decodeEnvelope(text);
        if (Option.isNone(envelope)) return;
        const { type, envelope_id, payload } = envelope.value;
        if (type === "hello") runFork(slack.setListening(true));
        // Slack asks for a fresh connection before it closes this one.
        if (type === "disconnect") socket.close();
        if (envelope_id === undefined) return;
        // Acknowledged first: Slack resends an event it hears nothing about within three seconds.
        socket.send(JSON.stringify({ envelope_id }));
        const event = payload?.event;
        if (type !== "events_api" || event?.type !== "app_mention" || !event.channel || !event.ts)
          return;
        runFork(
          // `reply` is where an answer belongs: a reply to a reply must name the thread's first
          // message, which a prompt cannot work out from the event alone.
          handle(
            JSON.stringify({
              ...payload,
              reply: { channel: event.channel, thread: event.thread_ts ?? event.ts },
            }),
            {
              eventId: payload?.event_id ?? envelope_id,
              channel: event.channel,
              // A mention outside any thread starts the Slack thread its replies will be in.
              conversation: event.thread_ts ?? event.ts,
              text: event.text ?? "",
            },
          ).pipe(
            Effect.catchCause((cause) => Effect.logWarning("slack-mentions.failed", { cause })),
          ),
        );
      });
      const done = () => resume(Effect.void);
      socket.addEventListener("close", done);
      socket.addEventListener("error", done);
      return Effect.sync(() => socket.close());
    }).pipe(Effect.ensuring(slack.setListening(false)));

  const run = Effect.gen(function* () {
    const socketUrl = yield* slack.socketUrl;
    if (Option.isNone(socketUrl)) return yield* Effect.never;
    yield* listen(socketUrl.value);
    yield* Effect.sleep(RECONNECT_DELAY);
  }).pipe(Effect.forever);

  // Restarted on every settings change, so a new token, task or disconnect takes effect at once.
  yield* Stream.concat(Stream.make(undefined), slack.changes).pipe(
    Stream.debounce(Duration.millis(200)),
    Stream.switchMap(() => Stream.fromEffect(run)),
    Stream.runDrain,
    Effect.forkScoped,
  );

  return SlackMentions.of({});
});

export const layer = Layer.effect(SlackMentions, make);
