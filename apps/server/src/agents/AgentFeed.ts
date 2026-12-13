import {
  CommandId,
  FeedError,
  FeedPost,
  MessageId,
  type FeedAnswerInput,
  type FeedAsk,
  type FeedAttachment,
  type FeedPriority,
  type FeedSnapshot,
  type FeedValue,
  type MemberId,
  type ThreadId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SecureRandom from "effect/crypto/SecureRandom";

import * as ServerConfig from "../config.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";

const FILE_NAME = "agent-feed.json";
const MEDIA_DIR = "feed-media";
// The oldest posts go first, with their media.
const MAX_POSTS = 300;

const IMAGE_BYTES = 10_000_000;
const VIDEO_BYTES = 60_000_000;
const MEDIA_BYTES: Record<string, number> = {
  ".png": IMAGE_BYTES,
  ".jpg": IMAGE_BYTES,
  ".jpeg": IMAGE_BYTES,
  ".gif": IMAGE_BYTES,
  ".webp": IMAGE_BYTES,
  ".mp4": VIDEO_BYTES,
  ".webm": VIDEO_BYTES,
};
const VIDEO = new Set([".mp4", ".webm"]);

/** Where the asset route finds a file of the feed. */
export const feedMediaPath = (stateDir: string, name: string) => `${stateDir}/${MEDIA_DIR}/${name}`;

const Stored = Schema.fromJsonString(
  Schema.Struct({
    posts: Schema.Array(FeedPost),
    /** Answered posts whose thread has not been told the answers yet. */
    untold: Schema.Array(Schema.String),
  }),
);
type Stored = (typeof Stored)["Type"];
const decodeStored = Schema.decodeEffect(Stored);
const encodeStored = Schema.encodeEffect(Stored);

type Local<A> = A extends { readonly media: string }
  ? Omit<A, "media"> & { readonly path: string }
  : A;

/** A post as an agent writes it: files are still paths on this machine, and nothing has an id. */
export interface FeedDraft {
  readonly title: string;
  readonly body: string;
  readonly priority: FeedPriority;
  readonly due: string | null;
  readonly fallback: string | null;
  readonly blocks: ReadonlyArray<string>;
  readonly attachments: ReadonlyArray<FeedAttachment extends infer A ? Local<A> : never>;
  readonly asks: ReadonlyArray<
    Omit<FeedAsk, "id" | "input"> & {
      readonly input:
        | Exclude<FeedAsk["input"], { readonly kind: "choice" }>
        | {
            readonly kind: "choice";
            readonly multiple?: boolean;
            readonly other?: string;
            readonly options: ReadonlyArray<{
              readonly label: string;
              readonly detail?: string;
              readonly image?: string;
              readonly recommended?: boolean;
            }>;
          };
    }
  >;
}

const same = (left: string, right: string) =>
  left.trim().toLowerCase() === right.trim().toLowerCase();

// Agents write names the way their instructions do, so a first name stands for the full one.
const isPerson = (person: string, name: string) =>
  same(person, name) || same(person.split(" ")[0]!, name) || same(person, name.split(" ")[0]!);

/** Whether `name` is one of the people an ask is for. An ask for nobody in particular is for everyone. */
export const askedOf = (ask: FeedAsk, name: string) =>
  ask.to.length === 0 || ask.to.some((person) => isPerson(person, name));

export function askSettled(post: FeedPost, ask: FeedAsk) {
  const names = Object.values(post.answers[ask.id] ?? {}).map((answer) => answer.name);
  if (ask.needs === "any" || ask.to.length === 0) return names.length > 0;
  return ask.to.every((person) => names.some((name) => isPerson(person, name)));
}

/** An answer the way the agent reads it: option labels instead of ids. */
export function answerText(ask: FeedAsk, value: FeedValue): string {
  const { input } = ask;
  if (input.kind === "range") return `${value}${input.unit}`;
  if (input.kind === "text") return String(value);
  const label = (id: string) => input.options.find((option) => option.id === id)?.label ?? id;
  return typeof value === "object" ? value.map(label).join(", ") : label(String(value));
}

function validValue(ask: FeedAsk, value: FeedValue): boolean {
  const { input } = ask;
  if (input.kind === "range")
    return typeof value === "number" && value >= input.min && value <= input.max;
  if (input.kind === "text") return typeof value === "string";
  if (typeof value === "number") return false;
  if (typeof value === "string") {
    if (input.multiple) return false;
    return input.options.some((option) => option.id === value) || input.other !== undefined;
  }
  return (
    input.multiple === true &&
    value.length > 0 &&
    value.every((id) => input.options.some((option) => option.id === id))
  );
}

/** What the posting thread is sent once every ask is answered. */
export function answersMessage(post: FeedPost): string {
  const lines = post.asks.flatMap((ask, index) => [
    `${index + 1}. ${ask.prompt}`,
    ...Object.values(post.answers[ask.id] ?? {}).map(
      (answer) => `   - ${answer.name}: ${answerText(ask, answer.value) || "(nothing to add)"}`,
    ),
  ]);
  return [`Your feed post "${post.title}" (${post.id}) was answered:`, "", ...lines].join("\n");
}

/**
 * The team's feed: what agents post for people to read and decide on, and what people answered.
 * It is one file beside the agent definitions, so it survives restarts and can be read by hand.
 */
export class AgentFeed extends Context.Service<
  AgentFeed,
  {
    readonly post: (
      draft: FeedDraft,
      author: { readonly agent: string; readonly threadId: ThreadId | null },
    ) => Effect.Effect<FeedPost, FeedError>;
    /** The whole feed, again after each change. */
    readonly changes: Stream.Stream<FeedSnapshot>;
    readonly get: (postId: string) => Effect.Effect<FeedPost, FeedError>;
    /** Records what a member answered, or takes it back where a value is null. */
    readonly answer: (
      input: FeedAnswerInput,
      member: { readonly id: MemberId; readonly name: string },
    ) => Effect.Effect<void, FeedError>;
    /** Answered posts whose thread still has to be told, again after each change. */
    readonly untold: Stream.Stream<ReadonlyArray<FeedPost>>;
    readonly markTold: (postId: string) => Effect.Effect<void>;
  }
>()("t3/agents/AgentFeed") {}

const fail = (reason: FeedError["reason"], detail: string) => new FeedError({ reason, detail });

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const random = yield* SecureRandom.SecureRandom;
  const file = path.join(config.stateDir, FILE_NAME);
  const mediaDir = path.join(config.stateDir, MEDIA_DIR);
  const lock = yield* Semaphore.make(1);
  const changes = yield* PubSub.sliding<void>(1);

  let stored: Stored = yield* fs.readFileString(file).pipe(
    Effect.flatMap(decodeStored),
    Effect.orElseSucceed((): Stored => ({ posts: [], untold: [] })),
  );

  const now = Effect.map(DateTime.now, DateTime.formatIso);

  const commit = Effect.fnUntraced(function* (value: Stored) {
    const json = yield* encodeStored(value).pipe(
      Effect.mapError(() => fail("storage", "The feed could not be saved.")),
    );
    yield* fs
      .writeFileString(file, json)
      .pipe(Effect.mapError(() => fail("storage", "The feed could not be saved.")));
    stored = value;
    yield* PubSub.publish(changes, undefined);
  });

  /** Copies a file the agent names into the feed's store and answers the name it has there. */
  const keep = Effect.fnUntraced(function* (source: string, video: boolean) {
    const extension = path.extname(source).toLowerCase();
    const maxBytes = MEDIA_BYTES[extension];
    if (maxBytes === undefined || VIDEO.has(extension) !== video)
      return yield* fail(
        "file",
        video
          ? `${source}: a video must be .mp4 or .webm.`
          : `${source}: an image must be .png, .jpg, .gif or .webp.`,
      );
    if (!path.isAbsolute(source)) return yield* fail("file", `${source}: pass an absolute path.`);
    const info = yield* fs
      .stat(source)
      .pipe(Effect.mapError(() => fail("file", `${source}: no such file.`)));
    if (info.type !== "File") return yield* fail("file", `${source}: not a file.`);
    if (Number(info.size) > maxBytes)
      return yield* fail("file", `${source}: larger than ${Math.floor(maxBytes / 1_000_000)} MB.`);
    const name = `${yield* random.uuidV4()}${extension}`;
    yield* fs.makeDirectory(mediaDir, { recursive: true }).pipe(
      Effect.andThen(fs.copyFile(source, path.join(mediaDir, name))),
      Effect.mapError(() => fail("storage", `${source}: could not be copied into the feed.`)),
    );
    return name;
  });

  const mediaOf = (post: FeedPost) => [
    ...post.attachments.flatMap((item) => ("media" in item ? [item.media] : [])),
    ...post.asks.flatMap((ask) =>
      ask.input.kind === "choice" ? ask.input.options.flatMap((option) => option.image ?? []) : [],
    ),
  ];

  const forget = (posts: ReadonlyArray<FeedPost>) =>
    Effect.forEach(
      posts.flatMap(mediaOf),
      (name) => fs.remove(path.join(mediaDir, name)).pipe(Effect.ignore),
      { discard: true },
    );

  const post = Effect.fn("AgentFeed.post")(function* (
    draft: FeedDraft,
    author: { readonly agent: string; readonly threadId: ThreadId | null },
  ) {
    const attachments: Array<FeedAttachment> = [];
    for (const item of draft.attachments) {
      if (item.kind === "image" || item.kind === "video") {
        const { path: source, ...rest } = item;
        attachments.push({
          ...rest,
          media: yield* keep(source, item.kind === "video"),
        } as FeedAttachment);
      } else attachments.push(item);
    }
    const asks: Array<FeedAsk> = [];
    for (const [index, ask] of draft.asks.entries()) {
      const { input } = ask;
      if (input.kind !== "choice") {
        if (input.kind === "range" && !(input.min < input.max && input.step > 0))
          return yield* fail(
            "invalid",
            `"${ask.prompt}": a range needs min below max and a step above 0.`,
          );
        asks.push({ ...ask, id: `a${index + 1}`, input });
        continue;
      }
      const options = [];
      for (const [position, option] of input.options.entries()) {
        const { image, ...rest } = option;
        options.push({
          ...rest,
          id: `o${position + 1}`,
          ...(image === undefined ? {} : { image: yield* keep(image, false) }),
        });
      }
      asks.push({ ...ask, id: `a${index + 1}`, input: { ...input, options } });
    }
    const created: FeedPost = {
      id: (yield* random.uuidV4()).slice(0, 8),
      agent: author.agent,
      threadId: author.threadId,
      createdAt: yield* now,
      priority: draft.priority,
      title: draft.title,
      body: draft.body,
      attachments,
      asks,
      blocks: draft.blocks,
      due: draft.due,
      fallback: draft.fallback,
      answers: {},
      resolvedAt: null,
    };
    yield* lock.withPermits(1)(
      Effect.gen(function* () {
        const posts = [created, ...stored.posts];
        yield* commit({ posts: posts.slice(0, MAX_POSTS), untold: stored.untold });
        yield* forget(posts.slice(MAX_POSTS));
      }),
    );
    return created;
  });

  const get = (postId: string) =>
    Effect.suspend(() => {
      const found = stored.posts.find((item) => item.id === postId);
      return found
        ? Effect.succeed(found)
        : Effect.fail(fail("not-found", `No feed post ${postId}.`));
    });

  const answer = Effect.fn("AgentFeed.answer")(function* (
    input: FeedAnswerInput,
    member: { readonly id: MemberId; readonly name: string },
  ) {
    yield* lock.withPermits(1)(
      Effect.gen(function* () {
        const current = yield* get(input.postId);
        if (current.asks.length === 0) return yield* fail("invalid", "This post asks nothing.");
        if (current.resolvedAt !== null)
          return yield* fail("closed", "This post is already answered and the agent has moved on.");
        const answers = { ...current.answers };
        const time = yield* now;
        for (const [askId, value] of Object.entries(input.values)) {
          const ask = current.asks.find((item) => item.id === askId);
          if (ask === undefined)
            return yield* fail("invalid", `This post has no question ${askId}.`);
          if (!askedOf(ask, member.name))
            return yield* fail("not-allowed", `"${ask.prompt}" is for ${ask.to.join(", ")}.`);
          const { [member.id]: _previous, ...others } = answers[askId] ?? {};
          if (value === null) {
            answers[askId] = others;
            continue;
          }
          if (!validValue(ask, value))
            return yield* fail("invalid", `"${ask.prompt}" can't take that answer.`);
          answers[askId] = { ...others, [member.id]: { value, time, name: member.name } };
        }
        const next = { ...current, answers };
        const settled = next.asks.every((ask) => askSettled(next, ask));
        const updated: FeedPost = settled ? { ...next, resolvedAt: time } : next;
        yield* commit({
          posts: stored.posts.map((item) => (item.id === input.postId ? updated : item)),
          untold:
            settled && updated.threadId !== null ? [...stored.untold, input.postId] : stored.untold,
        });
      }),
    );
  });

  /** A value read now and again after every change, subscribed first so none is missed. */
  const live = <A>(read: () => A) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const subscription = yield* PubSub.subscribe(changes);
        return Stream.concat(
          Stream.fromEffect(Effect.sync(read)),
          Stream.fromSubscription(subscription).pipe(Stream.map(read)),
        );
      }),
    );

  return AgentFeed.of({
    post,
    changes: live((): FeedSnapshot => ({ posts: stored.posts })),
    get,
    answer,
    untold: live(() => stored.posts.filter((item) => stored.untold.includes(item.id))),
    markTold: Effect.fn("AgentFeed.markTold")(function* (postId) {
      yield* lock
        .withPermits(1)(
          Effect.suspend(() =>
            stored.untold.includes(postId)
              ? commit({
                  posts: stored.posts,
                  untold: stored.untold.filter((id) => id !== postId),
                })
              : Effect.void,
          ),
        )
        .pipe(Effect.ignore);
    }),
  });
});

