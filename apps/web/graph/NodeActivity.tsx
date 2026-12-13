import { turnChanges, turnHasChanges } from "@t3tools/client-runtime/state/thread-repositories";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { PullRequestState, ThreadId, ThreadPullRequestLink } from "@t3tools/contracts";
import { fileDisplayName } from "@t3tools/shared/path";
import { useGT, useMessages } from "gt-react";
import { Bot, Check } from "lucide-react";
import { useOpenInSystemBrowser } from "../src/browser/useOpenInSystemBrowser";
import { resolvePullRequestState } from "../src/components/pullRequest/pullRequestPresentation";
import { PullRequestGlyph } from "../src/components/pullRequest/pullRequestIcons";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../src/components/ui/tooltip";
import {
  useQuietThreadProjection,
  useQuietThreadShell,
  useQuietThreadVisibleTurnItems,
  useThreadCheckpointSummaries,
} from "../src/state/entities";
import { useLinkedThreadPullRequestSummary } from "../src/state/pullRequests";
import type { Node } from "./factory";
import { reveal, WorkBranch } from "./WorkBranch";

type LinkedPull = { link: ThreadPullRequestLink; session: EnvironmentThreadShell };
export type Sessions = ReadonlyMap<ThreadId, EnvironmentThreadShell>;

export function linkedPulls(node: Node, server: string, sessions: Sessions) {
  const pulls = new Map<string, LinkedPull>();
  for (const run of node.runs) {
    if (run.environment !== server || !run.thread) continue;
    const session = sessions.get(run.thread);
    if (!session) continue;
    for (const link of session.pullRequests) {
      if (link.source === "stack-dismissed") continue;
      const previous = pulls.get(link.url)?.link;
      if (
        !previous ||
        (link.snapshot?.syncedAt ?? link.linkedAt) >
          (previous.snapshot?.syncedAt ?? previous.linkedAt)
      )
        pulls.set(link.url, { link, session });
    }
  }
  return [...pulls.values()].sort((a, b) =>
    (b.link.snapshot?.updatedAt ?? b.link.linkedAt).localeCompare(
      a.link.snapshot?.updatedAt ?? a.link.linkedAt,
    ),
  );
}

export function PullLabel({
  number,
  state,
  draft,
  base,
  extra = 0,
}: {
  number: number;
  state: PullRequestState | undefined;
  draft: boolean;
  base?: string | undefined;
  extra?: number;
}) {
  const resolve = useMessages();
  const display = state && resolvePullRequestState({ state, isDraft: draft }, resolve);
  const Icon = display?.Icon ?? PullRequestGlyph.link;
  return (
    <span
      key={display?.label}
      className={`graph-pull flex min-w-0 items-center gap-1 whitespace-nowrap font-semibold tabular-nums ${state === "merged" ? "graph-merge" : ""} ${display?.toneClassName ?? "text-muted"}`}
    >
      <Icon size={13} className="shrink-0" />#{number}
      <span className="truncate">{display?.label}</span>
      {base && <span className="truncate text-muted">→ {base}</span>}
      {extra > 0 && <span className="text-muted">+{extra}</span>}
    </span>
  );
}

export function LinkedPullBadge({ pulls, expanded }: { pulls: LinkedPull[]; expanded: boolean }) {
  const { link, session } = pulls[0]!;
  const open = useOpenInSystemBrowser(session.environmentId);
  const pr =
    useLinkedThreadPullRequestSummary(session.environmentId, session.projectId, link) ??
    link.snapshot;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            className="flex max-w-full items-center gap-1 rounded-md bg-canvas px-1 py-0.5 text-[11px] hover:underline"
            onClick={() => void open(link.url)}
          />
        }
      >
        <PullLabel
          number={link.number}
          state={pr?.state}
          draft={!!pr?.isDraft}
          base={expanded || pr?.state === "merged" ? pr?.baseBranch : undefined}
          extra={pulls.length - 1}
        />
      </TooltipTrigger>
      <TooltipPopup>
        {pulls.map(({ link: item }) => (
          <div key={item.url}>
            {item.repository} #{item.number} ·{" "}
            {item.url === link.url ? pr?.title : item.snapshot?.title}
          </div>
        ))}
      </TooltipPopup>
    </Tooltip>
  );
}

export function FileChange({
  paths,
  additions,
  deletions,
  zoom,
  compact = false,
}: {
  zoom?: number | undefined;
  compact?: boolean;
  paths: string[];
  additions?: number | undefined;
  deletions?: number | undefined;
}) {
  return (
    <span
      className={`flex max-w-full items-center rounded-md bg-canvas px-1 py-0.5 font-mono text-[11px] leading-4 font-semibold tabular-nums ${zoom && !compact ? "flex-col gap-1" : "gap-1.5"}`}
    >
      <Tooltip>
        <TooltipTrigger render={<span className="max-w-full truncate font-normal text-muted" />}>
          {paths.map(fileDisplayName).join(", ")}
        </TooltipTrigger>
        <TooltipPopup variant="path">{paths.join("\n")}</TooltipPopup>
      </Tooltip>
      <span style={{ opacity: zoom ? reveal(zoom, 2.7, 3.2) : 1 }}>
        <span
          key={paths.join() + ":" + additions + ":" + deletions}
          className="graph-change flex gap-1.5"
        >
          {additions !== undefined && <span className="text-accent">+{additions}</span>}
          {deletions !== undefined && <span className="text-deletion">−{deletions}</span>}
        </span>
      </span>
    </span>
  );
}

