import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as AgentFeed from "../../../agents/AgentFeed.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    AgentFeed.AgentFeed,
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
  ],
};

const Line = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(300));
const FilePath = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1000)).annotate({
  description: "Absolute path of a file on this machine.",
});

const Attachment = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("image"),
    path: FilePath,
    alt: Line,
    caption: Schema.optionalKey(Line),
  }),
  Schema.Struct({
    kind: Schema.Literal("video"),
    path: FilePath.annotate({ description: "Absolute path of an .mp4 or .webm file." }),
    caption: Schema.optionalKey(Line),
  }),
  Schema.Struct({
    kind: Schema.Literal("html"),
    title: Line,
    html: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200_000)).annotate({
      description: "A self-contained page, shown in a sandboxed frame.",
    }),
    height: Schema.optionalKey(
      Schema.Int.check(Schema.isBetween({ minimum: 80, maximum: 1200 })).annotate({
        description: "Frame height in CSS pixels. Default 360.",
      }),
    ),
    interactive: Schema.optionalKey(
      Schema.Boolean.annotate({ description: "True lets the page's scripts run." }),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literal("table"),
    columns: Schema.Array(Line).check(Schema.isMinLength(1), Schema.isMaxLength(12)),
    rows: Schema.Array(Schema.Array(Schema.String.check(Schema.isMaxLength(300)))).check(
      Schema.isMaxLength(50),
    ),
    caption: Schema.optionalKey(Line),
  }),
  Schema.Struct({
    kind: Schema.Literal("checks"),
    items: Schema.Array(Schema.Struct({ label: Line, ok: Schema.Boolean })).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(30),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literal("link"),
    label: Line,
    url: Schema.String.check(Schema.isMaxLength(2000), Schema.isPattern(/^https?:\/\//)),
  }),
]);

const Input = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("choice"),
    options: Schema.Array(
      Schema.Struct({
        label: Line,
        detail: Schema.optionalKey(Line),
        image: Schema.optionalKey(
          FilePath.annotate({ description: "Absolute path of an image that shows this option." }),
        ),
        recommended: Schema.optionalKey(Schema.Boolean),
      }),
    ).check(Schema.isMinLength(2), Schema.isMaxLength(12)),
    multiple: Schema.optionalKey(Schema.Boolean),
    other: Schema.optionalKey(
      Line.annotate({
        description: "Placeholder of a free-text answer offered beside the options.",
      }),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literal("text"),
    placeholder: Schema.optionalKey(Line),
    draft: Schema.optionalKey(
      Schema.String.check(Schema.isMaxLength(20_000)).annotate({
        description: "Text the person edits and sends back, such as a reply you drafted.",
      }),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literal("range"),
    min: Schema.Number,
    max: Schema.Number,
    step: Schema.optionalKey(Schema.Number),
    unit: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(12))),
    suggested: Schema.Number,
  }),
]);

const Ask = Schema.Struct({
  prompt: Line,
  detail: Schema.optionalKey(Line),
  to: Schema.optionalKey(
    Schema.Array(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80)))
      .check(Schema.isMaxLength(20))
      .annotate({
        description:
          "Names of the people who must answer, as your instructions give them. Omit to ask whoever sees it.",
      }),
  ),
  needs: Schema.optionalKey(
    Schema.Literals(["all", "any"]).annotate({
      description: "`all`: everyone in `to` answers. Default `any`: the first answer settles it.",
    }),
  ),
  input: Input,
});

const FeedPostTool = Tool.make("feed_post", {
  ...shared,
  description:
    "Post to the team's feed, where people follow what agents do. Use it for a result worth showing, or to ask people for a decision you can't make yourself. With `asks`, end your turn after posting: the answers arrive in this thread as a message once every question is answered. Show your evidence with attachments instead of describing it.",
  parameters: Schema.Struct({
    title: Line.annotate({ description: "The question or the news, in one line." }),
    body: Schema.String.check(Schema.isMaxLength(8000)).annotate({
      description: "Plain text. What a person needs to know to decide, and no more.",
    }),
    priority: Schema.optionalKey(
      Schema.Literals(["blocking", "today", "fyi"]).annotate({
        description:
          "`blocking`: work is stopped until this is answered. Default `today` with asks, `fyi` without.",
      }),
    ),
    attachments: Schema.optionalKey(Schema.Array(Attachment).check(Schema.isMaxLength(12))),
    asks: Schema.optionalKey(Schema.Array(Ask).check(Schema.isMaxLength(8))),
    due: Schema.optionalKey(Line.annotate({ description: "When you need the answer, as text." })),
    fallback: Schema.optionalKey(
      Line.annotate({ description: "What you will do on your own if nobody answers." }),
    ),
    blocks: Schema.optionalKey(
      Schema.Array(Line)
        .check(Schema.isMaxLength(20))
        .annotate({ description: "Names of other agents waiting on this." }),
    ),
  }),
  success: Schema.Struct({ postId: Schema.String, message: Schema.String }),
})
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWhileFeedOff);

const FeedReadTool = Tool.make("feed_read", {
  ...shared,
  description:
    "Read one of your feed posts: whether it is answered, and what each person answered so far.",
  parameters: Schema.Struct({ postId: Schema.String.check(Schema.isMaxLength(40)) }),
  success: Schema.Struct({
    title: Schema.String,
    status: Schema.Literals(["open", "answered"]),
    asks: Schema.Array(
      Schema.Struct({
        prompt: Schema.String,
        settled: Schema.Boolean,
        answers: Schema.Array(Schema.Struct({ by: Schema.String, answer: Schema.String })),
      }),
    ),
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWhileFeedOff);

export const FeedToolkit = Toolkit.make(FeedPostTool, FeedReadTool);
