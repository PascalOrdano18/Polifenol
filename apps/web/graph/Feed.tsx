import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type {
  FeedAsk,
  FeedAttachment,
  FeedMediaName,
  FeedPost,
  FeedValue,
} from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import {
  Bot,
  Check,
  CircleDashed,
  Clock3,
  ExternalLink,
  Hand,
  Maximize2,
  MessageSquare,
  MousePointerClick,
  Undo2,
  X,
} from "lucide-react";
import { useState } from "react";

import { useAssetUrlState } from "../src/assets/assetUrls";
import { feedEnvironment } from "../src/state/feed";
import { useEnvironmentQuery } from "../src/state/query";
import { useAtomCommand } from "../src/state/use-atom-command";
import { buildThreadRouteParams } from "../src/threadRoutes";
import { formatRelativeTimeLabel } from "../src/timestampFormat";
import { useFactory } from "./context";
import { agentNode } from "./factory";
import {
  askDone,
  describeValue,
  isFor,
  orderPosts,
  type Order,
  postState,
  type PostState,
  type Reader,
  waitingFor,
} from "./feedPosts";
import { Identity } from "./Identity";

const filters = ["All", "Needs you", "Waiting on others", "Updates"] as const;
type Filter = (typeof filters)[number];
const shownIn: Record<Filter, PostState[]> = {
  All: ["mine", "others", "update", "answered"],
  "Needs you": ["mine"],
  "Waiting on others": ["others"],
  Updates: ["update"],
};

type Zoom = (image: { name: FeedMediaName; alt: string }) => void;

/** The feed of the graph's server, and who reads it. Null while it loads. */
export function useFeed() {
  const { environmentId, members } = useFactory();
  const live = useEnvironmentQuery(feedEnvironment.live({ environmentId, input: {} }));
  const me = members?.members.find((member) => member.id === members.me);
  const reader: Reader | null = me ? { id: me.id, name: me.displayName } : null;
  const posts = live.data?.posts ?? null;
  return {
    posts,
    reader,
    error: live.error,
    needsReader: posts?.filter((post) => postState(post, reader) === "mine").length ?? 0,
  };
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join("");
}

function Face({ name, size = 20, dim }: { name: string; size?: number; dim?: boolean }) {
  return (
    <span
      role="img"
      aria-label={name}
      className="grid shrink-0 place-items-center rounded-full bg-hover font-semibold text-ink"
      style={{ width: size, height: size, fontSize: size * 0.42, opacity: dim ? 0.45 : 1 }}
    >
      {initials(name)}
    </span>
  );
}

function MediaImage({
  name,
  alt,
  className,
}: {
  name: FeedMediaName;
  alt: string;
  className: string;
}) {
  const { environmentId } = useFactory();
  const asset = useAssetUrlState(environmentId, { _tag: "feed-media", name });
  // The frame keeps its place while the signed address is made, so the post doesn't jump.
  return asset._tag === "Success" ? (
    <img src={asset.url} alt={alt} className={className} />
  ) : (
    <span role="img" aria-label={alt} className={`${className} aspect-video bg-hover`} />
  );
}

function MediaVideo({ name }: { name: FeedMediaName }) {
  const { environmentId } = useFactory();
  const asset = useAssetUrlState(environmentId, { _tag: "feed-media", name });
  return (
    <video
      controls
      // The first frame is the preview, which needs the file's metadata.
      preload="metadata"
      src={asset._tag === "Success" ? asset.url : undefined}
      className="block aspect-video w-full rounded-lg border border-line bg-black"
    />
  );
}

function mediaKey(item: FeedAttachment) {
  if (item.kind === "image" || item.kind === "video") return item.media;
  if (item.kind === "link") return item.url;
  if (item.kind === "html") return item.title;
  return item.kind + (item.kind === "table" ? item.columns.join() : "");
}

