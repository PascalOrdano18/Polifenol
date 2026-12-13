import { useGT } from "gt-react";
import { ArrowUpRight, FlaskConical, GitBranch } from "lucide-react";
import { useOpenInSystemBrowser } from "../src/browser/useOpenInSystemBrowser";
import { PullRequestDiffStat } from "../src/components/pullRequest/pullRequestPresentation";
import { Button } from "../src/components/ui/button";
import {
  pullRequestEnvironment,
  useLinkedThreadPullRequestSummary,
} from "../src/state/pullRequests";
import { useEnvironmentQuery } from "../src/state/query";
import { useFactory } from "./context";
import { agentName } from "./factory";
import { FileChange, type LinkedPull, PullLabel } from "./NodeActivity";
import { type SampleRun, selectedSample, useSampleStage } from "./SampleActivity";

type LinkedSelection = { pulls: LinkedPull[]; current: LinkedPull };
export type GraphPull = { sample: SampleRun } | LinkedSelection;

function Branch({ head, base }: { head: string; base: string }) {
  return (
    <div className="mt-2 flex items-center gap-2 font-mono text-xs wrap-anywhere text-muted">
      <GitBranch size={14} className="shrink-0" />
      <span>
        {head} → {base}
      </span>
    </div>
  );
}

function SampleDetails({ run }: { run: SampleRun }) {
  const gt = useGT();
  const { graph } = useFactory();
  const { number, age, merged, patch, check } = run;
  const stage = useSampleStage(age);
  return (
    <>
      <div className="flex items-center gap-2">
        <PullLabel number={number} state={merged ? "merged" : "open"} draft={age < 5} />
        <span className="ml-auto flex items-center gap-1 text-xs text-muted">
          <FlaskConical size={13} /> {gt`Demo`}
        </span>
      </div>
      <h2 className="mt-4 text-base font-semibold">{agentName(graph, run.agent)}</h2>
      <Branch head={`agent/${run.agent}-${number}`} base="main" />
      <div className="mt-6 flex items-center justify-between gap-2">
        <span className="font-medium">{merged ? gt`Files` : stage}</span>
        <PullRequestDiffStat
          additions={patch.additions + (check?.additions ?? 0)}
          deletions={patch.deletions + (check?.deletions ?? 0)}
        />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-muted">Patch {number}</span>
        <FileChange {...patch} />
      </div>
      {check && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-muted">Check {number}</span>
          <FileChange {...check} />
        </div>
      )}
    </>
  );
}

function LinkedDetails({
  pulls,
  current,
  select,
}: LinkedSelection & { select: (pull: GraphPull) => void }) {
  const gt = useGT();
  const { link, session } = current;
  const { environmentId, projectId } = session;
  const open = useOpenInSystemBrowser(environmentId);
  const { host, repository, number } = link;
  const query = useEnvironmentQuery(
    pullRequestEnvironment.detail({
      environmentId,
      input: { projectId, repository, number, host, allowStale: false },
    }),
  );
  const pr =
    useLinkedThreadPullRequestSummary(environmentId, projectId, link) ??
    query.data ??
    link.snapshot;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PullLabel number={number} state={pr?.state} draft={!!pr?.isDraft} />
        <Button variant="ghost" size="compact" onClick={() => void open(link.url)}>
          {gt`Open in browser`} <ArrowUpRight />
        </Button>
      </div>
      <p className="mt-4 text-xs wrap-anywhere text-muted">{repository}</p>
      <h2 className="mt-1 text-base font-semibold wrap-anywhere">{pr?.title ?? session.title}</h2>
      {pr && (
        <>
          <Branch head={pr.headBranch} base={pr.baseBranch} />
          <div className="mt-6 flex items-center justify-between gap-2">
            {pr.changedFiles !== undefined && (
              <span>
                {gt`Files`} · {pr.changedFiles}
              </span>
            )}
            {pr.additions !== undefined && pr.deletions !== undefined && (
              <PullRequestDiffStat additions={pr.additions} deletions={pr.deletions} />
            )}
          </div>
        </>
      )}
      {pulls.length > 1 && (
        <>
          <h3>{gt`Pull requests`}</h3>
          {pulls.map((item) => (
            <button
              key={item.link.url}
              type="button"
              className="row"
              aria-pressed={item.link.url === link.url}
              onClick={() => select({ pulls, current: item })}
            >
              <span className="shrink-0">#{item.link.number}</span>
              <span className="truncate">{item.link.snapshot?.title ?? item.link.repository}</span>
            </button>
          ))}
        </>
      )}
    </>
  );
}

export function PullDetails({
  pull,
  tick,
  select,
}: {
  pull: GraphPull;
  tick: number;
  select: (pull: GraphPull) => void;
}) {
  if ("sample" in pull) return <SampleDetails run={selectedSample(pull.sample, tick)} />;
  return <LinkedDetails key={pull.current.link.url} {...pull} select={select} />;
}
