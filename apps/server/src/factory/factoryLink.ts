// Requests from this computer to the server that keeps the factory, over its link to it.
import { type EnvironmentId, PeerLinkError } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { HttpClient, HttpClientRequest } from "effect/http";

import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
import * as PeerLinks from "../peer/PeerLinks.ts";

export const makePost = Effect.gen(function* () {
  const links = yield* PeerLinks.PeerLinks;
  const httpClient = yield* HttpClient.HttpClient;

  /** Answers with whatever the server said, refusals too. `wait` is for one that answers late. */
  return Effect.fn("factoryLink.post")(function* (
    server: EnvironmentId,
    route: string,
    body: unknown,
    wait?: Duration.Duration,
  ) {
    const peer = yield* links.resolve(server);
    if (peer.capabilities.factory !== true) {
      return yield* new PeerLinkError({
        reason: "incompatible",
        message: `${peer.link.label} runs a T3 Code version without the agent graph. Update it to show what runs here.`,
      });
    }
    const response = yield* HttpClientRequest.post(`${peer.url}${route}`).pipe(
      HttpClientRequest.setHeaders({ authorization: `Bearer ${peer.token}` }),
      HttpClientRequest.bodyJsonUnsafe(body),
      httpClient.execute,
      Effect.timeout(wait ?? PeerLinks.probeTimeout(peer.url)),
    );
    const renewed = Option.flatMap(
      Option.fromNullishOr(response.headers[McpInvocationContext.LINK_EXPIRES_AT_HEADER]),
      DateTime.make,
    );
    if (Option.isSome(renewed)) yield* links.recordExpiry(server, renewed.value);
    return { peer, response };
  });
});
