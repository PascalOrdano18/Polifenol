import {
  IntegrationError,
  type AgentSlackChannel,
  type IntegrationSlack,
  type IntegrationSlackSettingsInput,
} from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";

const API = "https://slack.com/api";
const SECRET_NAME = "integration-slack-app";
// A workspace's channel list is paged; a name not found this far in is asked for by id instead.
const MAX_CHANNEL_PAGES = 5;

/**
 * What the app may do. It posts only where it is invited, and can show a per-agent name, so one
 * bot stands in for every agent.
 */
const MANIFEST = JSON.stringify({
  display_information: {
    name: "Polifenol",
    description: "Polifenol agents post and read messages through this app.",
  },
  features: { bot_user: { display_name: "Polifenol", always_online: false } },
  oauth_config: {
    scopes: {
      bot: [
        "chat:write",
        "chat:write.customize",
        "channels:read",
        "channels:history",
        "groups:read",
        "groups:history",
        "app_mentions:read",
      ],
    },
  },
  // Events arrive over a connection this server opens, so it needs no public address.
  settings: {
    org_deploy_enabled: false,
    socket_mode_enabled: true,
    event_subscriptions: { bot_events: ["app_mention"] },
  },
});
const CREATE_URL = `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(MANIFEST)}`;

const Stored = Schema.Struct({
  token: Schema.String,
  team: Schema.String,
  bot: Schema.String,
  appToken: Schema.optionalKey(Schema.NullOr(Schema.String)),
});
type Stored = typeof Stored.Type;
const StoredJson = Schema.fromJsonString(Stored);
const decodeStored = Schema.decodeEffect(StoredJson);
const encodeStored = Schema.encodeEffect(StoredJson);

const Reply = Schema.Struct({ ok: Schema.Boolean, error: Schema.optional(Schema.String) });
const AuthTest = Schema.Struct({ team: Schema.String, user: Schema.String });
const Posted = Schema.Struct({ channel: Schema.String, ts: Schema.String });
const ChannelRef = Schema.Struct({ id: Schema.String, name: Schema.String });
const ChannelInfo = Schema.Struct({ channel: ChannelRef });
const Channels = Schema.Struct({
  channels: Schema.Array(ChannelRef),
  response_metadata: Schema.optional(
    Schema.Struct({ next_cursor: Schema.optional(Schema.String) }),
  ),
});
const Messages = Schema.Struct({
  messages: Schema.Array(
    Schema.Struct({
      ts: Schema.String,
      text: Schema.optional(Schema.String),
      user: Schema.optional(Schema.String),
      username: Schema.optional(Schema.String),
      reply_count: Schema.optional(Schema.Number),
    }),
  ),
});
const SocketUrl = Schema.Struct({ url: Schema.String });
const decodeReply = Schema.decodeUnknownEffect(Reply);
// The bot is invited to a channel in Slack, so the list is re-read this often to pick that up.
const MEMBERSHIP_TTL_MS = 30_000;

export interface SlackMessage {
  readonly ts: string;
  readonly author: string;
  readonly text: string;
  readonly replies: number;
}

