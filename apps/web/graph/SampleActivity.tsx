import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { Check, CodeXml, FlaskConical, Pause, Play, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../src/components/ui/button";
import { useLocalStorage } from "../src/hooks/useLocalStorage";
import { useMediaQuery } from "../src/hooks/useMediaQuery";
import { useFactory } from "./context";
import { FileChange, PullLabel } from "./NodeActivity";
import type { Node } from "./factory";
import { WorkBranch } from "./WorkBranch";

const examples = [
  ["orchestrator", "webhook.ts", "webhook.spec.ts"],
  ["analytics-engineer", "cohorts.sql", "cohorts.yml"],
  ["checkout-dev", "Restore.tsx", "Restore.test.tsx"],
  ["build-agent", "preview.yml", "cache.sh"],
  ["support-writer", "refunds.md", "index.json"],
  ["edge-ops", "redirect.ts", "redirect.test.ts"],
  ["backend", "stream.ts", "stream.spec.ts"],
  ["lifecycle", "reminder.tsx", "reminder.test.ts"],
  ["reconciliation", "credits.ts", "credits.test.ts"],
  ["designer", "focus.css", "Focus.tsx"],
] as const;

const mergeAge = 15;

// One bounded frame, staggered so a merge happens every other step.
function sampleFrame(tick: number) {
  const period = examples.length * 2;
  return examples.map(([agent, source, test], index) => {
    const elapsed = tick - index * 2;
    const age = elapsed % period;
    const number = 850 + Math.floor(elapsed / period) * examples.length + index;
    const change = (path: string, steps: number, lines: number) => {
      const progress = Math.min(steps / 5, 1);
      return {
        paths: [path],
        additions: Math.ceil(progress * lines),
        deletions: Math.floor(progress * (number % 9)),
      };
    };
    return {
      agent,
      number,
      age,
      started: tick - age,
      merged: age >= mergeAge,
      patch: change(source, age + 1, 16 + (number % 27)),
      check: age >= 5 ? change(test, age - 4, 10 + (number % 19)) : null,
    };
  });
}

export type SampleRun = ReturnType<typeof sampleFrame>[number];

export function selectedSample(run: SampleRun, tick: number) {
  // Keep the final frame when this agent moves on to its next PR.
  const frame = sampleFrame(Math.min(tick, run.started + mergeAge));
  return frame.find((item) => item.number === run.number) ?? run;
}

export function useSampleActivity(scope: Node | null, mine: boolean) {
  const { graph, environmentId } = useFactory();
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [enabled, setEnabled] = useLocalStorage(
    "polifenol.sampleActivity." + environmentId,
    true,
    Schema.Boolean,
  );
  const [paused, setPaused] = useState<boolean | null>(null);
  const [tick, step] = useState(examples.length * 2 + 6);
  const sample =
    examples.every(([id]) => graph.agents.has(id)) &&
    graph.agents.get("planner")?.tasks.some((task) => task.name === "Read the export spec");
  const runs =
    sample && !mine
      ? sampleFrame(tick).filter(({ agent }) => {
          const group =
            scope ?? graph.nodes.find((node) => node.members.some((member) => member.id === agent));
          return group?.runs.length === 0 && group.members.some((member) => member.id === agent);
        })
      : [];
  const playing = enabled && runs.length > 0 && !(paused ?? reduced);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) step((previous) => previous + 1);
    }, 2200);
    return () => window.clearInterval(timer);
  }, [playing]);
  return {
    tick,
    available: runs.length > 0,
    enabled,
    setEnabled,
    playing,
    toggle: () => setPaused(playing),
    runs: enabled ? runs : [],
  };
}

export function SampleControls({ activity }: { activity: ReturnType<typeof useSampleActivity> }) {
  const gt = useGT();
  if (!activity.available) return null;
  const { enabled, setEnabled, playing, toggle } = activity;
  const label = playing ? gt`Pause demo` : gt`Play demo`;
  return (
    <div className="flex items-center gap-0.5 rounded-lg bg-panel p-0.5 text-ink shadow-xs">
      {enabled ? (
        <>
          <Button variant="ghost" size="compact" aria-label={label} onClick={toggle}>
            {playing ? <Pause /> : <Play />}
            {gt`Demo`}
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={gt`Hide demo`}
            onClick={() => setEnabled(false)}
          >
            <X />
          </Button>
        </>
      ) : (
        <Button variant="ghost" size="compact" onClick={() => setEnabled(true)}>
          <FlaskConical />
          {gt`Demo`}
        </Button>
      )}
    </div>
  );
}

export function useSampleStage(age: number) {
  const gt = useGT();
  if (age >= mergeAge) return gt`Merged`;
  if (age >= 12) return gt`Checks passed`;
  if (age >= 10) return gt`Running checks`;
  if (age >= 6) return gt`Writing tests`;
  if (age === 5) return gt`Handoff`;
  return age === 0 ? gt`Spawned` : gt`Editing`;
}

export function SampleActivity({
  run,
  zoom,
  open,
  playing,
}: {
  run: SampleRun;
  zoom: number;
  open: () => void;
  playing: boolean;
}) {
  const gt = useGT();
  const { age, number, merged, patch, check } = run;
  const stage = useSampleStage(age);
  const replying = age >= 12;
  return (
    <>
      <button
        type="button"
        onClick={open}
        aria-label={gt`Pull request` + " #" + number + " · " + gt`Demo` + " · " + stage}
        className={`relative z-1 flex max-w-full items-center gap-1 rounded-md bg-canvas px-1 py-0.5 text-[11px] hover:underline ${zoom > 1.5 ? "self-center" : ""}`}
      >
        <FlaskConical className="shrink-0 text-muted" size={11} />
        <PullLabel
          number={number}
          state={merged ? "merged" : "open"}
          draft={age < 5}
          base={merged && zoom < 3.35 ? "main" : undefined}
        />
        {replying && !merged && <Check size={13} className="shrink-0 text-accent" />}
      </button>
      {zoom > 1.5 ? (
        <WorkBranch
          zoom={zoom}
          first={{
            id: "patch",
            name: "Patch " + number,
            icon: check ? Check : CodeXml,
            active: !check,
            files: <FileChange {...patch} zoom={zoom} />,
          }}
          second={
            check
              ? {
                  id: "check",
                  name: "Check " + number,
                  icon: replying ? Check : FlaskConical,
                  active: !replying,
                  files: <FileChange {...check} zoom={zoom} />,
                }
              : undefined
          }
          stage={stage}
          replying={replying}
          signal={playing && age <= mergeAge ? String(age) : undefined}
          branch={`agent/${run.agent}-${number} → main`}
          merged={merged}
        />
      ) : (
        <div className="pointer-events-none hidden w-full flex-col items-start gap-0.5 group-hover/node:flex group-focus-within/node:flex">
          <FileChange {...patch} />
          {check && <FileChange {...check} />}
        </div>
      )}
    </>
  );
}
