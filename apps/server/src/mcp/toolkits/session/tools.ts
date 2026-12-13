import {
  EnvironmentId,
  FACTORY_MESSAGE_MAX_LENGTH,
  FactoryMessageSent,
  FactorySessions,
  OrchestratorMcpFailure,
  ThreadId,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as FactoryMessages from "../../../factory/FactoryMessages.ts";
import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as OrchestratorMcpService from "../../OrchestratorMcpService.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    FactoryMessages.FactoryMessages,
    McpInvocationContext.McpInvocationContext,
    ThreadManagement.ThreadManagementService,
  ],
};

const SessionListTool = Tool.make("t3_session_list", {
  ...shared,
  description:
    "List the open T3 sessions of everyone on the agent graph, on this and other people's computers, newest first. Use it to find the session to write to with `t3_session_message`.",
  parameters: Schema.Struct({
    query: Schema.optionalKey(
      Schema.String.check(Schema.isMaxLength(200)).annotate({
        description: "Words in the title, computer, project or agent.",
      }),
    ),
  }),
  success: FactorySessions,
})
  .annotate(Tool.Title, "List sessions on the agent graph")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWithoutOtherComputers);

const SessionMessageTool = Tool.make("t3_session_message", {
  ...shared,
  description:
    "Write to a session from `t3_session_list`, or answer one whose message names its thread and environment. Its agent reads it at once, or wakes up to. The answer arrives later as a message in this thread: end your turn instead of waiting. `held`: its computer is off and gets it when it is on, within a day. It sees only your message, so include what it needs. Do not answer only to thank or confirm.",
  parameters: Schema.Struct({
    environmentId: EnvironmentId,
    threadId: ThreadId,
    message: Schema.String.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(FACTORY_MESSAGE_MAX_LENGTH),
    ),
  }),
  success: FactoryMessageSent,
  dependencies: [...shared.dependencies, OrchestratorMcpService.OrchestratorMcpService],
})
  .annotate(Tool.Title, "Write to another session")
  .annotate(Tool.Destructive, true)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWithoutOtherComputers);

export const SessionToolkit = Toolkit.make(SessionListTool, SessionMessageTool);
