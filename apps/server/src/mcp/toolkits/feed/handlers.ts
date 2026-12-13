import { type FeedError, OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import * as AgentFeed from "../../../agents/AgentFeed.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import { agentOf } from "../../agentCaller.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { loadCaller } from "../../threadAccess.ts";
import { FeedToolkit } from "./tools.ts";

const DEFAULT_HTML_HEIGHT = 360;

const failure = (error: FeedError) =>
  new OrchestratorMcpFailure({
    code:
      error.reason === "storage"
        ? "orchestration_error"
        : error.reason === "not-allowed"
          ? "capability_denied"
          : "invalid_request",
    message: error.message,
  });

const denied = (message: string) =>
  new OrchestratorMcpFailure({ code: "capability_denied", message });

export const layer = McpToolAccess.toLayer(FeedToolkit, {
  feed_post: McpToolAccess.writes((input) =>
    Effect.gen(function* () {
      const feed = yield* AgentFeed.AgentFeed;
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const agent = yield* agentOf;
      const asks = input.asks ?? [];
      // A thread that is no agent's is not limited; an agent posts only what it was granted.
      if (agent !== undefined && !(asks.length > 0 ? agent.feed?.ask : agent.feed?.post))
        return yield* denied(
          asks.length > 0
            ? "This agent was not granted asking people for decisions in the feed."
            : "This agent was not granted posting to the feed.",
        );
      const attachments = input.attachments ?? [];
      const namesFile =
        attachments.some((item) => item.kind === "image" || item.kind === "video") ||
        asks.some(
          (ask) => ask.input.kind === "choice" && ask.input.options.some((option) => option.image),
        );
      // The server reads the file for the caller, so only a thread that reads files without
      // asking may name one.
      if (namesFile && scope.thread !== undefined) {
        const { limits } = yield* loadCaller();
        if (limits.runtimeMode !== "full-access")
          return yield* denied("Only full-access threads may attach files to a feed post.");
      }
      const threads = yield* ThreadManagementService.ThreadManagementService;
      const threadId = scope.thread?.threadId ?? null;
      const shell =
        threadId === null || agent !== undefined
          ? null
          : yield* threads.getThreadShell(threadId).pipe(Effect.orElseSucceed(() => null));
      const post = yield* feed
        .post(
          {
            title: input.title,
            body: input.body,
            priority: input.priority ?? (asks.length > 0 ? "today" : "fyi"),
            due: input.due ?? null,
            fallback: input.fallback ?? null,
            blocks: input.blocks ?? [],
            attachments: attachments.map((item) =>
              item.kind === "html"
                ? {
                    ...item,
                    height: item.height ?? DEFAULT_HTML_HEIGHT,
                    interactive: item.interactive ?? false,
                  }
                : item,
            ),
            asks: asks.map((ask) => ({
              prompt: ask.prompt,
              ...(ask.detail === undefined ? {} : { detail: ask.detail }),
              to: ask.to ?? [],
              needs: ask.needs ?? "any",
              input:
                ask.input.kind === "text"
                  ? { ...ask.input, placeholder: ask.input.placeholder ?? "Write your answer…" }
                  : ask.input.kind === "range"
                    ? { ...ask.input, step: ask.input.step ?? 1, unit: ask.input.unit ?? "" }
                    : ask.input.multiple
                      ? // Several picks and a free-text answer can't be told apart in one value.
                        {
                          kind: ask.input.kind,
                          options: ask.input.options,
                          multiple: true,
                        }
                      : ask.input,
            })),
          },
          { agent: agent?.name ?? shell?.title ?? scope.client?.label ?? "Agent", threadId },
        )
        .pipe(Effect.mapError(failure));
      return {
        postId: post.id,
        message:
          post.asks.length === 0
            ? "Posted."
            : threadId === null
              ? "Posted. Read the answers with feed_read."
              : "Posted. End your turn: the answers arrive here as a message once every question is answered.",
      };
    }),
  ),
  feed_read: McpToolAccess.reads(({ postId }) =>
    Effect.gen(function* () {
      const feed = yield* AgentFeed.AgentFeed;
      const post = yield* feed.get(postId).pipe(Effect.mapError(failure));
      return {
        title: post.title,
        status: post.resolvedAt === null ? ("open" as const) : ("answered" as const),
        asks: post.asks.map((ask) => ({
          prompt: ask.prompt,
          settled: AgentFeed.askSettled(post, ask),
          answers: Object.entries(post.answers[ask.id] ?? {}).map(([by, answer]) => ({
            by,
            answer: AgentFeed.answerText(ask, answer.value),
          })),
        })),
      };
    }),
  ),
});