export function SessionActivity({
  session,
  pulls,
  zoom,
}: {
  session: EnvironmentThreadShell;
  pulls: LinkedPull[];
  zoom: number;
}) {
  const gt = useGT();
  const ref = { environmentId: session.environmentId, threadId: session.id };
  const projection = useQuietThreadProjection(ref)?.projection;
  const link = pulls.find((pull) => pull.session.id === session.id)?.link;
  const pr =
    useLinkedThreadPullRequestSummary(session.environmentId, session.projectId, link ?? null) ??
    link?.snapshot;
  const merged = pr?.state === "merged";
  const runId = session.runtime?.activeRunId ?? session.latestRun?.runId;
  const tasks = projection?.subagents;
  const task =
    tasks?.findLast((item) => item.status === "running" || item.status === "pending") ??
    tasks?.findLast((item) => item.runId === runId);
  const child = useQuietThreadShell(
    task?.remoteChild ??
      (task?.childThreadId
        ? { environmentId: session.environmentId, threadId: task.childThreadId }
        : null),
  );
  const running = !!session.runtime?.activeRunId;
  const replying = task?.status === "completed";
  const working = task?.status === "running" || task?.status === "pending";
  const change = projection?.visibleTurnItems.findLast(
    ({ item }) =>
      item.runId === runId && item.type === "file_change" && item.status === "completed",
  )?.item;
  const stage = () => {
    switch (task?.status) {
      case "pending":
        return gt`Spawned`;
      case "running":
        return gt`Working`;
      case "waiting":
        return gt`Waiting`;
      case "completed":
        return gt`Completed`;
      case "failed":
        return gt`Failed`;
      case "interrupted":
      case "cancelled":
        return gt`Stopped`;
      default:
        return running ? gt`Working` : gt`Idle`;
    }
  };
  return (
    <>
      {pulls.length > 0 && <LinkedPullBadge pulls={pulls} expanded={true} />}
      <WorkBranch
        zoom={zoom}
        first={{
          id: session.id,
          name: session.title,
          icon: Bot,
          active: running,
          files: <FileActivity session={session} zoom={zoom} />,
        }}
        second={
          task
            ? {
                id: task.id,
                name: task.title || child?.title || task.remoteChild?.title || gt`Subagent`,
                icon: replying ? Check : Bot,
                active: working,
                files: child && <FileActivity session={child} zoom={zoom} />,
              }
            : undefined
        }
        stage={stage()}
        replying={replying}
        signal={
          merged
            ? link?.url
            : task && (working || replying)
              ? task.id + task.status
              : running
                ? (change?.id ?? runId)
                : undefined
        }
        branch={pr ? pr.headBranch + " → " + pr.baseBranch : (session.branch ?? undefined)}
        merged={merged}
      />
    </>
  );
}

export function FileActivity({
  session,
  zoom,
}: {
  session: EnvironmentThreadShell;
  zoom?: number;
}) {
  const ref = { environmentId: session.environmentId, threadId: session.id };
  const runId = session.runtime?.activeRunId;
  const items = useQuietThreadVisibleTurnItems(runId ? ref : null);
  const checkpoints = useThreadCheckpointSummaries(runId ? null : ref);
  if (runId) {
    const change = items.findLast(
      ({ item }) =>
        item.type === "file_change" && item.runId === runId && item.status === "completed",
    )?.item;
    if (change?.type !== "file_change") return null;

    const paths = change.changes?.length
      ? change.changes.map((file) => file.path)
      : [change.fileName];

    return (
      <FileChange
        zoom={zoom}
        paths={paths}
        additions={change.additions}
        deletions={change.deletions}
      />
    );
  }
  const last = checkpoints.findLast((turn) => turn.status !== "stale" && turnHasChanges(turn));
  if (!last) return null;
  const changes = turnChanges(last);
  const files = [
    ...changes.rootFiles,
    ...changes.repositories.flatMap((repo) =>
      repo.files.map((file) => ({ ...file, path: repo.name + "/" + file.path })),
    ),
  ];
  return files
    .slice(0, 3)
    .map((file) => (
      <FileChange
        zoom={zoom}
        compact={files.length > 1}
        key={file.path}
        paths={[file.path]}
        additions={file.additions}
        deletions={file.deletions}
      />
    ));
}
