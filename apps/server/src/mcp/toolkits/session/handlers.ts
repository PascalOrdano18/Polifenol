import { type FactoryMessageError, OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import * as FactoryMessages from "../../../factory/FactoryMessages.ts";
import { assertNotLinked, assertSameLink } from "../../linkOrigin.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import * as OrchestratorMcpService from "../../OrchestratorMcpService.ts";
import { loadCaller, unavailable } from "../../threadAccess.ts";
import { SessionToolkit } from "./tools.ts";

const codes: Record<FactoryMessageError["reason"], OrchestratorMcpFailure["code"]> = {
  unknown_session: "thread_not_found",
  not_accepting: "thread_not_sendable",
  unattended: "capability_denied",
  mailbox_full: "orchestration_error",
  not_connected: "orchestration_error",
  server_unreachable: "orchestration_error",
  failed: "orchestration_error",
};
const toFailure = ({ reason, message }: FactoryMessageError) =>
  new OrchestratorMcpFailure({ code: codes[reason], message });

/** The thread that writes. A subagent's own thread is not on the graph, so no answer reaches it. */
const sender = Effect.gen(function* () {
  const context = yield* loadCaller();
  const thread = yield* McpInvocationContext.requireThreadScope(context.scope, "This tool");
  if (thread.thread.subagent === true || context.caller === undefined) {
    return yield* new OrchestratorMcpFailure({
      code: "capability_denied",
      message: "A delegated task cannot write to other sessions. Leave that to its parent.",
    });
  }
  return { ...context, caller: context.caller };
});

export const layer = McpToolAccess.toLayer(SessionToolkit, {
  t3_session_list: McpToolAccess.readsAsCaller(({ query }) =>
    Effect.gen(function* () {
      const { caller, scope } = yield* sender;
      const messages = yield* FactoryMessages.FactoryMessages;
      const found = yield* messages.sessions(query).pipe(Effect.mapError(toFailure));
      return {
        ...found,
        sessions: found.sessions.filter(
          ({ environmentId, threadId }) =>
            environmentId !== scope.environmentId || threadId !== caller.id,
        ),
      };
    }),
  ),
  t3_session_message: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const context = yield* sender;
      const { caller, scope, threads } = context;
      const { environmentId, threadId, message } = input;
      if (environmentId === scope.environmentId) {
        // Another thread of this server, so the rules between its threads hold.
        const target = yield* threads.getThreadShell(threadId).pipe(Effect.mapError(unavailable));
        if (target !== null) yield* assertSameLink(context, target);
        const orchestrator = yield* OrchestratorMcpService.OrchestratorMcpService;
        yield* FactoryMessages.assertAttended(threads, caller.id).pipe(Effect.mapError(toFailure));
        yield* orchestrator.sendToThread(
          scope,
          { threadId, message },
          { environmentId, threadId: caller.id, title: caller.title },
        );
        return { delivery: "delivered" as const };
      }
      yield* assertNotLinked(context, "write to sessions on other computers");
      const messages = yield* FactoryMessages.FactoryMessages;
      const delivery = yield* messages
        .send({
          from: { threadId: caller.id, title: caller.title },
          to: { environmentId, threadId },
          text: message,
        })
        .pipe(Effect.mapError(toFailure));
      return { delivery };
    }),
  ),
});
