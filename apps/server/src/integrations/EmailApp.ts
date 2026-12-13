import {
  IntegrationError,
  type AgentEmailAccess,
  type IntegrationEmail,
  type IntegrationEmailConnectInput,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { HttpClient, HttpClientRequest } from "effect/http";

import { agentAllowsRecipient } from "../agents/agentAccess.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import { requestJson, ServiceRequestError } from "./serviceRequest.ts";

const API = "https://api.resend.com";
const CREATE_URL = "https://resend.com/api-keys";
const SECRET_NAME = "integration-email";
// The mailbox a thread that is no agent's sends from.
const SHARED_ADDRESS = "agents";
const MAX_LISTED = 50;

const Stored = Schema.Struct({ apiKey: Schema.String, domain: Schema.String });
type Stored = typeof Stored.Type;
const StoredJson = Schema.fromJsonString(Stored);
const decodeStored = Schema.decodeEffect(StoredJson);
const encodeStored = Schema.encodeEffect(StoredJson);

const Domains = Schema.Struct({
  data: Schema.Array(Schema.Struct({ name: Schema.String, status: Schema.String })),
});
const Sent = Schema.Struct({ id: Schema.String });
const Received = Schema.Struct({
  id: Schema.String,
  to: Schema.Array(Schema.String),
  from: Schema.String,
  subject: Schema.optional(Schema.NullOr(Schema.String)),
  created_at: Schema.optional(Schema.String),
  text: Schema.optional(Schema.NullOr(Schema.String)),
});
const ReceivedList = Schema.Struct({ data: Schema.Array(Received) });

export interface EmailSummary {
  readonly id: string;
  readonly from: string;
  readonly to: ReadonlyArray<string>;
  readonly subject: string;
  readonly receivedAt: string | null;
}

/** The calling agent's mailbox; undefined for a thread that is no agent's, null for none. */
type Access = AgentEmailAccess | null | undefined;

/**
 * A transactional email account with one verified domain. Each agent sends from and receives at
 * an address of its own on it, so no person's mailbox is involved.
 */
export class EmailApp extends Context.Service<
  EmailApp,
  {
    /** Whether an account is saved. Read on every `/mcp` request, so it never calls out. */
    readonly connected: Effect.Effect<boolean>;
    readonly describe: Effect.Effect<IntegrationEmail>;
    readonly subscribe: Stream.Stream<IntegrationEmail>;
    readonly connect: (
      account: IntegrationEmailConnectInput["account"],
    ) => Effect.Effect<void, IntegrationError>;
    readonly send: (
      input: {
        readonly to: ReadonlyArray<string>;
        readonly subject: string;
        readonly text: string;
        /** The name shown beside the address, such as the agent's. */
        readonly as?: string | undefined;
      },
      access: Access,
    ) => Effect.Effect<{ readonly id: string; readonly from: string }, ServiceRequestError>;
    /** Mail received at the caller's own address, newest first. */
    readonly inbox: (
      input: { readonly limit: number },
      access: Access,
    ) => Effect.Effect<ReadonlyArray<EmailSummary>, ServiceRequestError>;
    readonly read: (
      input: { readonly id: string },
      access: Access,
    ) => Effect.Effect<EmailSummary & { readonly text: string }, ServiceRequestError>;
  }
>()("t3/integrations/EmailApp") {}

/** The bare address out of `Name <a@b.c>` or `a@b.c`, lowercased. */
const addressOf = (value: string) => (/<([^>]+)>/.exec(value)?.[1] ?? value).trim().toLowerCase();

const make = Effect.gen(function* () {
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const http = yield* HttpClient.HttpClient;
  const changes = yield* PubSub.sliding<void>(1);
  let cached: Option.Option<Stored> | undefined;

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
    apiKey: string,
    request: HttpClientRequest.HttpClientRequest,
    schema: S,
  ) => requestJson(http, "Email", request.pipe(HttpClientRequest.bearerToken(apiKey)), schema);

  const refuse = (reason: ServiceRequestError["reason"], detail?: string) =>
    new ServiceRequestError({ service: "Email", reason, ...(detail ? { detail } : {}) });

  const requireApp = stored.pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.fail(refuse("not-connected")),
        onSome: Effect.succeed,
      }),
    ),
  );

  const describe = Effect.map(
    stored,
    Option.match({
      onNone: (): IntegrationEmail => ({
        status: "not-connected",
        domain: null,
        createUrl: CREATE_URL,
      }),
      onSome: (app): IntegrationEmail => ({
        status: "connected",
        domain: app.domain,
        createUrl: CREATE_URL,
      }),
    }),
  );

  const storage = <A, E>(effect: Effect.Effect<A, E>) =>
    effect.pipe(Effect.mapError((cause) => new IntegrationError({ reason: "storage", cause })));

  const connect: EmailApp["Service"]["connect"] = Effect.fn("EmailApp.connect")(
    function* (account) {
      if (account === null) {
        yield* storage(secrets.remove(SECRET_NAME));
        cached = Option.none();
        yield* PubSub.publish(changes, undefined);
        return;
      }
      const wanted = account.domain?.toLowerCase() ?? null;
      const listed = yield* call(
        account.apiKey,
        HttpClientRequest.get(`${API}/domains`),
        Domains,
      ).pipe(
        Effect.map(({ data }) =>
          data.filter((domain) => domain.status === "verified").map((domain) => domain.name),
        ),
        Effect.result,
      );
      if (listed._tag === "Failure" && listed.failure.reason === "unavailable")
        return yield* new IntegrationError({ reason: "unavailable" });
      // A send-only key cannot list domains, so the domain it was made for has to be named.
      const verified = listed._tag === "Success" ? listed.success : null;
      const domain =
        verified === null
          ? wanted
          : wanted !== null
            ? (verified.find((name) => name.toLowerCase() === wanted) ?? null)
            : verified.length === 1
              ? verified[0]!
              : null;
      if (domain === null) return yield* new IntegrationError({ reason: "rejected" });
      const saved = { apiKey: account.apiKey, domain };
      yield* storage(
        encodeStored(saved).pipe(
          Effect.flatMap((json) => secrets.set(SECRET_NAME, new TextEncoder().encode(json))),
        ),
      );
      cached = Option.some(saved);
      yield* PubSub.publish(changes, undefined);
    },
  );

  /** The mailbox a caller acts as. An agent with no mailbox has no email at all. */
  const mailbox = Effect.fnUntraced(function* (access: Access) {
    const app = yield* requireApp;
    if (access === null) return yield* refuse("not-allowed", "use email");
    return {
      app,
      address: `${access?.address ?? SHARED_ADDRESS}@${app.domain}`.toLowerCase(),
    };
  });

  const send: EmailApp["Service"]["send"] = Effect.fn("EmailApp.send")(function* (input, access) {
    const { app, address } = yield* mailbox(access);
    if (access)
      for (const recipient of input.to)
        if (!agentAllowsRecipient(access.recipients, addressOf(recipient)))
          return yield* refuse("not-allowed", `send email to ${addressOf(recipient)}`);
    const sent = yield* call(
      app.apiKey,
      HttpClientRequest.post(`${API}/emails`).pipe(
        HttpClientRequest.bodyJsonUnsafe({
          from: `${(input.as ?? access?.address ?? "Polifenol").replace(/[<>"]/g, "")} <${address}>`,
          to: input.to,
          subject: input.subject,
          text: input.text,
        }),
      ),
      Sent,
    );
    return { id: sent.id, from: address };
  });

  const summary = (email: typeof Received.Type): EmailSummary => ({
    id: email.id,
    from: email.from,
    to: email.to,
    subject: email.subject ?? "",
    receivedAt: email.created_at ?? null,
  });
  /** An agent reads only what was sent to its own address; a thread that is no agent's reads all. */
  const mine = (email: typeof Received.Type, address: string, access: Access) =>
    access === undefined || email.to.some((to) => addressOf(to) === address);
  const requireRead = (access: Access) =>
    access && !access.read ? Effect.fail(refuse("not-allowed", "read email")) : Effect.void;

  const inbox: EmailApp["Service"]["inbox"] = Effect.fn("EmailApp.inbox")(
    function* (input, access) {
      const { app, address } = yield* mailbox(access);
      yield* requireRead(access);
      const { data } = yield* call(
        app.apiKey,
        HttpClientRequest.get(`${API}/emails/receiving?limit=${MAX_LISTED}`),
        ReceivedList,
      );
      return data
        .filter((email) => mine(email, address, access))
        .slice(0, input.limit)
        .map(summary);
    },
  );

  const read: EmailApp["Service"]["read"] = Effect.fn("EmailApp.read")(function* (input, access) {
    const { app, address } = yield* mailbox(access);
    yield* requireRead(access);
    const email = yield* call(
      app.apiKey,
      HttpClientRequest.get(`${API}/emails/receiving/${encodeURIComponent(input.id)}`),
      Received,
    );
    // The same answer as for a message that does not exist, so ids cannot be probed.
    if (!mine(email, address, access)) return yield* refuse("refused", "no such message");
    return { ...summary(email), text: email.text ?? "" };
  });

  return EmailApp.of({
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
    send,
    inbox,
    read,
  });
});

export const layer = Layer.effect(EmailApp, make);