/** Why Slack refused, in words an agent can act on. */
export class SlackRequestError extends Schema.TaggedError<SlackRequestError>()(
  "SlackRequestError",
  {
    reason: Schema.Literals(["not-connected", "not-allowed", "refused", "unavailable"]),
    /** Slack's own error code, such as `not_in_channel`. Never a token. */
    code: Schema.optional(Schema.String),
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message() {
    if (this.reason === "not-connected")
      return "Slack is not connected. The user connects it in Settings, under Integrations.";
    if (this.reason === "not-allowed")
      return "This agent is not allowed to do that in this channel. The user sets each agent's channels in Settings, under Integrations.";
    if (this.reason === "unavailable") return "Slack could not be reached. Try again.";
    switch (this.code) {
      case "not_in_channel":
        return "The bot is not in that channel. Ask the user to invite it there.";
      case "channel_not_found":
        return "No such channel, or the bot cannot see it. Private channels need an invite first.";
      case "invalid_auth":
      case "token_revoked":
      case "account_inactive":
        return "Slack no longer accepts the saved token. The user reconnects it in Settings.";
      default:
        return `Slack refused the request: ${this.code ?? "unknown error"}.`;
    }
  }
}

/**
 * The workspace's own Slack app, which every agent posts and reads through. The bot can only act
 * in channels it was invited to; which of those each agent may use is the agent's own setting.
 */
export class SlackApp extends Context.Service<
  SlackApp,
  {
    /** Whether an app is saved. Read on every `/mcp` request, so it never calls Slack. */
    readonly connected: Effect.Effect<boolean>;
    readonly describe: Effect.Effect<IntegrationSlack>;
    readonly subscribe: Stream.Stream<IntegrationSlack>;
    /** Saves a bot token Slack accepts, or forgets the app with null. */
    readonly connect: (token: string | null) => Effect.Effect<void, IntegrationError>;
    readonly update: (
      input: IntegrationSlackSettingsInput,
    ) => Effect.Effect<void, IntegrationError>;
    readonly send: (input: {
      readonly channel: string;
      readonly text: string;
      readonly thread?: string | undefined;
      /** The name the message is shown under, so agents sharing the bot can be told apart. */
      readonly as?: string | undefined;
      /** The calling agent's own channels; undefined for a thread that is no agent's. */
      readonly agentChannels?: ReadonlyArray<AgentSlackChannel> | undefined;
    }) => Effect.Effect<{ readonly channel: string; readonly ts: string }, SlackRequestError>;
    /** A channel's latest messages, or one thread's when `thread` is given; oldest first. */
    readonly read: (input: {
      readonly channel: string;
      readonly thread?: string | undefined;
      readonly limit: number;
      readonly agentChannels?: ReadonlyArray<AgentSlackChannel> | undefined;
    }) => Effect.Effect<ReadonlyArray<SlackMessage>, SlackRequestError>;
    /** The name of a channel the bot can see, for matching an event to the agents listening there. */
    readonly nameOf: (channelId: string) => Effect.Effect<Option.Option<string>>;
    /** A fresh address to listen for mentions on, or none while no app-level token is saved. */
    readonly socketUrl: Effect.Effect<Option.Option<string>>;
    /** Fires when the saved app or its tokens change, not when its listening state does. */
    readonly changes: Stream.Stream<void>;
    readonly setListening: (listening: boolean) => Effect.Effect<void>;
  }
>()("t3/integrations/SlackApp") {}

const isChannelId = (channel: string) => /^[CGD][A-Z0-9]{6,}$/.test(channel);
const channelName = (channel: string) => channel.replace(/^#/, "").toLowerCase();

const make = Effect.gen(function* () {
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const http = yield* HttpClient.HttpClient;
  // What the settings page shows, which includes whether mentions are being heard.
  const changes = yield* PubSub.sliding<void>(1);
  // The saved app alone. The mention listener restarts on these, and reporting that it is
  // listening must not count as one, or it would restart itself forever.
  const saves = yield* PubSub.sliding<void>(1);
  let cached: Option.Option<Stored> | undefined;
  let listening = false;
  let membership: { readonly at: number; readonly names: ReadonlyArray<string> } | undefined;
  const names = new Map<string, string>();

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
    token: string,
    method: string,
    params: Readonly<Record<string, string | undefined>>,
    schema: S,
  ) =>
    http
      .execute(
        HttpClientRequest.post(`${API}/${method}`).pipe(
          HttpClientRequest.bearerToken(token),
          HttpClientRequest.bodyUrlParams(
            Object.entries(params).flatMap(([name, value]) =>
              value === undefined ? [] : [[name, value] as const],
            ),
          ),
        ),
      )
      .pipe(
        Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
        Effect.provideService(HttpClient.TracerPropagationEnabled, false),
        Effect.flatMap(HttpClientResponse.schemaBodyJson(Schema.Unknown)),
        Effect.mapError((cause) => new SlackRequestError({ reason: "unavailable", cause })),
        Effect.flatMap((body) =>
          decodeReply(body).pipe(
            Effect.mapError((cause) => new SlackRequestError({ reason: "unavailable", cause })),
            // Slack answers 200 with `ok: false`, and its error codes are safe to show.
            Effect.filterOrFail(
              (reply) => reply.ok,
              (reply) => new SlackRequestError({ reason: "refused", code: reply.error }),
            ),
            Effect.andThen(
              Schema.decodeUnknownEffect(schema)(body).pipe(
                Effect.mapError((cause) => new SlackRequestError({ reason: "unavailable", cause })),
              ),
            ),
          ),
        ),
      );

  const requireApp = stored.pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.fail(new SlackRequestError({ reason: "not-connected" })),
        onSome: Effect.succeed,
      }),
    ),
  );

  /** Every page of one of Slack's channel listings, remembering each id's name on the way. */
  const listChannels = Effect.fnUntraced(function* (token: string, method: string) {
    const found: Array<typeof ChannelRef.Type> = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_CHANNEL_PAGES; page++) {
      const result = yield* call(
        token,
        method,
        { types: "public_channel,private_channel", exclude_archived: "true", limit: "200", cursor },
        Channels,
      );
      for (const channel of result.channels) names.set(channel.id, channel.name);
      found.push(...result.channels);
      cursor = result.response_metadata?.next_cursor || undefined;
      if (cursor === undefined) break;
    }
    return found;
  });

  /** The channels the bot was invited to. A failed read keeps the last list. */
  const memberChannels = Effect.fnUntraced(function* (token: string) {
    const now = yield* Clock.currentTimeMillis;
    if (membership !== undefined && now - membership.at < MEMBERSHIP_TTL_MS)
      return membership.names;
    const listed = yield* listChannels(token, "users.conversations").pipe(Effect.option);
    if (Option.isNone(listed)) return membership?.names ?? [];
    membership = { at: now, names: listed.value.map((channel) => channel.name).toSorted() };
    return membership.names;
  });

  const describe = Effect.gen(function* () {
    const app = yield* stored;
    if (Option.isNone(app))
      return {
        status: "not-connected",
        team: null,
        bot: null,
        createUrl: CREATE_URL,
        channels: [],
        mentions: "off",
      } satisfies IntegrationSlack;
    return {
      status: "connected",
      team: app.value.team,
      bot: app.value.bot,
      createUrl: CREATE_URL,
      channels: yield* memberChannels(app.value.token),
      mentions: !app.value.appToken ? "off" : listening ? "listening" : "connecting",
    } satisfies IntegrationSlack;
  });

  const storage = <A, E>(effect: Effect.Effect<A, E>) =>
    effect.pipe(Effect.mapError((cause) => new IntegrationError({ reason: "storage", cause })));

  const save = Effect.fnUntraced(function* (app: Stored | null) {
    if (app === null) yield* storage(secrets.remove(SECRET_NAME));
    else
      yield* storage(
        encodeStored(app).pipe(
          Effect.flatMap((json) => secrets.set(SECRET_NAME, new TextEncoder().encode(json))),
        ),
      );
    cached = Option.fromNullishOr(app);
    membership = undefined;
    names.clear();
    yield* PubSub.publish(saves, undefined);
    yield* PubSub.publish(changes, undefined);
  });

  const rejected = (error: SlackRequestError) =>
    new IntegrationError({ reason: error.reason === "unavailable" ? "unavailable" : "rejected" });

  const connect = Effect.fn("SlackApp.connect")(function* (token: string | null) {
    if (token === null) return yield* save(null);
    const identity = yield* call(token, "auth.test", {}, AuthTest).pipe(Effect.mapError(rejected));
    yield* save({ token, team: identity.team, bot: identity.user });
  });

  const update = Effect.fn("SlackApp.update")(function* (input: IntegrationSlackSettingsInput) {
    const app = yield* stored;
    if (Option.isNone(app)) return yield* new IntegrationError({ reason: "rejected" });
    // Checked now, so a mistyped token is reported here and not as a listener that never connects.
    if (input.appToken !== null)
      yield* call(input.appToken, "apps.connections.open", {}, SocketUrl).pipe(
        Effect.mapError(rejected),
      );
    yield* save({ ...app.value, appToken: input.appToken });
  });

  /** A channel as both its id, which Slack's reads need, and its name, which grants are held by. */
  const resolve = Effect.fnUntraced(function* (token: string, channel: string) {
    if (isChannelId(channel)) {
      const known = names.get(channel);
      if (known !== undefined) return { id: channel, name: known };
      const { channel: info } = yield* call(token, "conversations.info", { channel }, ChannelInfo);
      names.set(info.id, info.name);
      return info;
    }
    const name = channelName(channel);
    // The bot's own channels first: it can act nowhere else, and that list is short.
    for (const method of ["users.conversations", "conversations.list"]) {
      const match = (yield* listChannels(token, method)).find(
        (candidate) => candidate.name === name,
      );
      if (match) return match;
    }
    return yield* new SlackRequestError({ reason: "refused", code: "channel_not_found" });
  });

  /** The one place a channel is checked, so every way an agent reaches Slack is held to its own. */
  const allowed = Effect.fnUntraced(function* (
    channel: string,
    action: "read" | "post",
    agentChannels?: ReadonlyArray<AgentSlackChannel>,
  ) {
    const app = yield* requireApp;
    const target = yield* resolve(app.token, channel);
    if (agentChannels !== undefined) {
      const own = agentChannels.find((entry) => channelName(entry.channel) === target.name);
      if (own === undefined || (action === "post" && !own.post))
        return yield* new SlackRequestError({ reason: "not-allowed" });
    }
    return { token: app.token, channel: target.id };
  });

  const send: SlackApp["Service"]["send"] = Effect.fn("SlackApp.send")(function* (input) {
    const { token, channel } = yield* allowed(input.channel, "post", input.agentChannels);
    return yield* call(
      token,
      "chat.postMessage",
      { channel, text: input.text, thread_ts: input.thread, username: input.as },
      Posted,
    );
  });

  const read: SlackApp["Service"]["read"] = Effect.fn("SlackApp.read")(function* (input) {
    const { token, channel } = yield* allowed(input.channel, "read", input.agentChannels);
    const { messages } = yield* call(
      token,
      input.thread === undefined ? "conversations.history" : "conversations.replies",
      { channel, ts: input.thread, limit: String(input.limit) },
      Messages,
    );
    const ordered = input.thread === undefined ? messages.toReversed() : messages;
    return ordered.map((message) => ({
      ts: message.ts,
      author: message.username ?? message.user ?? "unknown",
      text: message.text ?? "",
      replies: message.reply_count ?? 0,
    }));
  });

  const nameOf = Effect.fn("SlackApp.nameOf")(function* (channelId: string) {
    const app = yield* stored;
    if (Option.isNone(app)) return Option.none<string>();
    return yield* resolve(app.value.token, channelId).pipe(
      Effect.map((channel) => channel.name),
      Effect.option,
    );
  });

  const socketUrl = Effect.gen(function* () {
    const app = yield* stored;
    if (Option.isNone(app) || !app.value.appToken) return Option.none<string>();
    return yield* call(app.value.appToken, "apps.connections.open", {}, SocketUrl).pipe(
      Effect.map(({ url }) => Option.some(url)),
      Effect.orElseSucceed(() => Option.none<string>()),
    );
  });

  const setListening = Effect.fn("SlackApp.setListening")(function* (value: boolean) {
    if (listening === value) return;
    listening = value;
    yield* PubSub.publish(changes, undefined);
  });

  return SlackApp.of({
    connected: Effect.map(stored, Option.isSome),
    describe,
    subscribe: Stream.unwrap(
      Effect.gen(function* () {
        // Subscribed before the first read, so a change in between is not missed.
        const subscription = yield* PubSub.subscribe(changes);
        return Stream.concat(
          Stream.fromEffect(describe),
          Stream.fromSubscription(subscription).pipe(Stream.mapEffect(() => describe)),
        );
      }),
    ),
    connect,
    update,
    send,
    read,
    nameOf,
    socketUrl,
    changes: Stream.fromPubSub(saves),
    setListening,
  });
});

export const layer = Layer.effect(SlackApp, make);
