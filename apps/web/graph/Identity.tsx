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
  Users,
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
  Newspaper,
  Rocket,
  ShieldCheck,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { useFactory } from "./context";
import { colorOf, isVercel, type Node, personName } from "./factory";
import github from "../polifenol/github.svg";
import slack from "../polifenol/slack.svg";
import linear from "../polifenol/linear.svg";
import notion from "../polifenol/notion.svg";
import figma from "../polifenol/figma.svg";

import claude from "../polifenol/services/claude.svg";
import cloudflare from "../polifenol/services/cloudflare.svg";
import datadog from "../polifenol/services/datadog.svg";
import githubactions from "../polifenol/services/githubactions.svg";
import googlebigquery from "../polifenol/services/googlebigquery.svg";
import googlecloud from "../polifenol/services/googlecloud.svg";
import hubspot from "../polifenol/services/hubspot.svg";
import intercom from "../polifenol/services/intercom.svg";
import looker from "../polifenol/services/looker.svg";
import mailchimp from "../polifenol/services/mailchimp.svg";
import pagerduty from "../polifenol/services/pagerduty.svg";
import posthog from "../polifenol/services/posthog.svg";
import sentry from "../polifenol/services/sentry.svg";
import shopify from "../polifenol/services/shopify.svg";
import stripe from "../polifenol/services/stripe.svg";
import vercel from "../polifenol/services/vercel.svg";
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
  Feed: Newspaper,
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
  Email: Mail,
  "Experiment Lead": Split,
  "Audience Sync": Contact,
  Reliability: RadioTower,
  "Incident Lead": Siren,
  "Edge Ops": Globe,
  "Regression Watch": ScanLine,
  Agents: Workflow,
};

export function IntegrationIcon({ name, size = 14 }: { name: string; size?: number }) {
  const src = Object.hasOwn(logos, name) ? logos[name] : undefined;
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
  const Icon = Object.hasOwn(icons, name) ? icons[name]! : Layers;
  return <Icon size={size} aria-label={name} className="text-muted" />;
}

const defaultIcons = { team: Users, agent: Bot, chat: MessageSquare, place: Monitor };

/** A service named first in an agent's title can serve as its mark. */
export function serviceMark(node: Pick<Node, "kind" | "name">) {
  const [service] = node.name.split(" ", 1);
  return node.kind === "agent" && service && Object.hasOwn(logos, service) ? service : null;
}

export function Identity({
  node,
  size = 32,
  tile = false,
}: {
  node: Pick<Node, "kind" | "id" | "name" | "color">;
  size?: number;
  tile?: boolean;
}) {
  // Chats and computers are named by people, so their names say nothing about what they are.
  const { graph } = useFactory();
  const named = node.kind === "team" || node.kind === "agent";
  const cluster = node.kind === "team" || node.kind === "place";
  const mark = cluster ? "node-mark rounded-[28%]" : "node-mark rounded-full";
  const Icon =
    named && Object.hasOwn(icons, node.name) ? icons[node.name]! : defaultIcons[node.kind];
  const provider =
    node.kind === "place" && isVercel(graph.definitions, node.id) ? "Vercel" : serviceMark(node);
  return (
    <span
      className={`grid shrink-0 place-items-center ${tile ? mark : "rounded-lg"}`}
      style={{
        width: size,
        height: size,
        color: tile ? "light-dark(#fff, #12151b)" : node.color,
        backgroundColor: tile
          ? node.color
          : `color-mix(in srgb, ${node.color} 14%, var(--color-panel))`,
      }}
    >
      {provider ? (
        <IntegrationIcon name={provider} size={Math.round(size * (tile ? 0.62 : 0.6))} />
      ) : (
        <Icon size={Math.round(size * (tile ? 0.54 : 0.57))} strokeWidth={tile ? 1.8 : 1.7} />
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
