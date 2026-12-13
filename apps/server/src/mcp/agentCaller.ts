import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as AgentDefinitions from "../agents/AgentDefinitions.ts";
import type { ServiceRequestError } from "../integrations/serviceRequest.ts";
import * as McpInvocationContext from "./McpInvocationContext.ts";

/**
 * The agent the calling thread runs as, or undefined for a thread that is no agent's and so is
 * not limited. Every tool that reaches a connected service reads its limits from here.
 */
export const agentOf = Effect.gen(function* () {
  const scope = yield* McpInvocationContext.McpInvocationContext;
  const agents = yield* Effect.serviceOption(AgentDefinitions.AgentDefinitions);
  if (scope.thread === undefined || Option.isNone(agents)) return undefined;
  return Option.getOrUndefined(yield* agents.value.forThread(scope.thread.threadId));
});

/** A service's refusal as the failure an agent reads. */
export const serviceFailure = (error: ServiceRequestError) =>
  new OrchestratorMcpFailure({
    code:
      error.reason === "unavailable"
        ? "orchestration_error"
        : error.reason === "not-allowed"
          ? "capability_denied"
          : "invalid_request",
    message: error.message,
  });
