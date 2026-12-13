import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { turnChanges, turnHasChanges } from "@t3tools/client-runtime/state/thread-repositories";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type { ThreadPullRequestLink } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { ArrowLeft, Bot, ChevronRight, GitBranch, Network } from "lucide-react";
import { useState } from "react";

import { openCommandPalette } from "../commandPaletteBus";
import { graphUrl } from "../polifenolSession";
import {
  useProjects,
  useThreadCheckpointSummaries,
  useVisibleThreadShells,
} from "../state/entities";
import { useConnectedEnvironmentIds } from "../state/environments";
import { useLinkedThreadPullRequestSummary } from "../state/pullRequests";
import { buildThreadRouteParams } from "../threadRoutes";
import { resolveWindowTitleThreadStatus } from "./Sidebar.logic";
import { resolvePullRequestState } from "./pullRequest/pullRequestPresentation";
import { PullRequestGlyph } from "./pullRequest/pullRequestIcons";
import { Button } from "./ui/button";

type Session = EnvironmentThreadShell;
function reference(session: Session) {
  return { environmentId: session.environmentId, threadId: session.id };
}

function parentKey(session: Session) {
  if (session.delegatedFrom) return threadKey(session.delegatedFrom);
  const parent = session.lineage.parentThreadId;
  return parent ? threadKey({ environmentId: session.environmentId, threadId: parent }) : null;
}

function SessionPull({ session, link }: { session: Session; link: ThreadPullRequestLink }) {
  const resolve = useMessages();
  const pr =
    useLinkedThreadPullRequestSummary(session.environmentId, session.projectId, link) ??
    link.snapshot;
  const state = pr && resolvePullRequestState({ state: pr.state, isDraft: !!pr.isDraft }, resolve);
  const Icon = state?.Icon ?? PullRequestGlyph.link;
  return (
    <span
      className={`flex min-w-0 flex-wrap items-center gap-1.5 text-xs ${state?.toneClassName ?? "text-muted-foreground"}`}
    >
      <Icon size={14} />
      <span className="break-all">
        {link.repository} #{link.number}
      </span>
      {state?.label}
      {pr && (
        <code className="break-all">
          {pr.headBranch} → {pr.baseBranch}
        </code>
      )}
    </span>
  );
}

// Only the expanded node subscribes to the more expensive thread detail stream.
function SessionDetail({ session }: { session: Session }) {
  const gt = useGT();
  const ref = reference(session);
  const checkpoints = useThreadCheckpointSummaries(ref);
  const last = checkpoints.findLast((turn) => turn.status !== "stale" && turnHasChanges(turn));
  const changes = last && turnChanges(last);
  const files = changes && [
    ...changes.rootFiles,
    ...changes.repositories.flatMap((repo) =>
      repo.files.map((file) => ({ ...file, path: repo.name + "/" + file.path })),
    ),
  ];
  return (
    <div className="ml-12 space-y-2 py-2 text-xs">
      {session.branch && (
        <code className="flex items-center gap-1.5 break-all text-muted-foreground">
          <GitBranch size={13} />
          {session.branch}
        </code>
      )}
      {session.pendingBackgroundTasks.map((task) => (
        <div key={task.taskId} className="break-words">
          {task.description ?? task.kind}
        </div>
      ))}
      {changes && last && (
        <div>
          <span className="text-muted-foreground">
            {gt`Changes`} · #{last.checkpointTurnCount} · {changes.totals.count}
          </span>
          {files?.map((file) => (
            <div key={file.path} className="flex gap-2 py-0.5 font-mono">
              <span className="break-all">{file.path}</span>
              <span className="text-diff-addition-foreground">+{file.additions}</span>
              <span className="text-diff-deletion-foreground">−{file.deletions}</span>
            </div>
          ))}
        </div>
      )}
      <Button
        variant="outline"
        size="sm"
        render={<Link to="/$environmentId/$threadId" params={buildThreadRouteParams(ref)} />}
      >{gt`Open chat`}</Button>
    </div>
  );
}

