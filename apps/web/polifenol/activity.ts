import { nodeFor, pullRequests, type PullRequest } from "./factory";

// A lane owns one short-lived pair of workers. Keep the original PRs available
// for human decisions while independent work moves through the demo.
const lanes = [
  [
    "Orchestrator",
    "automation",
    "Deduplicate webhook deliveries",
    "triggers/webhook.ts",
    "tests/webhook.spec.ts",
  ],
  [
    "Analytics Engineer",
    "data",
    "Partition weekly cohorts",
    "models/cohorts.sql",
    "tests/cohorts.yml",
  ],
  [
    "Checkout Dev",
    "storefront",
    "Recover an expired cart",
    "cart/Restore.tsx",
    "cart/Restore.test.tsx",
  ],
  ["Build Agent", "infra", "Cache preview builds", "ci/preview.yml", "ci/cache.sh"],
  ["Support Writer", "help", "Publish refund timelines", "billing/refunds.md", "help/index.json"],
  ["Edge Ops", "edge", "Normalize redirect paths", "rules/redirect.ts", "tests/redirect.ts"],
  ["Backend", "reports", "Stream large exports", "api/stream.ts", "tests/stream.spec.ts"],
  ["Lifecycle", "growth", "Send onboarding reminders", "emails/reminder.tsx", "tests/reminder.ts"],
  ["Reconciliation", "finance", "Round fractional credits", "lib/credits.ts", "tests/credits.ts"],
  ["Designer", "design", "Increase focus contrast", "tokens/focus.css", "stories/Focus.tsx"],
] as const;

export const stepMs = 2200;
const cycle = lanes.length * 2;
const firstNumber = 850;
const mergeStep = 15;
export type Run = {
  pr: PullRequest;
  writer: string;
  reviewer: string;
  age: number;
  merged: boolean;
};

function runAt(number: number, tick: number): Run {
  const index = number - firstNumber;
  const [agent, repo, title, path, test] = lanes[index % lanes.length]!;
  const age = Math.min(mergeStep, tick - index * 2);
  const merged = age === mergeStep;
  const writer = "Patch " + number;
  const reviewer = "Check " + number;
  function change(file: string, progress: number, lines: number) {
    const amount = Math.min(1, progress / 5);
    return {
      path: file,
      additions: Math.ceil(amount * lines),
      deletions: Math.floor(amount * (number % 9)),
    };
  }
  const files = [change(path, age + 1, 16 + (number % 27))];
  if (age >= 5) files.push(change(test, age - 4, 10 + (number % 19)));
  const pr = {
    number,
    title,
    files,
    author: agent,
    activeAgent: agent,
    agents: [agent],
    repo: "flode/" + repo,
    branch: "agent/" + repo + "-" + number,
    base: "main",
    color: nodeFor(agent).color,
    opened: Math.floor(((tick - index * 2) * stepMs) / 1000) + "s ago",
    summary: title + " · " + path,
    status: merged ? "Merged" : age >= 12 ? "Approved" : age >= 5 ? "In review" : "Draft",
  };
  return { pr, age, writer, reviewer, merged };
}

// Derive the same frame after pause, restoration or navigation back to an old PR.
// Only the current lanes and a bounded tail of recent merges need to be rendered.
export function activityAt(tick: number) {
  const latest = firstNumber + Math.floor(tick / 2);
  const runs = Array.from({ length: lanes.length + 8 }, (_, i) => latest - i)
    .filter((number) => number >= firstNumber)
    .map((number) => runAt(number, tick));
  const current = runs.slice(0, lanes.length);
  const open = [
    ...pullRequests,
    ...current
      .filter((run) => !run.merged)
      .map((run) => run.pr)
      .reverse(),
  ];
  const merged = runs.filter((run) => run.merged).map((run) => run.pr);
  function lookup(number: number) {
    if (number < firstNumber || number > latest) return undefined;
    return runs.find((run) => run.pr.number === number) ?? runAt(number, tick);
  }
  return { tick, current, open, merged, lookup };
}

export type Activity = ReturnType<typeof activityAt>;
export const initialTick = cycle + 6;

// Retain the timestamps of earlier runs when playback pauses or the tab is closed.
export type Playback = {
  tick: number;
  starts: { tick: number; time: number }[];
};

export function playbackAt(tick: number, now: number): Playback {
  return { tick, starts: [{ tick: 0, time: now - tick * stepMs }] };
}

export function frameTime(playback: Playback, tick: number) {
  const start = playback.starts.findLast((segment) => segment.tick <= tick)!;
  return start.time + (tick - start.tick) * stepMs;
}

export function advance(playback: Playback, now: number): Playback {
  const tick = playback.tick + 1;
  const starts =
    Math.abs(now - frameTime(playback, tick)) > 500
      ? [...playback.starts, { tick, time: now }]
      : playback.starts;
  return { tick, starts };
}

// The graph only paints the current lanes. A conversation also needs past merges.
export function agentRuns(name: string, tick: number) {
  const lane = lanes.findIndex(([author]) => author === name);
  if (lane < 0) return [];
  const runs = [];
  for (let index = lane; index * 2 <= tick; index += lanes.length) {
    runs.push({ start: index * 2, run: runAt(firstNumber + index, tick) });
  }
  return runs;
}
