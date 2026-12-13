import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as SlackApp from "../../../integrations/SlackApp.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    SlackApp.SlackApp,
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
  ],
};

const Channel = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120)).annotate({
  description: "Channel name such as `#dev`, or its id.",
});
const Thread = Schema.String.check(Schema.isMaxLength(40)).annotate({
  description: "A message's `ts`, to stay in its thread.",
});

const SlackSendTool = Tool.make("slack_send_message", {
  ...shared,
  description:
    "Post to the user's Slack as the workspace's shared bot. Only when the user or your instructions ask for a Slack message. The bot must already be in the channel.",
  parameters: Schema.Struct({
    channel: Channel,
    text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(12_000)).annotate({
      description: "Slack mrkdwn.",
    }),
    thread: Schema.optionalKey(Thread),
    as: Schema.optionalKey(
      Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80)).annotate({
        description: "Name shown on the message, such as your agent role.",
      }),
    ),
  }),
  success: Schema.Struct({ channel: Schema.String, ts: Schema.String }),
})
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWhileSlackOff);

const SlackReadTool = Tool.make("slack_read_messages", {
  ...shared,
  description:
    "Read recent messages in a Slack channel the shared bot is in, or one thread's replies. Oldest first.",
  parameters: Schema.Struct({
    channel: Channel,
    thread: Schema.optionalKey(Thread),
    limit: Schema.optionalKey(
      Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })).annotate({
        description: "Default 20.",
      }),
    ),
  }),
  success: Schema.Struct({
    messages: Schema.Array(
      Schema.Struct({
        ts: Schema.String,
        author: Schema.String,
        text: Schema.String,
        replies: Schema.Number,
      }),
    ),
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWhileSlackOff);

export const SlackToolkit = Toolkit.make(SlackSendTool, SlackReadTool);