export function PolifenolLive() {
  const gt = useGT();
  const resolve = useMessages();
  const projects = useProjects();
  const connected = useConnectedEnvironmentIds();
  const threads = useVisibleThreadShells();
  const [selected, select] = useState<string | null>(null);
  const [limit, setLimit] = useState(36);
  const sessions = threads.filter(
    (t) => !t.archivedAt && !t.deletedAt && connected.includes(t.environmentId),
  );
  const byKey = new Map(sessions.map((t) => [threadKey(reference(t)), t]));
  const children = new Map<string, Session[]>();
  const roots = sessions
    .filter((t) => {
      const parent = parentKey(t);
      if (!parent || !byKey.has(parent)) return true;
      const siblings = children.get(parent) ?? [];
      siblings.push(t);
      children.set(parent, siblings);
      return false;
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  function branch(session: Session, depth: number) {
    const key = threadKey(reference(session));
    const expanded = key === selected;
    const status = resolveThreadListStatus(session);
    const working = status === "preparing" || status === "working";
    const waiting = ["input", "approval", "request"].includes(status);
    const failed = status === "failed" || status === "limited";
    const Icon = depth ? Bot : Network;
    const project = projects.find(
      (p) => p.id === session.projectId && p.environmentId === session.environmentId,
    );
    const label = failed
      ? gt`Failed`
      : (resolveWindowTitleThreadStatus(session, resolve) ?? (waiting ? gt`Needs you` : gt`Idle`));
    return (
      <li key={key} className="relative min-w-0 py-2">
        {depth > 0 && <span className="absolute top-7 -left-6 w-6 border-t border-border" />}
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => select(expanded ? null : key)}
          className="group flex w-full items-center gap-3 text-left"
        >
          <span
            className={`relative grid size-9 shrink-0 place-items-center rounded-full ${waiting ? "bg-warning/15 text-warning" : working ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"}`}
          >
            {working && (
              <span className="absolute inset-0 rounded-full ring-1 motion-safe:animate-pulse" />
            )}
            <Icon size={18} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium transition-colors group-hover:text-primary">
              {session.title || gt`Untitled thread`}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {project?.title} · {session.providerInstanceId} · {label}
            </span>
          </span>
          <ChevronRight size={14} className={expanded ? "rotate-90" : ""} />
        </button>
        <div className="ml-12 space-y-1">
          {session.pullRequests
            .filter((link) => link.source !== "stack-dismissed")
            .map((link) => (
              <SessionPull key={link.url} session={session} link={link} />
            ))}
        </div>
        {expanded && <SessionDetail session={session} />}
        {children.has(key) && (
          <ul className="ml-4 border-l border-border pl-6">
            {children.get(key)?.map((child) => branch(child, depth + 1))}
          </ul>
        )}
      </li>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto scrollbar-gutter-both">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 bg-background px-4 py-3">
        <Button variant="ghost" size="sm" render={<a href={graphUrl} />}>
          <ArrowLeft size={14} />
          {gt`Agent graph`}
        </Button>
        <h2 className="mr-auto text-sm font-semibold">
          {gt`T3 Live`} · {sessions.length}
        </h2>
        <Button
          size="sm"
          onClick={() => openCommandPalette({ open: "new-thread-in" })}
        >{gt`New thread in...`}</Button>
      </div>
      {!sessions.length && (
        <p className="m-auto p-6 text-sm text-muted-foreground">
          {connected.length ? gt`No sessions yet` : gt`You're not connected to a server yet.`}
        </p>
      )}
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,23rem),1fr))] items-start gap-x-10 gap-y-5 px-6 py-5">
        {roots.slice(0, limit).map((session) => branch(session, 0))}
      </ul>
      {roots.length > limit && (
        <div className="mx-auto py-4">
          <Button variant="ghost" onClick={() => setLimit(limit + 36)}>{gt`Show more`}</Button>
        </div>
      )}
    </div>
  );
}
