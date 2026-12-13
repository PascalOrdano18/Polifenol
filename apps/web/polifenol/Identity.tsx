import type { CSSProperties } from "react";
import {
  Bot,
  Boxes,
  BrainCircuit,
  Headphones,
  ListFilter,
  BookOpen,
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
import type { Node, PullRequest } from "./factory";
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

export function Identity({ node, size = 32 }: { node: Node; size?: number }) {
  const Icon = icons[node.name] ?? Bot;
  const provider =
    node.name === "Slack Intake" ? "Slack" : node.name === "GitHub Sync" ? "GitHub" : null;
  return (
    <span
      className={`node-mark grid shrink-0 place-items-center ${node.members.length > 1 ? "rounded-[28%]" : "rounded-full"}`}
      style={{
        width: size,
        height: size,
        color: "light-dark(#fff, #12151b)",
        backgroundColor: node.color,
      }}
    >
      {provider ? (
        <IntegrationIcon name={provider} size={Math.round(size * 0.62)} />
      ) : (
        <Icon size={Math.round(size * 0.54)} strokeWidth={1.8} />
      )}
    </span>
  );
}
export function PullButton({
  pr,
  open,
  active,
}: {
  pr: PullRequest;
  open: () => void;
  active: boolean;
}) {
  return (
    <button
      className="pr-id shrink-0"
      style={{ "--pr-color": pr.color } as CSSProperties}
      aria-label={"Open #" + pr.number + " · " + pr.title}
      aria-pressed={active}
      onClick={open}
    >
      #{pr.number}
    </button>
  );
}
