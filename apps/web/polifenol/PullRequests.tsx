import { useGT } from "gt-react";
import type { Run } from "./activity";
import { RunDetails } from "./ActivityView";
import { ArrowLeft, Check, ChevronRight, Clock3, FileText, MessageSquare } from "lucide-react";
import { PullRequestGlyph } from "../src/components/pullRequest/pullRequestIcons";
import { groupOf, nodeFor, type PullRequest } from "./factory";
import { Identity, IntegrationIcon } from "./Identity";

function ReviewStatus({ pr }: { pr: PullRequest }) {
  const gt = useGT();
  if (pr.status === "Merged")
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-violet-600 dark:text-violet-300">
        <PullRequestGlyph.merged size={14} /> {gt`Merged`}
      </span>
    );
  const approved = pr.status === "Approved";
  const Icon = approved ? Check : Clock3;
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs font-medium ${approved ? "text-accent" : "text-warning"}`}
    >
      <Icon size={13} />
      {pr.status}
    </span>
  );
}

export function PullList({
  pulls,
  openPull,
}: {
  pulls: PullRequest[];
  openPull: (pr: PullRequest) => void;
}) {
  return (
    <ul className="divide-y divide-line rounded-lg border border-line">
      {pulls.map((pr) => (
        <li key={pr.number}>
          <button
            className="flex w-full items-start gap-2.5 rounded-lg p-3 text-left transition-colors hover:bg-hover/55"
            onClick={() => openPull(pr)}
          >
            {pr.status === "Merged" ? (
              <PullRequestGlyph.merged size={17} className="mt-0.5 shrink-0 text-violet-500" />
            ) : (
              <PullRequestGlyph.pullRequest size={17} className="mt-0.5 shrink-0 text-accent" />
            )}
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="text-sm leading-5 font-semibold tracking-tight">
                {pr.title} <span style={{ color: pr.color }}>#{pr.number}</span>
              </span>
              <span className="text-xs text-muted">
                {pr.repo} · {pr.opened} by {pr.author}
              </span>
              <span className="mt-1 flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-medium">
                  <Identity node={nodeFor(pr.activeAgent)} size={21} />
                  {pr.status !== "Merged" && <span className="text-muted">Active</span>}{" "}
                  {pr.activeAgent}
                </span>
                <ReviewStatus pr={pr} />
              </span>
            </span>
            <ChevronRight size={14} className="mt-1 shrink-0 text-muted" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function PullDetails({
  run,
  pr,
  openChat,
}: {
  pr: PullRequest;
  run: Run | undefined;
  openChat: (name: string) => void;
}) {
  const current = nodeFor(pr.activeAgent);
  const agent = current.members[0]!;
  const added = pr.files.reduce((sum, file) => sum + file.additions, 0);
  const deleted = pr.files.reduce((sum, file) => sum + file.deletions, 0);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <IntegrationIcon name="GitHub" />
        {pr.repo}
        {!run?.merged && (
          <span className="ml-auto flex items-center gap-1 text-accent">
            <PullRequestGlyph.pullRequest size={14} /> Open
          </span>
        )}
        <span className="border-l border-line pl-2">
          <ReviewStatus pr={pr} />
        </span>
      </div>
      <h2 className="mt-3 text-lg leading-6 font-semibold tracking-tight">
        {pr.title} <span style={{ color: pr.color }}>#{pr.number}</span>
      </h2>
      <p className="mt-1.5 text-xs text-muted">
        Opened {pr.opened} by {pr.author}
      </p>
      <div className="mt-3 flex items-center gap-2 text-xs">
        <code className="rounded bg-hover px-1.5 py-1">{pr.base}</code>
        <ArrowLeft size={14} className="shrink-0 text-muted" />
        <code className="rounded bg-hover px-1.5 py-1 break-all">{pr.branch}</code>
      </div>
      {run && <RunDetails run={run} />}
      {!run && (
        <section className="mt-5 rounded-xl border border-line bg-canvas p-3.5">
          <h3 className="mt-0 flex items-center gap-1.5 text-accent">
            <span className="size-1.5 rounded-full bg-accent" />
            Working now
          </h3>
          <div className="flex flex-wrap items-center gap-2.5">
            <Identity node={current} size={34} />
            <div className="mr-auto">
              <p className="text-sm font-semibold">{agent.name}</p>
              <p className="text-xs text-muted">Owner · {agent.owner}</p>
            </div>
            <button className="primary text-xs" onClick={() => openChat(agent.name)}>
              <MessageSquare size={14} /> Open chat
            </button>
          </div>
          <p className="mt-3 leading-5 text-muted">{agent.task}</p>
        </section>
      )}
      <h3>Summary</h3>
      <p className="leading-[1.6]">{pr.summary}</p>
      <div className="mt-5 flex items-center gap-2 font-mono text-xs font-semibold tabular-nums">
        <h3 className="my-0 mr-auto font-sans">Files changed · {pr.files.length}</h3>
        <span className="text-accent">+{added}</span>
        <span className="text-deletion">−{deleted}</span>
      </div>
      <ul className="mt-2 divide-y divide-line rounded-lg border border-line text-xs">
        {pr.files.map((file) => (
          <li key={file.path} className="flex items-center gap-2 px-2.5 py-2">
            <FileText size={14} className="shrink-0 text-muted" />
            <code className="mr-auto break-all">{file.path}</code>
            <span className="font-mono text-accent">+{file.additions}</span>
            <span className="font-mono text-deletion">−{file.deletions}</span>
          </li>
        ))}
      </ul>
      <h3>Agents · {pr.agents.length}</h3>
      {pr.agents.map((name) => {
        const node = nodeFor(name);
        const group = groupOf(name);
        return (
          <button className="row py-2" key={name} onClick={() => openChat(name)}>
            <Identity node={node} size={28} />
            <span>
              <span className="flex flex-wrap items-center gap-2 font-medium">
                {name}
                {!run?.merged && name === pr.activeAgent && (
                  <span className="text-xs text-accent">Active</span>
                )}
                {name === pr.author && <span className="text-xs text-muted">Author</span>}
              </span>
              <span className="text-xs text-muted">
                {group.name !== name && group.name + " · "}
                {node.members[0]!.owner}
              </span>
            </span>
            <ChevronRight size={14} className="ml-auto text-muted" />
          </button>
        );
      })}
    </>
  );
}