function Media({ item, zoom }: { item: FeedAttachment; zoom: Zoom }) {
  if (item.kind === "image")
    return (
      <figure>
        <button
          className="block w-full overflow-hidden rounded-lg border border-line"
          aria-label={"Enlarge image: " + item.alt}
          onClick={() => zoom({ name: item.media, alt: item.alt })}
        >
          <MediaImage name={item.media} alt={item.alt} className="block w-full" />
        </button>
        {item.caption && (
          <figcaption className="mt-1.5 text-xs text-muted">{item.caption}</figcaption>
        )}
      </figure>
    );
  if (item.kind === "video")
    return (
      <figure>
        <MediaVideo name={item.media} />
        {item.caption && (
          <figcaption className="mt-1.5 text-xs text-muted">{item.caption}</figcaption>
        )}
      </figure>
    );
  if (item.kind === "link")
    return (
      <a
        href={item.url}
        target="_blank"
        rel="noreferrer"
        className="flex w-full items-center gap-2 rounded-lg border border-line px-3 py-2 text-xs transition-colors hover:bg-hover/55"
      >
        <ExternalLink size={14} className="shrink-0 text-muted" />
        <span className="min-w-0 flex-1 truncate font-semibold">{item.label}</span>
        <span className="max-w-[45%] shrink-0 truncate text-muted">
          {item.url.replace(/^https?:\/\//, "")}
        </span>
      </a>
    );
  if (item.kind === "html")
    return (
      <div className="overflow-hidden rounded-lg border border-line">
        <div className="flex items-center gap-2 border-b border-line bg-canvas px-3 py-1.5 text-xs text-muted">
          <span className="mr-auto truncate font-medium text-ink">{item.title}</span>
          {item.interactive && (
            <span className="flex items-center gap-1">
              <MousePointerClick size={13} /> Interactive
            </span>
          )}
        </div>
        {/* Agent HTML never shares our origin; scripts run only when the post asks for them. */}
        <iframe
          title={item.title}
          srcDoc={item.html}
          sandbox={item.interactive ? "allow-scripts" : ""}
          className="block w-full bg-white"
          style={{ height: item.height }}
        />
      </div>
    );
  if (item.kind === "table")
    return (
      <figure>
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-canvas text-muted">
                {item.columns.map((column) => (
                  <th key={column} className="px-3 py-2 font-medium whitespace-nowrap">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {item.rows.map((row) => (
                <tr key={row.join("\u0000")} className="border-t border-line">
                  {item.columns.map((column, index) => (
                    <td key={column} className="px-3 py-2 whitespace-nowrap tabular-nums">
                      {row[index]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {item.caption && (
          <figcaption className="mt-1.5 text-xs text-muted">{item.caption}</figcaption>
        )}
      </figure>
    );
  return (
    <ul className="grid gap-x-4 gap-y-1.5 text-[13px] sm:grid-cols-2">
      {item.items.map((check) => (
        <li key={check.label} className="flex items-center gap-2">
          {check.ok ? (
            <Check size={14} className="shrink-0 text-accent" />
          ) : (
            <CircleDashed size={14} className="shrink-0 text-warning" />
          )}
          <span className={check.ok ? "" : "text-warning"}>{check.label}</span>
        </li>
      ))}
    </ul>
  );
}

function Mark({ on, square }: { on: boolean; square?: boolean | undefined }) {
  return (
    <span
      className={`grid size-4 shrink-0 place-items-center border ${square ? "rounded" : "rounded-full"} ${on ? "border-accent bg-accent text-panel" : "border-wire"}`}
    >
      {on && <Check size={11} strokeWidth={3.2} />}
    </span>
  );
}

function Field({
  ask,
  value,
  change,
  zoom,
}: {
  ask: FeedAsk;
  value: FeedValue | undefined;
  change: (value: FeedValue | undefined) => void;
  zoom: Zoom;
}) {
  const { input } = ask;
  const [other, setOther] = useState("");
  const [custom, setCustom] = useState(false);
  if (input.kind === "text")
    return (
      <textarea
        aria-label={ask.prompt}
        value={typeof value === "string" ? value : ""}
        onChange={(event) => change(event.target.value)}
        placeholder={input.placeholder}
        rows={input.draft ? Math.min(12, input.draft.split("\n").length + 4) : 2}
        className="w-full resize-y rounded-lg border border-line bg-canvas px-3 py-2.5 leading-relaxed outline-none focus:border-accent"
      />
    );
  if (input.kind === "range") {
    const current = typeof value === "number" ? value : input.suggested;
    return (
      <div className="flex items-center gap-4">
        <output className="w-16 text-2xl font-semibold tracking-tight tabular-nums">
          {current}
          <span className="text-sm text-muted">{input.unit}</span>
        </output>
        <input
          type="range"
          aria-label={ask.prompt}
          min={input.min}
          max={input.max}
          step={input.step}
          value={current}
          onChange={(event) => change(Number(event.target.value))}
          className="min-w-0 flex-1"
        />
        <button
          className="text-xs text-muted hover:text-ink"
          onClick={() => change(input.suggested)}
        >
          Suggested {input.suggested}
          {input.unit}
        </button>
      </div>
    );
  }
  const multiple = input.multiple;
  const picked = typeof value === "object" ? value : [];
  const isOn = (id: string) => (multiple ? picked.includes(id) : !custom && value === id);
  function pick(id: string) {
    if (!multiple) {
      setCustom(false);
      change(id);
      return;
    }
    const next = picked.includes(id) ? picked.filter((item) => item !== id) : [...picked, id];
    change(next.length ? next : undefined);
  }
  const visual = input.options.some((option) => option.image);
  return (
    <div
      role={multiple ? "group" : "radiogroup"}
      aria-label={ask.prompt}
      className={visual ? "grid gap-2.5 sm:grid-cols-2" : "grid gap-1.5"}
    >
      {input.options.map((option) => {
        const on = isOn(option.id);
        const image = option.image;
        return (
          <div
            key={option.id}
            className={`relative rounded-lg border transition-colors ${on ? "border-accent bg-accent/6" : "border-line hover:bg-hover/45"}`}
          >
            <button
              role={multiple ? "checkbox" : "radio"}
              aria-checked={on}
              className="flex w-full flex-col text-left"
              onClick={() => pick(option.id)}
            >
              {image && (
                <MediaImage
                  name={image}
                  alt=""
                  className="block w-full rounded-t-[7px] border-b border-line"
                />
              )}
              <span className="flex w-full items-start gap-2.5 px-3 py-2.5">
                <span className="mt-0.5">
                  <Mark on={on} square={multiple} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{option.label}</span>
                  {option.detail && (
                    <span className="mt-0.5 block text-xs text-muted">{option.detail}</span>
                  )}
                </span>
                {option.recommended && (
                  <span className="shrink-0 rounded-full bg-hover px-2 py-0.5 text-[11px] font-medium text-muted">
                    Suggested
                  </span>
                )}
              </span>
            </button>
            {image && (
              <button
                className="tool absolute top-2 right-2 size-7 border border-line bg-panel text-muted hover:text-ink"
                aria-label={"Enlarge " + option.label}
                onClick={() => zoom({ name: image, alt: option.label })}
              >
                <Maximize2 />
              </button>
            )}
          </div>
        );
      })}
      {input.other && !multiple && (
        <label
          className={`flex items-center gap-2.5 rounded-lg border px-3 py-1 transition-colors ${visual ? "sm:col-span-2" : ""} ${custom ? "border-accent bg-accent/6" : "border-line"}`}
        >
          <Mark on={custom} />
          <input
            value={other}
            placeholder={input.other}
            aria-label={input.other}
            className="min-w-0 flex-1 bg-transparent py-1.5 outline-none placeholder:text-muted"
            onFocus={() => {
              setCustom(true);
              change(other.trim() || undefined);
            }}
            onChange={(event) => {
              setOther(event.target.value);
              setCustom(true);
              change(event.target.value.trim() || undefined);
            }}
          />
        </label>
      )}
    </div>
  );
}

function AskBlock({
  post,
  ask,
  reader,
  draft,
  change,
  zoom,
}: {
  post: FeedPost;
  ask: FeedAsk;
  reader: Reader | null;
  draft: FeedValue | undefined;
  change: (value: FeedValue | undefined) => void;
  zoom: Zoom;
}) {
  const given = post.answers[ask.id] ?? {};
  const done = askDone(post, ask);
  const mine = isFor(ask, reader);
  const editable = !done && mine && reader !== null && !given[reader.id];
  const pending = waitingFor(post, ask);
  return (
    <div className="py-3.5 first:pt-0 last:pb-0">
      <div className="mb-2 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{ask.prompt}</p>
          {ask.detail && <p className="mt-0.5 text-xs text-muted">{ask.detail}</p>}
        </div>
        {ask.to.length > 0 && (ask.to.length > 1 || !mine) && (
          <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted">
            {ask.to.length > 1 && (ask.needs === "all" ? "Everyone" : "Anyone")}
            <span className="flex -space-x-1">
              {ask.to.map((person) => (
                <span key={person} className="rounded-full ring-2 ring-panel">
                  <Face name={person} dim={pending.includes(person)} />
                </span>
              ))}
            </span>
          </span>
        )}
      </div>
      {Object.entries(given).map(([member, answer]) => (
        <p key={member} className="mb-1.5 flex items-start gap-2 text-[13px]">
          <Face name={answer.name} size={18} />
          <span className="min-w-0 whitespace-pre-line">
            <span className="text-muted">{member === reader?.id ? "You" : answer.name} · </span>
            {describeValue(ask, answer.value) || <span className="text-muted">Nothing to add</span>}
          </span>
        </p>
      ))}
      {editable ? (
        <Field {...{ ask, change, zoom }} value={draft} />
      ) : (
        !done && (
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <Clock3 size={13} />
            Waiting for {pending.join(ask.needs === "all" ? " and " : " or ") || "an answer"}
          </p>
        )
      )}
    </div>
  );
}

function initialDraft(post: FeedPost) {
  const draft: Record<string, FeedValue | undefined> = {};
  for (const ask of post.asks) {
    if (ask.input.kind === "range") draft[ask.id] = ask.input.suggested;
    if (ask.input.kind === "text") draft[ask.id] = ask.input.draft ?? "";
  }
  return draft;
}

function PostCard({
  post,
  state,
  reader,
  zoom,
}: {
  post: FeedPost;
  state: PostState;
  reader: Reader | null;
  zoom: Zoom;
}) {
  const { environmentId, graph } = useFactory();
  const send = useAtomCommand(feedEnvironment.answer, { reportFailure: false });
  const allowed = useAtomValue(feedEnvironment.answer.permissionAtom(environmentId));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(() => initialDraft(post));
  const [open, setOpen] = useState(false);
  const agent = [...graph.agents.values()].find(
    (item) => item.id === post.agent || item.name.toLowerCase() === post.agent.toLowerCase(),
  );
  const mine = post.asks.filter(
    (ask) => !askDone(post, ask) && isFor(ask, reader) && !post.answers[ask.id]?.[reader!.id],
  );
  const optional = (ask: FeedAsk) => ask.input.kind === "text" && !ask.input.draft;
  const ready = mine.every((ask) => optional(ask) || (draft[ask.id] ?? "") !== "");
  // An answered post already started its agent again, so it stays as it is.
  const canTakeBack =
    state !== "answered" &&
    reader !== null &&
    post.asks.some((ask) => post.answers[ask.id]?.[reader.id]);
  const collapsed = state === "answered" && !open;
  async function answer(values: Record<string, FeedValue | null>) {
    setBusy(true);
    setError(null);
    const result = await send({ environmentId, input: { postId: post.id, values } });
    setBusy(false);
    if (result._tag === "Success") return;
    const cause = squashAtomCommandFailure(result);
    setError(cause instanceof Error ? cause.message : String(cause));
  }
  return (
    <article
      data-post={post.id}
      className={`rounded-xl border bg-panel ${state === "mine" ? "border-wire shadow-xs" : "border-line"}`}
    >
      <header className="flex items-center gap-2.5 px-4 pt-3.5">
        {agent ? (
          <Identity node={agentNode(agent)} size={32} tile />
        ) : (
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-hover text-muted">
            <Bot size={17} />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{agent?.name ?? post.agent}</p>
          <p className="truncate text-xs text-muted">{formatRelativeTimeLabel(post.createdAt)}</p>
        </div>
        {state === "answered" ? (
          <span className="flex items-center gap-1 text-xs font-medium text-accent">
            <Check size={13} /> Answered
          </span>
        ) : (
          <>
            {post.due && (
              <span className="hidden items-center gap-1 text-xs text-muted min-[480px]:flex">
                <Clock3 size={13} /> Due {post.due}
              </span>
            )}
            {state !== "update" && (post.blocks.length > 0 || post.priority === "blocking") && (
              <span className="rounded-full bg-notice px-2 py-0.5 text-[11px] font-semibold text-warning">
                {post.blocks.length === 0
                  ? "Blocking"
                  : `Blocks ${post.blocks.length} ${post.blocks.length === 1 ? "agent" : "agents"}`}
              </span>
            )}
          </>
        )}
      </header>
      <div className="px-4 pt-3 pb-4">
        <h2 className="text-[15px] leading-snug font-semibold tracking-tight">{post.title}</h2>
        {!collapsed && (
          <>
            <p className="mt-1.5 leading-relaxed whitespace-pre-line text-ink/85">{post.body}</p>
            {post.attachments.length > 0 && (
              <div className="mt-3 grid gap-2.5">
                {post.attachments.map((item) => (
                  <Media key={mediaKey(item)} {...{ item, zoom }} />
                ))}
              </div>
            )}
          </>
        )}
        {post.asks.length > 0 && (
          <div
            className={`mt-3.5 divide-y divide-line ${collapsed ? "" : "border-t border-line pt-3.5"}`}
          >
            {post.asks.map((ask) => (
              <AskBlock
                key={ask.id}
                {...{ post, ask, reader, zoom }}
                draft={draft[ask.id]}
                change={(value) => setDraft((current) => ({ ...current, [ask.id]: value }))}
              />
            ))}
          </div>
        )}
        {state === "answered" && (
          <p className="mt-3 flex items-start gap-2 rounded-lg bg-accent/8 px-3 py-2 text-[13px]">
            <Check size={14} className="mt-0.5 shrink-0 text-accent" />
            {post.threadId
              ? `The answers were sent to ${agent?.name ?? post.agent}, which picks the work up from there.`
              : `${agent?.name ?? post.agent} reads the answers when it next runs.`}
          </p>
        )}
        {state !== "answered" && post.fallback && (
          <p className="mt-3 flex items-start gap-1.5 text-xs text-muted">
            <Clock3 size={13} className="mt-px shrink-0" />
            {post.fallback}
          </p>
        )}
        <footer className="mt-3.5 flex flex-wrap items-center gap-2">
          {mine.length > 0 && (
            <button
              className="primary text-[13px] disabled:cursor-not-allowed disabled:opacity-40"
              disabled={!ready || busy || !allowed}
              onClick={() =>
                void answer(Object.fromEntries(mine.map((ask) => [ask.id, draft[ask.id] ?? ""])))
              }
            >
              Send to {agent?.name ?? post.agent}
            </button>
          )}
          {canTakeBack && (
            <button
              className="chip bg-transparent text-xs font-medium text-muted hover:text-ink"
              disabled={busy}
              onClick={() => {
                setDraft(initialDraft(post));
                void answer(Object.fromEntries(post.asks.map((ask) => [ask.id, null])));
              }}
            >
              <Undo2 size={13} /> Change my answer
            </button>
          )}
          {state === "answered" && (
            <button
              className="chip bg-transparent text-xs font-medium text-muted hover:text-ink"
              onClick={() => setOpen(!open)}
            >
              {open ? "Hide post" : "Show post"}
            </button>
          )}
          {error && (
            <span role="alert" className="text-xs text-deletion">
              {error}
            </span>
          )}
          {post.threadId && (
            <Link
              className="chip ml-auto bg-transparent text-xs font-medium text-muted hover:text-ink"
              to="/$environmentId/$threadId"
              params={buildThreadRouteParams({ environmentId, threadId: post.threadId })}
            >
              <MessageSquare size={13} /> Open thread
            </Link>
          )}
        </footer>
      </div>
    </article>
  );
}

const sections: [PostState, string][] = [
  ["mine", "Needs you"],
  ["others", "Waiting on others"],
  ["update", "Updates"],
  ["answered", "Answered"],
];

function Lightbox({
  image,
  close,
}: {
  image: { name: FeedMediaName; alt: string };
  close: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-label={image.alt}
      className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-6"
      onClick={close}
    >
      <MediaImage
        name={image.name}
        alt={image.alt}
        className="max-h-full max-w-full rounded-lg bg-white"
      />
      <button className="tool absolute top-4 right-4 bg-panel" aria-label="Close image">
        <X />
      </button>
    </div>
  );
}

export function Feed({ feed }: { feed: ReturnType<typeof useFeed> }) {
  const { posts, reader, error } = feed;
  const [filter, setFilter] = useState<Filter>("All");
  const [order, setOrder] = useState<Order>("Priority");
  const [image, zoom] = useState<{ name: FeedMediaName; alt: string } | null>(null);
  const states = new Map((posts ?? []).map((post) => [post.id, postState(post, reader)]));
  const count = (state: PostState) => [...states.values()].filter((item) => item === state).length;
  const shown = orderPosts(
    (posts ?? []).filter((post) => shownIn[filter].includes(states.get(post.id)!)),
    order,
    reader,
  );
  const badges: Partial<Record<Filter, number>> = {
    "Needs you": count("mine"),
    "Waiting on others": count("others"),
  };
  const card = (post: FeedPost) => (
    <PostCard key={post.id} state={states.get(post.id)!} {...{ post, reader, zoom }} />
  );
  return (
    <div
      className="absolute inset-0 z-10 overflow-y-auto bg-canvas scrollbar-gutter-both"
      aria-label="Feed"
    >
      <div className="mx-auto max-w-[712px] px-4 pt-5 pb-16">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="mr-auto text-xl font-semibold tracking-tight">Feed</h1>
          <div className="flex rounded-lg bg-hover/60 p-0.5 text-xs">
            {(["Priority", "Latest"] as const).map((item) => (
              <button
                key={item}
                className="segment h-7 aria-pressed:bg-panel aria-pressed:shadow-xs"
                aria-pressed={order === item}
                onClick={() => setOrder(item)}
              >
                {item}
              </button>
            ))}
          </div>
        </div>
        <div className="-mx-1 mt-3 flex gap-1 overflow-x-auto px-1 pb-1 text-xs">
          {filters.map((item) => (
            <button
              key={item}
              className="segment shrink-0 gap-1.5 rounded-full border border-transparent aria-pressed:border-line aria-pressed:bg-panel"
              aria-pressed={filter === item}
              onClick={() => setFilter(item)}
            >
              {item}
              {badges[item] !== undefined && (
                <span
                  className={`tabular-nums ${item === "Needs you" && badges[item] ? "font-semibold text-warning" : "text-muted"}`}
                >
                  {badges[item]}
                </span>
              )}
            </button>
          ))}
        </div>
        {posts === null ? (
          <p className="mt-16 text-center text-muted">{error ?? "Reading the feed…"}</p>
        ) : shown.length === 0 ? (
          <p className="mx-auto mt-16 flex max-w-sm flex-col items-center gap-2 text-center leading-6 text-muted">
            <Check size={22} className="text-accent" />
            {filter === "Needs you"
              ? "Nothing is waiting on you."
              : posts.length === 0
                ? "No posts yet. An agent posts here with its feed_post tool, once it is granted the feed in Connections."
                : "Nothing here right now."}
          </p>
        ) : order === "Latest" ? (
          <div className="mt-4 grid gap-3">{shown.map(card)}</div>
        ) : (
          sections.map(([state, label]) => {
            const group = shown.filter((post) => states.get(post.id) === state);
            if (!group.length) return null;
            return (
              <section key={state} aria-label={label}>
                <h3 className="flex items-center gap-1.5">
                  {state === "mine" && <Hand size={12} className="text-warning" />}
                  {label} · {group.length}
                </h3>
                <div className="grid gap-3">{group.map(card)}</div>
              </section>
            );
          })
        )}
      </div>
      {image && <Lightbox image={image} close={() => zoom(null)} />}
    </div>
  );
}
