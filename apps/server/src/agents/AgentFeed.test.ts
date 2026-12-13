import { MemberId, type FeedAsk, type FeedPost } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { answersMessage, askedOf, askSettled } from "./AgentFeed.ts";

const ask = (overrides: Partial<FeedAsk>): FeedAsk => ({
  id: "a1",
  prompt: "When should it go out?",
  to: [],
  needs: "any",
  input: {
    kind: "choice",
    options: [
      { id: "o1", label: "Today" },
      { id: "o2", label: "Tomorrow" },
    ],
  },
  ...overrides,
});

const post = (asks: FeedAsk[], answers: FeedPost["answers"]): FeedPost => ({
  id: "p1",
  agent: "release",
  threadId: null,
  createdAt: "2026-12-13T12:00:00.000Z",
  priority: "today",
  title: "Ship v2.8.0?",
  body: "",
  attachments: [],
  asks,
  blocks: [],
  due: null,
  fallback: null,
  answers,
  resolvedAt: null,
});

const by = (answers: Record<string, string>): FeedPost["answers"] => ({
  a1: Object.fromEntries(
    Object.entries(answers).map(([name, value], index) => [
      MemberId.make("member-" + index),
      { value, name, time: "2026-12-13T12:05:00.000Z" },
    ]),
  ),
});

it("waits for everyone an ask names, however each of them wrote their name", () => {
  const everyone = ask({ to: ["Pascal Ordano", "mateo"], needs: "all" });
  expect(askedOf(everyone, "pascal")).toBe(true);
  expect(askedOf(everyone, "Julia")).toBe(false);
  expect(askSettled(post([everyone], by({ Pascal: "o1" })), everyone)).toBe(false);
  expect(askSettled(post([everyone], by({ Pascal: "o1", "Mateo Costa": "o2" })), everyone)).toBe(
    true,
  );
});

it("settles an ask for nobody in particular with the first answer", () => {
  const anyone = ask({});
  expect(askedOf(anyone, "Sofia")).toBe(true);
  expect(askSettled(post([anyone], {}), anyone)).toBe(false);
  expect(askSettled(post([anyone], by({ Sofia: "o2" })), anyone)).toBe(true);
});

it("tells the agent the labels people picked, not option ids", () => {
  const message = answersMessage(post([ask({})], by({ Sofia: "o2", Julia: "After the holidays" })));
  expect(message).toContain("- Sofia: Tomorrow");
  expect(message).toContain("- Julia: After the holidays");
});
