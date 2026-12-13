import * as Effect from "effect/Effect";

import * as EmailApp from "../../../integrations/EmailApp.ts";
import { agentOf, serviceFailure } from "../../agentCaller.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { EmailToolkit } from "./tools.ts";

const DEFAULT_LIMIT = 10;

/** The calling agent's mailbox: undefined when no agent, null when the agent has none. */
const access = Effect.map(agentOf, (agent) =>
  agent === undefined ? undefined : (agent.email ?? null),
);

export const layer = McpToolAccess.toLayer(EmailToolkit, {
  email_send: McpToolAccess.writes((input) =>
    Effect.gen(function* () {
      const email = yield* EmailApp.EmailApp;
      return yield* email.send(input, yield* access).pipe(Effect.mapError(serviceFailure));
    }),
  ),
  email_inbox: McpToolAccess.reads(({ limit }) =>
    Effect.gen(function* () {
      const email = yield* EmailApp.EmailApp;
      const emails = yield* email
        .inbox({ limit: limit ?? DEFAULT_LIMIT }, yield* access)
        .pipe(Effect.mapError(serviceFailure));
      return { emails };
    }),
  ),
  email_read: McpToolAccess.reads((input) =>
    Effect.gen(function* () {
      const email = yield* EmailApp.EmailApp;
      return yield* email.read(input, yield* access).pipe(Effect.mapError(serviceFailure));
    }),
  ),
});