export const layer = Layer.effect(AgentFeed, make);

/**
 * Sends an answered post's answers into the thread that asked, which starts that agent again.
 * A post stays untold until the send succeeded, so a restart in between loses nothing.
 */
export const layerTellAgents = Layer.effectDiscard(
  Effect.gen(function* () {
    const feed = yield* AgentFeed;
    const threads = yield* ThreadManagementService.ThreadManagementService;
    const tell = Effect.fn("AgentFeed.tell")(function* (post: FeedPost) {
      if (post.threadId === null) return yield* feed.markTold(post.id);
      const shell = yield* threads.getThreadShell(post.threadId);
      // A thread deleted since it asked has nobody left to tell.
      if (shell === null) return yield* feed.markTold(post.id);
      yield* threads.sendToThread({
        projectId: shell.projectId,
        threadId: post.threadId,
        // The same ids on a retry, so an answer is never delivered twice.
        commandId: CommandId.make(`feed-answer:${post.id}`),
        messageId: MessageId.make(`feed-answer-message:${post.id}`),
        text: answersMessage(post),
        attachments: [],
        mode: "queue",
        createdBy: "user",
        creationSource: "server",
      });
      yield* feed.markTold(post.id);
    });
    yield* feed.untold.pipe(
      Stream.runForEach((posts) =>
        Effect.forEach(
          posts,
          (post) =>
            tell(post).pipe(
              Effect.catchCause((cause) =>
                Effect.logWarning("agent-feed.tell-failed", { postId: post.id, cause }),
              ),
            ),
          { discard: true },
        ),
      ),
      Effect.forkScoped,
    );
  }),
);
