import { IntegrationError, IssueTrackerKind, type IntegrationLinear } from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as IssueTrackerConnections from "../issue/IssueTrackerConnections.ts";

const TOKEN_URL = "https://api.linear.app/oauth/token";
const CREATE_URL = "https://linear.app/settings/api/applications/new";
const SECRET_NAME = "integration-linear-app";
const LINEAR = IssueTrackerKind.make("linear");
// An app token lasts about a month; it is replaced well before it lapses.
const RENEW_BEFORE = Duration.days(5);
const RENEW_CHECK_EVERY = Duration.hours(12);

const Stored = Schema.Struct({
  clientId: Schema.String,
  clientSecret: Schema.String,
  account: Schema.NullOr(Schema.String),
  expiresAt: Schema.Number,
  teams: Schema.optionalKey(
    Schema.Array(Schema.Struct({ key: Schema.String, name: Schema.String })),
  ),
});
type Stored = typeof Stored.Type;
const StoredJson = Schema.fromJsonString(Stored);
const decodeStored = Schema.decodeEffect(StoredJson);
const encodeStored = Schema.encodeEffect(StoredJson);

const Token = Schema.Struct({ access_token: Schema.String, expires_in: Schema.Number });

/**
 * A Linear OAuth application the workspace's own admin creates. Its token acts as the app, not
 * as a person, and is handed to the Linear tracker, so every existing issue tool acts as the app.
 */
export class LinearApp extends Context.Service<
  LinearApp,
  {
    readonly describe: Effect.Effect<IntegrationLinear>;
    readonly subscribe: Stream.Stream<IntegrationLinear>;
    /** Saves an application Linear accepts, or forgets it and signs the tracker out with null. */
    readonly connect: (
      credentials: { readonly clientId: string; readonly clientSecret: string } | null,
    ) => Effect.Effect<void, IntegrationError>;
  }
>()("t3/integrations/LinearApp") {}

const make = Effect.gen(function* () {
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const http = yield* HttpClient.HttpClient;
  const trackers = yield* IssueTrackerConnections.IssueTrackerConnections;
  const changes = yield* PubSub.sliding<void>(1);

  const stored = secrets.get(SECRET_NAME).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeedNone,
        onSome: (bytes) => decodeStored(new TextDecoder().decode(bytes)).pipe(Effect.asSome),
      }),
    ),
    Effect.orElseSucceed(() => Option.none<Stored>()),
  );

  const describe = Effect.map(
    stored,
    Option.match({
      onNone: (): IntegrationLinear => ({
        status: "not-connected",
        account: null,
        teams: [],
        createUrl: CREATE_URL,
      }),
      onSome: (app): IntegrationLinear => ({
        status: "connected",
        account: app.account,
        teams: app.teams ?? [],
        createUrl: CREATE_URL,
      }),
    }),
  );

  const storage = <A, E>(effect: Effect.Effect<A, E>) =>
    effect.pipe(Effect.mapError((cause) => new IntegrationError({ reason: "storage", cause })));

  /** A token that acts as the application itself, which needs no person to sign in. */
  const mint = Effect.fnUntraced(function* (clientId: string, clientSecret: string) {
    const response = yield* http
      .execute(
        HttpClientRequest.post(TOKEN_URL).pipe(
          HttpClientRequest.bodyUrlParams({
            grant_type: "client_credentials",
            client_id: clientId,
            client_secret: clientSecret,
            scope: "read,write",
          }),
        ),
      )
      .pipe(
        Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
        Effect.provideService(HttpClient.TracerPropagationEnabled, false),
        Effect.mapError((cause) => new IntegrationError({ reason: "unavailable", cause })),
        Effect.filterOrFail(
          (reply) => reply.status >= 200 && reply.status < 300,
          (reply) =>
            new IntegrationError({ reason: reply.status >= 500 ? "unavailable" : "rejected" }),
        ),
      );
    return yield* HttpClientResponse.schemaBodyJson(Token)(response).pipe(
      Effect.mapError((cause) => new IntegrationError({ reason: "unavailable", cause })),
    );
  });

  /** Mints a token and signs the Linear tracker in with it, so issue tools use the app. */
  const signIn = Effect.fnUntraced(function* (clientId: string, clientSecret: string) {
    const token = yield* mint(clientId, clientSecret);
    const connection = yield* (
      trackers
        // The tracker sends its credential as the whole header; an OAuth token needs the scheme.
        .connect({ tracker: LINEAR, token: `Bearer ${token.access_token}` })
        .pipe(Effect.mapError((cause) => new IntegrationError({ reason: "rejected", cause })))
    );
    const json = yield* storage(
      encodeStored({
        clientId,
        clientSecret,
        account: connection.workspace ?? connection.account,
        teams: connection.scopes,
        expiresAt: (yield* Clock.currentTimeMillis) + token.expires_in * 1_000,
      }),
    );
    yield* storage(secrets.set(SECRET_NAME, new TextEncoder().encode(json)));
    yield* PubSub.publish(changes, undefined);
  });

  const connect: LinearApp["Service"]["connect"] = Effect.fn("LinearApp.connect")(
    function* (credentials) {
      if (credentials !== null)
        return yield* signIn(credentials.clientId, credentials.clientSecret);
      if (Option.isSome(yield* stored))
        yield* trackers.connect({ tracker: LINEAR, token: null }).pipe(Effect.ignore);
      yield* storage(secrets.remove(SECRET_NAME));
      yield* PubSub.publish(changes, undefined);
    },
  );

  yield* Effect.gen(function* () {
    const app = yield* stored;
    if (Option.isNone(app)) return;
    const remaining = app.value.expiresAt - (yield* Clock.currentTimeMillis);
    if (remaining > Duration.toMillis(RENEW_BEFORE)) return;
    yield* signIn(app.value.clientId, app.value.clientSecret).pipe(
      Effect.catchCause((cause) => Effect.logWarning("linear-app.renew-failed", { cause })),
    );
  }).pipe(Effect.repeat(Schedule.spaced(RENEW_CHECK_EVERY)), Effect.forkScoped);

  return LinearApp.of({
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
  });
});

export const layer = Layer.effect(LinearApp, make);
