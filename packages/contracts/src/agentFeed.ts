import * as Schema from "effect/Schema";

import { MemberId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";

const Line = Schema.String.check(Schema.isMaxLength(300));
const Name = TrimmedNonEmptyString.check(Schema.isMaxLength(80));

export const FeedPostId = TrimmedNonEmptyString.check(Schema.isMaxLength(40));
export type FeedPostId = typeof FeedPostId.Type;

/** A file in the feed's own store, which the asset route serves. */
export const FeedMediaName = Schema.String.check(
  Schema.isPattern(/^[0-9a-f-]{36}\.(?:png|jpe?g|gif|webp|mp4|webm)$/),
);
export type FeedMediaName = typeof FeedMediaName.Type;

/** What a post shows besides its text. */
export const FeedAttachment = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("image"),
    media: FeedMediaName,
    alt: Line,
    caption: Schema.optionalKey(Line),
  }),
  Schema.Struct({
    kind: Schema.Literal("video"),
    media: FeedMediaName,
    caption: Schema.optionalKey(Line),
  }),
  Schema.Struct({
    kind: Schema.Literal("html"),
    title: Line,
    html: Schema.String.check(Schema.isMaxLength(200_000)),
    height: Schema.Int.check(Schema.isBetween({ minimum: 80, maximum: 1200 })),
    /** Scripts run only when the agent asked for them; the frame never shares the app's origin. */
    interactive: Schema.Boolean,
  }),
  Schema.Struct({
    kind: Schema.Literal("table"),
    columns: Schema.Array(Line).check(Schema.isMinLength(1), Schema.isMaxLength(12)),
    rows: Schema.Array(Schema.Array(Line)).check(Schema.isMaxLength(50)),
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
export type FeedAttachment = typeof FeedAttachment.Type;

export const FeedOption = Schema.Struct({
  id: Schema.String,
  label: Line,
  detail: Schema.optionalKey(Line),
  image: Schema.optionalKey(FeedMediaName),
  recommended: Schema.optionalKey(Schema.Boolean),
});
export type FeedOption = typeof FeedOption.Type;

export const FeedAskInput = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("choice"),
    options: Schema.Array(FeedOption).check(Schema.isMinLength(2), Schema.isMaxLength(12)),
    multiple: Schema.optionalKey(Schema.Boolean),
    /** Placeholder of a free-text answer offered beside the options. */
    other: Schema.optionalKey(Line),
  }),
  Schema.Struct({
    kind: Schema.Literal("text"),
    placeholder: Line,
    /** Text the person edits instead of starting from nothing. */
    draft: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(20_000))),
  }),
  Schema.Struct({
    kind: Schema.Literal("range"),
    min: Schema.Number,
    max: Schema.Number,
    step: Schema.Number,
    unit: Schema.String.check(Schema.isMaxLength(12)),
    suggested: Schema.Number,
  }),
]);
export type FeedAskInput = typeof FeedAskInput.Type;

/** One question in a post. An empty `to` asks whoever sees it. */
export const FeedAsk = Schema.Struct({
  id: Schema.String,
  prompt: Line,
  detail: Schema.optionalKey(Line),
  to: Schema.Array(Name).check(Schema.isMaxLength(20)),
  /** Whether the first answer settles it or everyone in `to` has to answer. */
  needs: Schema.Literals(["all", "any"]),
  input: FeedAskInput,
});
export type FeedAsk = typeof FeedAsk.Type;

/** An option id or free text, several option ids, or a number on a range. */
export const FeedValue = Schema.Union([
  Schema.String.check(Schema.isMaxLength(20_000)),
  Schema.Array(Schema.String.check(Schema.isMaxLength(200))).check(Schema.isMaxLength(12)),
  Schema.Number,
]);
export type FeedValue = typeof FeedValue.Type;

export const FeedAnswer = Schema.Struct({
  value: FeedValue,
  time: Schema.String,
  /** The member's name when they answered, kept so a later rename or removal changes nothing. */
  name: Schema.String,
});
export type FeedAnswer = typeof FeedAnswer.Type;

export const FeedPriority = Schema.Literals(["blocking", "today", "fyi"]);
export type FeedPriority = typeof FeedPriority.Type;

export const FeedPost = Schema.Struct({
  id: FeedPostId,
  /** The agent's name, or the thread's title for a thread that is no agent's. */
  agent: Schema.String,
  /** The thread that posted and is told the answers. Null when an outside client posted. */
  threadId: Schema.NullOr(ThreadId),
  createdAt: Schema.String,
  priority: FeedPriority,
  title: Line,
  body: Schema.String.check(Schema.isMaxLength(8000)),
  attachments: Schema.Array(FeedAttachment).check(Schema.isMaxLength(12)),
  asks: Schema.Array(FeedAsk).check(Schema.isMaxLength(8)),
  /** Other agents that cannot continue until this is answered. */
  blocks: Schema.Array(Name).check(Schema.isMaxLength(20)),
  due: Schema.NullOr(Line),
  /** What the agent does on its own when nobody answers. */
  fallback: Schema.NullOr(Line),
  /** By ask id, then by the member who answered. */
  answers: Schema.Record(Schema.String, Schema.Record(MemberId, FeedAnswer)),
  /** When every ask was answered. The answers are final from then on. */
  resolvedAt: Schema.NullOr(Schema.String),
});
export type FeedPost = typeof FeedPost.Type;

export const FeedSubscribeInput = Schema.Struct({});
export type FeedSubscribeInput = typeof FeedSubscribeInput.Type;

export const FeedSnapshot = Schema.Struct({ posts: Schema.Array(FeedPost) });
export type FeedSnapshot = typeof FeedSnapshot.Type;

export const FeedAnswerInput = Schema.Struct({
  postId: FeedPostId,
  /** By ask id. Null takes the caller's answer back while the post is still open. */
  values: Schema.Record(Schema.String, Schema.NullOr(FeedValue)),
});
export type FeedAnswerInput = typeof FeedAnswerInput.Type;

export class FeedError extends Schema.TaggedError<FeedError>()("FeedError", {
  reason: Schema.Literals(["not-found", "closed", "invalid", "not-allowed", "file", "storage"]),
  detail: Schema.String,
}) {
  override get message() {
    return this.detail;
  }
}
