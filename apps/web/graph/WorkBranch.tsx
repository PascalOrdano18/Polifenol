import { ArrowRight, GitBranch, type LucideIcon } from "lucide-react";
import { PullRequestGlyph } from "../src/components/pullRequest/pullRequestIcons";
import type { ReactNode } from "react";

export function reveal(zoom: number, start: number, end: number) {
  const t = Math.min(1, Math.max(0, (zoom - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

type Worker = {
  id: string;
  name: string;
  icon: LucideIcon;
  active: boolean;
  files: ReactNode;
};

function WorkerNode({ worker, zoom, x }: { worker: Worker; zoom: number; x: number }) {
  const identity = reveal(zoom, 1.75, 2.15);
  const files = reveal(zoom, 2.2, 2.7);
  const size = 19 + 17 * identity;
  const Icon = worker.icon;
  return (
    <div
      className="absolute flex -translate-x-1/2 flex-col items-center gap-1"
      style={{ left: x, top: -size / 2, width: 112 + 40 * files }}
    >
      <span
        className={`graph-worker grid place-items-center rounded-full bg-canvas ring-[1.5px] ring-current ${worker.active ? "text-accent shadow-[0_0_14px_color-mix(in_srgb,currentColor_20%,transparent)]" : ""}`}
        style={{ width: size, height: size }}
      >
        <Icon size={size * 0.54} strokeWidth={2.2} />
      </span>
      {identity > 0 && (
        <span
          className="max-w-full truncate rounded bg-canvas px-1 text-sm font-semibold text-ink"
          style={{ opacity: identity }}
        >
          {worker.name}
        </span>
      )}
      {files > 0 && (
        <div className="flex w-full flex-col items-center" style={{ opacity: files }}>
          {worker.files}
        </div>
      )}
    </div>
  );
}

export function WorkBranch({
  zoom,
  first,
  second,
  stage,
  replying,
  signal,
  branch,
  merged,
}: {
  zoom: number;
  first: Worker;
  second?: Worker | undefined;
  stage: string;
  replying: boolean;
  signal?: string | undefined;
  branch?: string | undefined;
  merged: boolean;
}) {
  const spread = reveal(zoom, 1.55, 2.2);
  const files = reveal(zoom, 2.2, 2.7);
  const target = reveal(zoom, 3.35, 4.3);
  const top = 23 + 36 * spread + 12 * files;
  const left = -60 - 22 * files;
  const right = left + 40 + 84 * spread + 40 * files;
  const origin = `M -60 -${top + 12} V -14 Q -60 0 ${left} 0`;
  const path = second ? origin + " H " + right : origin;
  const route = second ? (replying ? `M ${right} 0 H ${left}` : `M ${left} 0 H ${right}`) : origin;
  const mergePath = `M ${second ? right : left} 0 Q 0 20 0 106`;
  const BranchIcon = merged ? PullRequestGlyph.merged : GitBranch;
  return (
    <div
      className={`pointer-events-none relative flex w-full justify-center text-xs ${merged ? "text-violet-600 dark:text-violet-300" : "text-accent"}`}
      style={{ marginTop: top, opacity: reveal(zoom, 1.5, 1.75) }}
    >
      <div className="absolute top-0 left-1/2">
        <svg width="1" height="1" className="absolute overflow-visible" aria-hidden>
          <path d={path} stroke="currentColor" opacity={0.44} fill="none" strokeWidth={1.5} />
          {target > 0 && branch && (
            <path
              d={mergePath}
              stroke="currentColor"
              opacity={0.45 * target}
              strokeDasharray={merged ? undefined : "3 4"}
              fill="none"
              strokeWidth={1.5}
            />
          )}
          {signal && (
            <path
              key={signal}
              className="graph-signal"
              d={merged && target > 0 && branch ? mergePath : route}
              pathLength={100}
              stroke="currentColor"
              fill="none"
              strokeWidth={3.5}
              strokeDasharray="12 100"
              strokeLinecap="round"
            />
          )}
        </svg>
        {spread > 0.6 && (
          <span
            key={stage}
            className="graph-change absolute -top-10 left-0 flex -translate-x-1/2 items-center gap-1 rounded bg-canvas px-1 font-medium whitespace-nowrap"
            style={{ opacity: (spread - 0.6) / 0.4 }}
          >
            {stage}
            {second && !merged && <ArrowRight className={replying ? "rotate-180" : ""} size={14} />}
          </span>
        )}
        <WorkerNode key={first.id} worker={first} zoom={zoom} x={left} />
        {second && <WorkerNode key={second.id} worker={second} zoom={zoom} x={right} />}
        {target > 0 && branch && (
          <div style={{ opacity: target }} className="absolute top-[106px] left-0 -translate-x-1/2">
            <span
              key={String(merged)}
              className={`flex max-w-72 items-center gap-1.5 rounded-full bg-canvas px-2 py-1 font-mono whitespace-nowrap ${merged ? "graph-merge font-semibold" : "text-muted"}`}
            >
              <BranchIcon className="shrink-0" size={15} />
              <span className="truncate">{branch}</span>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
