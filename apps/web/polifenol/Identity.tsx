import {
  Bot,
  Boxes,
  BrainCircuit,
  Headphones,
  ListFilter,
  BookOpen,
  MessageSquare,
  MessagesSquare,
  ShoppingBag,
  ShoppingCart,
  PackageSearch,
  CreditCard,
  Landmark,
  ReceiptText,
  BadgeDollarSign,
  Banknote,
  ChartSpline,
  TableProperties,
  ChartPie,
  TrendingUp,
  Mail,
  Split,
  Contact,
  RadioTower,
  Siren,
  Globe,
  ScanLine,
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
import { useFactory } from "./context";
import { colorOf, type Node, personName } from "./factory";
import github from "./github.svg";
import slack from "./slack.svg";
import linear from "./linear.svg";
import notion from "./notion.svg";
import figma from "./figma.svg";

import claude from "./services/claude.svg";
import cloudflare from "./services/cloudflare.svg";
import datadog from "./services/datadog.svg";
import githubactions from "./services/githubactions.svg";
import googlebigquery from "./services/googlebigquery.svg";
import googlecloud from "./services/googlecloud.svg";
import hubspot from "./services/hubspot.svg";
import intercom from "./services/intercom.svg";
import looker from "./services/looker.svg";
import mailchimp from "./services/mailchimp.svg";
import pagerduty from "./services/pagerduty.svg";
import posthog from "./services/posthog.svg";
import sentry from "./services/sentry.svg";
import shopify from "./services/shopify.svg";
import stripe from "./services/stripe.svg";
import vercel from "./services/vercel.svg";
const logos: Record<string, string> = {
  GitHub: github,
  Anthropic: claude,
  Cloudflare: cloudflare,
  Datadog: datadog,
  "GitHub Actions": githubactions,
  BigQuery: googlebigquery,
  "Cloud billing": googlecloud,
  HubSpot: hubspot,
  Intercom: intercom,
  Looker: looker,
  Mailchimp: mailchimp,
  PagerDuty: pagerduty,
  PostHog: posthog,
  Sentry: sentry,
  Shopify: shopify,
  Stripe: stripe,
  Vercel: vercel,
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
  OpenAI: BrainCircuit,
  Support: Headphones,
  "Inbox Triage": ListFilter,
  "Support Writer": BookOpen,
  "Customer Reply": MessagesSquare,
  Commerce: ShoppingBag,
  "Checkout Dev": ShoppingCart,
  "Order Watch": PackageSearch,
  Payments: CreditCard,
  Finance: Landmark,
  Reconciliation: ReceiptText,
  "Credit Monitor": BadgeDollarSign,
  "Revenue Ops": Banknote,
  Data: ChartSpline,
  "Analytics Engineer": TableProperties,
  "Data Quality": ListChecks,
  "BI Publisher": ChartPie,
  Growth: TrendingUp,
  Lifecycle: Mail,
  "Experiment Lead": Split,
  "Audience Sync": Contact,
  Reliability: RadioTower,
  "Incident Lead": Siren,
  "Edge Ops": Globe,
  "Regression Watch": ScanLine,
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
        className={
          src === github || src === vercel ? "github-logo object-contain" : "object-contain"
        }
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
  node: Pick<Node, "kind" | "name" | "color">;
  size?: number;
  tile?: boolean;
}) {
  // Chats and computers are named by people, so their names say nothing about what they are.
  const named = node.kind === "team" || node.kind === "agent";
  const Icon = named ? (icons[node.name] ?? Bot) : node.kind === "chat" ? MessageSquare : Monitor;
  const provider = !named
    ? null
    : node.name === "Slack Intake"
      ? "Slack"
      : node.name === "GitHub Sync"
        ? "GitHub"
        : null;
  return (
    <span
      className={
        tile ? "grid shrink-0 place-items-center" : "grid shrink-0 place-items-center rounded-lg"
      }
      style={{
        width: size,
        height: size,
        color: tile ? "light-dark(#fff, #10151e)" : node.color,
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

/** Always shown beside the name or in a control that says it. */
export function Avatar({ person }: { person: string }) {
  const { graph } = useFactory();
  const entry = graph.definitions.people[person];
  const name = personName(graph, person);
  if (entry?.photo)
    return <img src={entry.photo} className="size-7 rounded-full object-cover" alt="" />;
  return (
    <span
      aria-hidden

      className="grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-semibold text-ink"
      style={{
        background: `color-mix(in srgb, ${colorOf(entry?.color, person)} 30%, var(--color-panel))`,
      }}
    >
      {name
        .split(/\s+/)
        .slice(0, 2)
        .map((word) => word[0]?.toUpperCase())
        .join("")}
    </span>
  );
}
