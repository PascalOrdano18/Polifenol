import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import * as SlackApp from "../../../integrations/SlackApp.ts";
import { agentOf } from "../../agentCaller.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { SlackToolkit } from "./tools.ts";

const DEFAULT_READ_LIMIT = 20;

const failure = (error: SlackApp.SlackRequestError) =>
  new OrchestratorMcpFailure({
    code: error.reason === "unavailable" ? "orchestration_error" : "invalid_request",
    message: error.message,
  });

/** The calling agent's own channels, or undefined for a thread that is no agent's. */
const agentChannels = Effect.map(agentOf, (agent) => agent?.slack);

export const layer = McpToolAccess.toLayer(SlackToolkit, {
  slack_send_message: McpToolAccess.writes((input) =>
    Effect.gen(function* () {
      const slack = yield* SlackApp.SlackApp;
      return yield* slack
        .send({ ...input, agentChannels: yield* agentChannels })
        .pipe(Effect.mapError(failure));
    }),
  ),
  slack_read_messages: McpToolAccess.reads(({ channel, thread, limit }) =>
    Effect.gen(function* () {
      const slack = yield* SlackApp.SlackApp;
      const messages = yield* slack
        .read({
          channel,
          thread,
          limit: limit ?? DEFAULT_READ_LIMIT,
          agentChannels: yield* agentChannels,
        })
        .pipe(Effect.mapError(failure));
      return { messages };
    }),
  ),
});
