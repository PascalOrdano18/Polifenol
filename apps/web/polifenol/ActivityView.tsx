import { PullRequestGlyph } from "../src/components/pullRequest/pullRequestIcons";
import { useGT } from "gt-react";
import { ArrowRight, Check, CodeXml, FlaskConical, LocateFixed, Pause, Play } from "lucide-react";
import type { Run } from "./activity";
import type { PullRequest } from "./factory";

function useStage(run: Run) {
  const gt = useGT();
  if (run.merged) return gt`Merged`;
  if (run.age >= 12) return gt`Checks passed`;
  if (run.age >= 10) return gt`Running checks`;
  if (run.age >= 5) return gt`Writing tests`;
  return gt`Editing`;
}

export function RunDetails({ run }: { run: Run }) {
  const { pr, writer, reviewer, age, merged } = run;
  const stage = useStage(run);
  const gt = useGT();
  return (
    <div className="mt-4 space-y-2 border-l-2 border-line pl-3 text-xs">
      <div className="flex items-center gap-2 font-semibold">
        {merged ? <PullRequestGlyph.merged size={15} /> : <CodeXml size={15} />}
        {stage} · #{pr.number}
      </div>
      <p>
        {pr.author} → {writer} · {gt`Spawned`}
      </p>
      <code className="block break-all text-muted">{pr.files[0]!.path}</code>
      {age >= 5 && (
        <>
          <p>
            {writer} → {reviewer} · {gt`Handoff`}
          </p>
          <code className="block break-all text-muted">{pr.files[1]!.path}</code>
        </>
      )}
      {age >= 12 && (
        <p className="text-accent">
          {reviewer} → {pr.author} · {gt`Checks passed`}
        </p>
      )}
      {merged && (
        <p className="font-medium text-violet-600 dark:text-violet-300">
          {pr.branch} → {pr.base}
        </p>
      )}
    </div>
  );
}

function reveal(zoom: number, start: number, end: number) {
  const fraction = Math.max(0, Math.min(1, (zoom - start) / (end - start)));
  return fraction * fraction * (3 - 2 * fraction);
}

function Worker({
  name,
  file,
  check,
  active,
  zoom,
}: {
  name: string;
  file: PullRequest["files"][number];
  check: boolean;
  active: boolean;
  zoom: number;
}) {
  const Icon = active ? (check ? FlaskConical : CodeXml) : Check;
  const identity = reveal(zoom, 1.65, 2.15);
  const files = reveal(zoom, 2.2, 2.8);
  const counts = reveal(zoom, 2.65, 3.2);
  const size = 20 + identity * 16;
  return (
    <span className="worker flex flex-col items-center gap-1">
      <span
        className="relative grid place-items-center rounded-full bg-canvas ring-1 ring-current"
        style={{ width: size, height: size }}
      >
        {active && <span className="pulse absolute inset-0 rounded-full ring-2 ring-current" />}
        <Icon size={13 + identity * 6} strokeWidth={2.3} />
      </span>
      {identity > 0 && (
        <span
          className="mt-1 flex flex-col items-center rounded-md bg-canvas px-1 text-sm leading-5"
          style={{ opacity: identity }}
        >
          <span className="font-semibold text-ink">{name}</span>
          {files > 0 && (
            <span className="flex flex-col items-center" style={{ opacity: files }}>
              <code className="text-[11px] text-muted">{file.path.split("/").at(-1)}</code>
              <span
                className="font-mono text-xs font-semibold tabular-nums text-accent"
                style={{ opacity: counts }}
              >
                +{file.additions} <span className="text-deletion">−{file.deletions}</span>
              </span>
            </span>
          )}
        </span>
      )}
    </span>
  );
}

