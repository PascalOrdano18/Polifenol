import type { FeedAsk, FeedPost, FeedValue, MemberId } from "@t3tools/contracts";

/** Who is looking at the feed: the member this client is signed in as. */
export type Reader = { id: MemberId; name: string };

const same = (left: string, right: string) =>
  left.trim().toLowerCase() === right.trim().toLowerCase();
/** A first name stands for the full one, as the server matches them. */
const isPerson = (person: string, name: string) =>
  same(person, name) || same(person.split(" ")[0]!, name) || same(person, name.split(" ")[0]!);

export const isFor = (ask: FeedAsk, reader: Reader | null) =>
  reader !== null &&
  (ask.to.length === 0 || ask.to.some((person) => isPerson(person, reader.name)));

const answeredNames = (post: FeedPost, ask: FeedAsk) =>
  Object.values(post.answers[ask.id] ?? {}).map((answer) => answer.name);

export function askDone(post: FeedPost, ask: FeedAsk) {
  const names = answeredNames(post, ask);
  if (ask.needs === "any" || ask.to.length === 0) return names.length > 0;
  return ask.to.every((person) => names.some((name) => isPerson(person, name)));
}

/** The people an ask still needs, or nobody when it is for whoever sees it. */
export function waitingFor(post: FeedPost, ask: FeedAsk) {
  if (askDone(post, ask)) return [];
  const names = answeredNames(post, ask);
  return ask.to.filter((person) => !names.some((name) => isPerson(person, name)));
}

export type PostState = "mine" | "others" | "answered" | "update";

/** Where a post stands for the reader. */
export function postState(post: FeedPost, reader: Reader | null): PostState {
  if (!post.asks.length) return "update";
  if (post.resolvedAt !== null) return "answered";
  const mine = post.asks.some(
    (ask) => !askDone(post, ask) && isFor(ask, reader) && !post.answers[ask.id]?.[reader!.id],
  );
  return mine ? "mine" : "others";
}

const rank: Record<PostState, number> = { mine: 0, others: 1, update: 2, answered: 3 };
const weight: Record<FeedPost["priority"], number> = { blocking: 0, today: 1, fyi: 2 };

export type Order = "Priority" | "Latest";

// Priority puts what only this person can unblock first, then what blocks the most agents.
// Latest is the plain timeline.
export function orderPosts(list: readonly FeedPost[], order: Order, reader: Reader | null) {
  const latest = (a: FeedPost, b: FeedPost) => b.createdAt.localeCompare(a.createdAt);
  if (order === "Latest") return [...list].sort(latest);
  return [...list].sort(
    (a, b) =>
      rank[postState(a, reader)] - rank[postState(b, reader)] ||
      weight[a.priority] - weight[b.priority] ||
      b.blocks.length - a.blocks.length ||
      latest(a, b),
  );
}

export function describeValue(ask: FeedAsk, value: FeedValue) {
  const { input } = ask;
  if (input.kind === "range") return String(value) + input.unit;
  if (input.kind === "text") return String(value);
  const label = (id: string) => input.options.find((option) => option.id === id)?.label ?? id;
  return typeof value === "object" ? value.map(label).join(", ") : label(String(value));
}
