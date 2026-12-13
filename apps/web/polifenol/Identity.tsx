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
import type { Node } from "./factory";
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
        className={src === github ? "invert" : "object-contain"}
      />
    );
  const Icon = icons[name] ?? Layers;
  return <Icon size={size} aria-label={name} className="text-[#abb6c5]" />;
}

export function Identity({
  node,
  size = 32,
  round = false,
}: {
  node: Node;
  size?: number;
  round?: boolean;
}) {
  const Icon = icons[node.name] ?? Bot;
  const provider =
    node.name === "Slack Intake" ? "Slack" : node.name === "GitHub Sync" ? "GitHub" : null;
  return (
    <span
      className={
        round
          ? "planet grid shrink-0 place-items-center rounded-full"
          : "grid shrink-0 place-items-center rounded-lg"
      }
      style={{ width: size, height: size, color: node.color, backgroundColor: node.color + "16" }}
    >
      {provider ? (
        <IntegrationIcon name={provider} size={Math.round(size * (round ? 0.48 : 0.6))} />
      ) : (
        <Icon size={Math.round(size * (round ? 0.46 : 0.57))} strokeWidth={1.7} />
      )}
    </span>
  );
}
