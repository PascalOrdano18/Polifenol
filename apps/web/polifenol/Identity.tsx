import type { CSSProperties } from "react";
import {
  Activity,
  Bot,
  Boxes,
  Cloud,
  CloudCog,
  CodeXml,
  ClipboardList,
  FileSearch,
  Paintbrush,
  Monitor,
  Database,
  ListChecks,
  ScrollText,
  Scale,
  FileClock,
  Hammer,
  ChartNoAxesCombined,
  Wallet,
  FlaskConical,
  Layers,
  Network,
  Rocket,
  ShieldCheck,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import type { Node, PullRequest } from "./factory";
import github from "./github.svg";
import slack from "./slack.svg";
import linear from "./linear.svg";
import notion from "./notion.svg";
import figma from "./figma.svg";

const logos: Record<string, string> = {
  GitHub: github,
  "GitHub Actions": github,
  Slack: slack,
  Linear: linear,
  Notion: notion,
  Figma: figma,
};
const icons: Record<string, LucideIcon> = {
  Product: Boxes,
  Planner: ClipboardList,
  Researcher: FileSearch,
  Designer: Paintbrush,
  Frontend: Monitor,
  Backend: Database,
  "Code Review": ListChecks,
  "Policy Agent": ScrollText,
  Compliance: Scale,
  "Audit Log": FileClock,
  "Build Agent": Hammer,
  Observability: ChartNoAxesCombined,
  "Cost Monitor": Wallet,
  Engineering: CodeXml,
  Orchestrator: Network,
  "Cyber Security": ShieldCheck,
  "QA Agent": FlaskConical,
  Infrastructure: CloudCog,
  "Release Manager": Rocket,
  Playwright: FlaskConical,
  Datadog: Activity,
  "Cloud billing": Cloud,
  Agents: Workflow,
};

export function IntegrationIcon({ name, size = 14 }: { name: string; size?: number }) {
  const src = logos[name];
  if (src)
    return (
      <img
        src={src}
        width={size}
        height={size}
        draggable={false}
        alt={name}
        style={{ width: size, height: size }}
        className={src === github ? "github-logo object-contain" : "object-contain"}
      />
    );
  const Icon = icons[name] ?? Layers;
  return <Icon size={size} aria-label={name} className="text-muted" />;
}

export function Identity({
  node,
  size = 32,
  tile = false,
}: {
  node: Node;
  size?: number;
  tile?: boolean;
}) {
  const Icon = icons[node.name] ?? Bot;
  const provider =
    node.name === "Slack Intake" ? "Slack" : node.name === "GitHub Sync" ? "GitHub" : null;
  return (
    <span
      className={
        tile ? "grid shrink-0 place-items-center" : "grid shrink-0 place-items-center rounded-lg"
      }
      style={{
        width: size,
        height: size,
        color: node.color,
        backgroundColor: tile
          ? undefined
          : `color-mix(in srgb, ${node.color} 14%, var(--color-panel))`,
      }}
    >
      {provider ? (
        <IntegrationIcon name={provider} size={Math.round(size * (tile ? 0.48 : 0.6))} />
      ) : (
        <Icon size={Math.round(size * (tile ? 0.46 : 0.57))} strokeWidth={1.7} />
      )}
    </span>
  );
}
export function PullButton({
  pr,
  open,
  active,
  showTitle = false,
}: {
  pr: PullRequest;
  open: () => void;
  active: boolean;
  showTitle?: boolean;
}) {
  return (
    <button
      className={
        showTitle
          ? "pr-id shrink-0 @[990px]:px-2.5 @[990px]:py-1 @[990px]:text-xs"
          : "pr-id shrink-0"
      }
      style={{ "--pr-color": pr.color } as CSSProperties}
      aria-label={(showTitle ? "Highlight #" : "Open #") + pr.number + " · " + pr.title}
      aria-pressed={active}
      onClick={open}
    >
      #{pr.number}
      {showTitle && (
        <>
          <span className="hidden font-medium @[990px]:inline">{pr.title}</span>
          <span className="hidden border-l border-current/20 pl-2 ml-1 font-medium @[1230px]:inline">
            {pr.status}
          </span>
        </>
      )}
    </button>
  );
}
