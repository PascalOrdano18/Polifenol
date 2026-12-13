import {
  type EnvironmentId,
  FACTORY_MESSAGES_COLLECT_ROUTE,
  FACTORY_MESSAGES_SEND_ROUTE,
  FACTORY_SESSIONS_ROUTE,
  FactoryCollectInput,
  FactoryMessage,
  type FactoryMessageError,
  FactorySessionsInput,
} from "@t3tools/contracts";
import * as ByteSize from "effect/ByteSize";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { HttpIncomingMessage, HttpRouter, HttpServerResponse } from "effect/http";

import { admitLinkSession, refusal, withLinkExpiry } from "../peer/linkThreadHttp.ts";
import * as FactoryMessages from "./FactoryMessages.ts";
import * as FactoryPlaces from "./FactoryPlaces.ts";

const MAX_BODY = ByteSize.kibibytes(256);

/**
 * Answers a computer that reports here. A link of any access level may ask: which sessions take a
 * message is up to their own computer.
 */
const route = <A, R>(
  path: `/${string}`,
  input: Schema.Decoder<A>,
  computerOf: (input: A) => EnvironmentId,
  answer: (
    messages: FactoryMessages.FactoryMessages["Service"],
    input: A,
  ) => Effect.Effect<R, FactoryMessageError>,
) =>
  HttpRouter.add(
    "POST",
    path,
    Effect.gen(function* () {
      const admitted = yield* admitLinkSession;
      if (HttpServerResponse.isHttpServerResponse(admitted)) return admitted;
      const { request, session } = admitted;
      const body = yield* request.json.pipe(
        Effect.provideService(HttpIncomingMessage.MaxBodySize, MAX_BODY),
        Effect.flatMap(Schema.decodeUnknownEffect(input)),
        Effect.option,
      );
      if (body._tag === "None") return refusal(400, "invalid_request");
      const places = yield* FactoryPlaces.FactoryPlaces;
      if (!(yield* places.speaksFor(session.sessionId, computerOf(body.value)))) {
        return refusal(409, "not_reporting");
      }
      const messages = yield* FactoryMessages.FactoryMessages;
      return yield* answer(messages, body.value).pipe(
        Effect.map((said) =>
          withLinkExpiry(
            HttpServerResponse.jsonUnsafe(said, { headers: { "cache-control": "no-store" } }),
            session.linkExpiresAt,
          ),
        ),
        Effect.catchTags({
          FactoryMessageError: ({ reason, cause }) =>
            Effect.logDebug("A message between sessions was refused", { reason, cause }).pipe(
              Effect.as(refusal(409, reason)),
            ),
        }),
      );
    }),
  );

export const layer = Layer.mergeAll(
  route(
    FACTORY_SESSIONS_ROUTE,
    FactorySessionsInput,
    ({ environment_id }) => environment_id,
    (messages, { environment_id, query }) => messages.sessionsFor(environment_id, query),
  ),
  route(
    FACTORY_MESSAGES_SEND_ROUTE,
    FactoryMessage,
    ({ from }) => from.environmentId,
    (messages, message) => messages.passOn(message).pipe(Effect.map((delivery) => ({ delivery }))),
  ),
  route(
    FACTORY_MESSAGES_COLLECT_ROUTE,
    FactoryCollectInput,
    ({ environment_id }) => environment_id,
    (messages, input) => messages.collect(input).pipe(Effect.map((mail) => ({ messages: mail }))),
  ),
);
