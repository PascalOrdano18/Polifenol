import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";

/** Why a connected service did not do what an agent asked, in words the agent can act on. */
export class ServiceRequestError extends Schema.TaggedError<ServiceRequestError>()(
  "ServiceRequestError",
  {
    service: Schema.Literals(["Vercel", "Email"]),
    reason: Schema.Literals(["not-connected", "not-allowed", "refused", "unavailable"]),
    /** What was refused, or the service's own status. Never a credential. */
    detail: Schema.optional(Schema.String),
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message() {
    switch (this.reason) {
      case "not-connected":
        return `${this.service} is not connected. The user connects it in Settings, under Integrations.`;
      case "not-allowed":
        return `This agent is not allowed to ${this.detail ?? "do that"}. The user sets each agent's access in Settings, under Integrations.`;
      case "unavailable":
        return `${this.service} could not be reached. Try again.`;
      case "refused":
        return `${this.service} refused the request${this.detail ? `: ${this.detail}` : ""}.`;
    }
  }
}

/** One JSON call to a service's API, with its failures turned into what an agent can be told. */
export const requestJson = <S extends Schema.Top>(
  http: HttpClient.HttpClient,
  service: ServiceRequestError["service"],
  request: HttpClientRequest.HttpClientRequest,
  schema: S,
) =>
  http.execute(request).pipe(
    Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
    Effect.provideService(HttpClient.TracerPropagationEnabled, false),
    Effect.mapError((cause) => new ServiceRequestError({ service, reason: "unavailable", cause })),
    Effect.filterOrFail(
      (response) => response.status >= 200 && response.status < 300,
      (response) =>
        new ServiceRequestError({
          service,
          reason: response.status >= 500 ? "unavailable" : "refused",
          detail: `HTTP ${response.status}`,
        }),
    ),
    Effect.flatMap((response) =>
      HttpClientResponse.schemaBodyJson(schema)(response).pipe(
        Effect.mapError(
          (cause) => new ServiceRequestError({ service, reason: "unavailable", cause }),
        ),
      ),
    ),
  );