// Unfold the same branch in place so the handoff remains legible while zooming.
export function WorkerBranch({
  compact,
  run,
  zoom,
  open,
}: {
  compact: boolean;
  run: Run;
  zoom: number;
  open: () => void;
}) {
  const { pr, age, writer, reviewer, merged } = run;
  const stage = useStage(run);
  const identity = reveal(zoom, 1.65, 2.15);
  const files = reveal(zoom, 2.2, 2.8);
  const target = reveal(zoom, 3.4, 4.35);
  const start = compact ? 42 : 51;
  const top = start + (107 - start) * identity + 18 * files;
  const workerTop = top - 10 - identity * 8;
  const left = -59 - 18 * identity - 14 * files;
  const right = left + 46 + 108 * identity + 28 * files;
  const replying = age >= 12;
  const reviewing = age >= 5;
  const path = reviewing
    ? replying
      ? `M ${right} ${top} H ${left}`
      : `M ${left} ${top} H ${right}`
    : `M -60 15 Q -60 ${top} ${left} ${top}`;
  return (
    <button
      type="button"
      className="work-branch absolute top-1/2 left-1/2 size-px text-xs whitespace-nowrap"
      onClick={open}
      aria-label={`${pr.author} · ${writer} ${reviewing ? "→ " + reviewer : ""} · ${stage} #${pr.number}`}
      data-run={pr.number}
      data-stage={pr.status}
    >
      {(!merged || identity > 0) && (
        <span className="absolute left-0 top-0" style={{ opacity: merged ? identity : 1 }}>
          <svg width="1" height="1" className="absolute overflow-visible" aria-hidden>
            <path
              d={`M -60 15 V ${top - 14} Q -60 ${top} ${left} ${top} H ${reviewing ? right : left}`}
              stroke="currentColor"
              opacity={0.5}
              fill="none"
              strokeWidth="1.5"
            />
            {!merged && (
              <path
                d={path}
                className="signal"
                pathLength="100"
                stroke="currentColor"
                fill="none"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
            )}
          </svg>
          <span className="absolute -translate-x-1/2" style={{ left, top: workerTop }}>
            <Worker
              name={writer}
              active={!reviewing}
              file={pr.files[0]!}
              check={false}
              zoom={zoom}
            />
          </span>
          {reviewing && (
            <span className="absolute -translate-x-1/2" style={{ left: right, top: workerTop }}>
              <Worker name={reviewer} active={!replying} file={pr.files[1]!} check zoom={zoom} />
            </span>
          )}
          {!merged && identity < 1 && (
            <span
              className="absolute rounded bg-canvas px-1 font-mono text-[11px] font-semibold"
              style={{ left: (reviewing ? right : left) + 18, top: top - 9, opacity: 1 - identity }}
            >
              #{pr.number}
            </span>
          )}
          {!merged && identity > 0 && (
            <span
              className="absolute left-0 flex -translate-x-1/2 items-center gap-1 rounded-full bg-canvas px-1 font-medium"
              style={{ top: top - 46, opacity: identity }}
            >
              #{pr.number} · {stage}
              {reviewing && <ArrowRight size={14} className={replying ? "rotate-180" : ""} />}
            </span>
          )}
        </span>
      )}
      {merged && (
        <span
          style={{ top: start - 14 + 28 * identity }}
          className="merge-event absolute left-0 flex -translate-x-1/2 items-center gap-1 rounded-full bg-violet-100 px-2 py-1 font-semibold text-violet-800 dark:bg-violet-950 dark:text-violet-200"
        >
          <PullRequestGlyph.merged size={13} />#{pr.number} {stage} → {pr.base}
        </span>
      )}
      {target > 0 && (
        <span
          className="absolute top-[218px] left-0 flex -translate-x-1/2 flex-col items-center gap-1 rounded-md bg-canvas px-2 py-1"
          style={{ opacity: target }}
        >
          <span className="flex items-center gap-1.5 font-semibold text-ink">
            {merged ? (
              <PullRequestGlyph.merged size={14} />
            ) : (
              <PullRequestGlyph.pullRequest size={14} />
            )}
            {pr.author} · {merged ? stage : pr.status} #{pr.number}
          </span>
          <code className="text-muted">
            {pr.branch} → {pr.base}
          </code>
        </span>
      )}
    </button>
  );
}

function ActivityStage({ run }: { run: Run }) {
  const gt = useGT();
  const stage = useStage(run);
  return run.age < 2 ? gt`Spawned` : run.age === 5 ? gt`Handoff` : stage;
}

export function ActivityBar({
  run,
  paused,
  toggle,
  focus,
  open,
}: {
  run: Run | undefined;
  paused: boolean;
  toggle: () => void;
  focus: (run: Run) => void;
  open: (pr: PullRequest) => void;
}) {
  const gt = useGT();
  const Icon = paused ? Play : Pause;
  const label = gt`Demo`;
  return (
    <div className="activity-bar absolute bottom-4 left-1/2 flex h-10 max-w-[94%] -translate-x-1/2 items-center gap-1 rounded-full border border-line bg-panel px-2 text-xs shadow-xs">
      <button
        className="flex h-8 shrink-0 items-center gap-1 rounded-full px-2 font-semibold text-accent hover:text-ink"
        aria-label={paused ? gt`Resume ${{ title: label }}` : gt`Pause ${{ title: label }}`}
        onClick={toggle}
      >
        <Icon size={12} fill="currentColor" /> {label}
      </button>
      {run && (
        <>
          <button
            className="flex min-w-0 items-center gap-2 truncate rounded-full px-2 py-1.5 hover:text-accent"
            onClick={() => open(run.pr)}
          >
            {run.merged ? (
              <PullRequestGlyph.merged
                size={15}
                className="shrink-0 text-violet-600 dark:text-violet-300"
              />
            ) : (
              <CodeXml size={15} className="shrink-0 text-accent" />
            )}
            <span className="truncate font-semibold">{run.pr.author}</span>
            <span className="shrink-0 text-muted">
              <ActivityStage run={run} />
            </span>
            <span className="font-semibold" style={{ color: run.pr.color }}>
              #{run.pr.number}
            </span>
            <span className="hidden text-muted min-[1160px]:inline">
              {run.merged ? "→ " + run.pr.base : run.pr.files.at(-1)?.path}
            </span>
          </button>
          <button
            className="tool shrink-0 rounded-full"
            aria-label={gt`Follow activity`}
            onClick={() => focus(run)}
          >
            <LocateFixed />
          </button>
        </>
      )}
    </div>
  );
}
