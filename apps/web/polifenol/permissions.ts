import type { Agent } from "./factory";

export const providers = {
  GitHub: { category: "Engineering", account: "flode" },
  "GitHub Actions": { category: "Engineering", account: "flode / CI" },
  Linear: { category: "Engineering", account: "Flode Labs" },
  Figma: { category: "Engineering", account: "Flode Design" },
  Playwright: { category: "Engineering", account: "Preview runners" },
  Slack: { category: "Workspace", account: "flode.slack.com" },
  Notion: { category: "Workspace", account: "Flode Wiki" },
  Intercom: { category: "Customers", account: "Flode Inbox" },
  HubSpot: { category: "Customers", account: "Flode CRM" },
  Mailchimp: { category: "Customers", account: "Lifecycle" },
  Stripe: { category: "Commerce", account: "Flode EU" },
  Shopify: { category: "Commerce", account: "flode-store" },
  PostHog: { category: "Data", account: "Product analytics" },
  BigQuery: { category: "Data", account: "flode-analytics" },
  Looker: { category: "Data", account: "Flode BI" },
  Vercel: { category: "Infrastructure", account: "flode-web" },
  Cloudflare: { category: "Infrastructure", account: "flode.app" },
  Datadog: { category: "Infrastructure", account: "Flode staging" },
  Sentry: { category: "Infrastructure", account: "Flode production" },
  PagerDuty: { category: "Infrastructure", account: "On-call" },
  "Cloud billing": { category: "Infrastructure", account: "Flode Cloud" },
  Anthropic: { category: "AI models", account: "Flode workspace" },
  OpenAI: { category: "AI models", account: "Flode project" },
};
export type Provider = keyof typeof providers;
export const providerNames = Object.keys(providers) as Provider[];

function permission(tool: Provider | "Agents", action: string, resource: string, purpose: string) {
  return { tool, action, resource, purpose };
}

export const permissions = {
  readRequests: permission(
    "Slack",
    "Read messages",
    "#product",
    "Pick up requests for report changes.",
  ),
  readFeedback: permission(
    "Slack",
    "Read messages",
    "#customer-feedback",
    "Check how customers use report filters.",
  ),
  postUpdates: permission(
    "Slack",
    "Post updates",
    "#reports",
    "Share progress on the export rollout.",
  ),
  announceRelease: permission(
    "Slack",
    "Post release notes",
    "#releases",
    "Announce the approved release window.",
  ),
  createIssues: permission(
    "Linear",
    "Create issues",
    "POL · Reports",
    "Turn incoming requests into tracked issues.",
  ),
  createSubtasks: permission(
    "Linear",
    "Create subtasks",
    "POL-184",
    "Split the export work into deliverables.",
  ),
  linkPulls: permission(
    "Linear",
    "Link pull requests",
    "POL-184",
    "Attach the matching PRs to the issue.",
  ),
  updateStatus: permission("Linear", "Change status", "POL-184", "Track handoffs between teams."),
  commentIssue: permission(
    "Linear",
    "Comment on issue",
    "POL-184",
    "Share decisions and implementation notes.",
  ),
  readSpec: permission(
    "Notion",
    "Read page",
    "Reports / Export spec",
    "Check the export requirements.",
  ),
  readResearch: permission(
    "Notion",
    "Read page",
    "Reports / Interviews",
    "Compare requests across teams.",
  ),
  readPolicy: permission(
    "Notion",
    "Read page",
    "Data policy / Exports",
    "Verify which columns can be exported.",
  ),
  editDesign: permission(
    "Figma",
    "Edit frames",
    "Reports / Toolbar",
    "Design the export interaction.",
  ),
  readDesign: permission(
    "Figma",
    "Inspect frames",
    "Reports / Toolbar",
    "Match the approved button design.",
  ),
  readPulls: permission(
    "GitHub",
    "Read PRs and checks",
    "flode/reports · #842, #843",
    "Inspect changes and check results.",
  ),
  editWeb: permission(
    "GitHub",
    "Update web files",
    "flode/reports · #842 · web/reports/",
    "Implement the export button.",
  ),
  editApi: permission(
    "GitHub",
    "Update API files",
    "flode/reports · #842 · api/reports/",
    "Implement the CSV endpoint.",
  ),
  editTests: permission(
    "GitHub",
    "Update export tests",
    "flode/reports · #842 · tests/",
    "Cover empty reports and date filters.",
  ),
  review: permission(
    "GitHub",
    "Submit reviews",
    "flode/reports · #842, #843",
    "Report review findings on the submitted changes.",
  ),
  readColumns: permission(
    "GitHub",
    "Read column rules",
    "flode/reports · #842 · columns.ts",
    "Check how the export handles team names.",
  ),
  commentPull: permission(
    "GitHub",
    "Comment on PR",
    "flode/reports · #842",
    "Post the export test results on the PR.",
  ),
  releaseNotes: permission(
    "GitHub",
    "Edit release notes",
    "flode/reports · #843 · docs & changelog",
    "Prepare the v2.8.0 release notes.",
  ),
  stageRelease: permission(
    "GitHub",
    "Stage draft release",
    "flode/reports · v2.8.0",
    "Prepare the release for approval.",
  ),
  runPreview: permission(
    "GitHub Actions",
    "Run preview build",
    "flode/reports · #842",
    "Build and publish a preview for QA.",
  ),
  runTests: permission(
    "Playwright",
    "Run export tests",
    "Preview · flode/reports #842",
    "Verify CSV filters and column visibility.",
  ),
  readMetrics: permission(
    "Datadog",
    "Read latency metrics",
    "Reports API · staging",
    "Compare response times after the export change.",
  ),
  readCosts: permission(
    "Cloud billing",
    "Read costs",
    "Reports · preview builds",
    "Check the weekly budget for preview builds.",
  ),
  readTickets: permission(
    "Intercom",
    "Read conversations",
    "Inbox · Payments",
    "Find checkout issues reported by customers.",
  ),
  replyTickets: permission(
    "Intercom",
    "Draft replies",
    "Inbox · Payments",
    "Prepare a customer response for human review.",
  ),
  tagTickets: permission(
    "Intercom",
    "Tag conversations",
    "Inbox · Payments",
    "Route repeat checkout issues to the payments team.",
  ),
  helpPage: permission(
    "Notion",
    "Edit help page",
    "Help center / Payment retries",
    "Explain when an invoice will be retried.",
  ),
  billingCase: permission(
    "Linear",
    "Create issues",
    "PAY · Checkout",
    "Escalate reproducible payment errors.",
  ),
  deals: permission(
    "HubSpot",
    "Read deals",
    "Pipeline · Europe",
    "Check which renewals are approaching.",
  ),
  addNote: permission(
    "HubSpot",
    "Add notes",
    "EU · Renewals",
    "Record a renewal follow-up on the deal.",
  ),
  segments: permission(
    "HubSpot",
    "Read lists",
    "Lifecycle · Trial",
    "Identify trials eligible for onboarding.",
  ),
  draftCampaign: permission(
    "Mailchimp",
    "Edit campaign",
    "Trial · Day 3",
    "Prepare the third day activation email.",
  ),
  campaignStats: permission(
    "Mailchimp",
    "Read results",
    "Trial · Day 3",
    "Measure trial activation after the send.",
  ),
  funnel: permission(
    "PostHog",
    "Read funnel",
    "Trial → Activation",
    "Compare activation with the previous week.",
  ),
  checkoutEvents: permission(
    "PostHog",
    "Read events",
    "Checkout · payment_failed",
    "Estimate how often payments fail.",
  ),
  experiment: permission(
    "PostHog",
    "Edit feature flag",
    "Trial · onboarding-v2",
    "Configure the approved onboarding cohort.",
  ),
  warehouse: permission(
    "BigQuery",
    "Read table",
    "analytics.orders_daily",
    "Reconcile order totals by region.",
  ),
  transform: permission(
    "BigQuery",
    "Run scheduled query",
    "analytics.refresh_orders",
    "Refresh the daily orders view.",
  ),
  dashboard: permission(
    "Looker",
    "Refresh dashboard",
    "Revenue / Orders",
    "Publish reconciled daily totals.",
  ),
  invoices: permission(
    "Stripe",
    "Read invoices",
    "EU accounts",
    "Reconcile open invoices for European accounts.",
  ),
  payments: permission(
    "Stripe",
    "Read payment events",
    "Checkout · EU",
    "Identify retryable declines at checkout.",
  ),
  credits: permission(
    "Stripe",
    "Read credit notes",
    "EU accounts",
    "Match credit notes against the original invoices.",
  ),
  orders: permission("Shopify", "Read orders", "EU store", "Find orders pending confirmation."),
  writeOrder: permission(
    "Shopify",
    "Add order tags",
    "EU store · Review",
    "Flag an order for manual reconciliation.",
  ),
  storefront: permission(
    "Shopify",
    "Edit theme",
    "Checkout · Preview only",
    "Preview the retry message on the payment form.",
  ),
  billingSlack: permission(
    "Slack",
    "Post updates",
    "#finance",
    "Share the daily reconciliation report.",
  ),
  incidents: permission(
    "PagerDuty",
    "Read incidents",
    "Checkout on-call",
    "Review open checkout incidents.",
  ),
  escalate: permission(
    "PagerDuty",
    "Create incidents",
    "Checkout on-call",
    "Route checkout alerts to the on-call engineer.",
  ),
  errors: permission(
    "Sentry",
    "Read issues",
    "storefront · production",
    "Check checkout error rates by release.",
  ),
  resolve: permission(
    "Sentry",
    "Resolve issues",
    "storefront · staging",
    "Mark verified regressions as resolved.",
  ),
  cache: permission(
    "Cloudflare",
    "Purge files",
    "flode.app /checkout.js",
    "Refresh the checkout bundle at the edge.",
  ),
  traffic: permission(
    "Cloudflare",
    "Read analytics",
    "flode.app · /checkout",
    "Inspect regional delivery metrics.",
  ),
  publish: permission(
    "Vercel",
    "Deploy preview",
    "flode/storefront · Preview",
    "Publish a preview of the checkout fix.",
  ),
  buildLogs: permission(
    "Vercel",
    "Read build logs",
    "flode/storefront · Preview",
    "Check whether the preview compiled successfully.",
  ),
  supportDocs: permission(
    "GitHub",
    "Edit help articles",
    "flode/help · #844 · billing/",
    "Update the invoice retry guide.",
  ),
  onboarding: permission(
    "GitHub",
    "Update email template",
    "flode/growth · #845 · emails/",
    "Update the day three activation email.",
  ),
  sql: permission(
    "GitHub",
    "Update order model",
    "flode/data · #846 · models/",
    "Fix the order rollup.",
  ),
  reconcile: permission(
    "GitHub",
    "Update reconciliation",
    "flode/finance · #847 · jobs/",
    "Match credits on the billing export.",
  ),
  checkout: permission(
    "GitHub",
    "Update checkout",
    "flode/storefront · #848 · checkout/",
    "Show a recoverable decline message.",
  ),
  edge: permission(
    "GitHub",
    "Update cache settings",
    "flode/edge · #849 · rules/",
    "Reduce cache duration for checkout assets.",
  ),
  codex: permission(
    "OpenAI",
    "Run inference",
    "GPT-5.3 Codex",
    "Run assigned tasks with the configured model.",
  ),
  sonnet: permission(
    "Anthropic",
    "Run inference",
    "Claude Sonnet 4.6",
    "Run assigned tasks with the configured model.",
  ),
  opus: permission(
    "Anthropic",
    "Run inference",
    "Claude Opus 4.6",
    "Run assigned tasks with the configured model.",
  ),
  delegate: permission(
    "Agents",
    "Assign tasks",
    "QA Agent · Build Agent",
    "Coordinate testing and staging.",
  ),
};

export type PermissionId = keyof typeof permissions;
export const permissionIds = Object.keys(permissions) as PermissionId[];
export type Access = Record<string, PermissionId[]>;

export type Assignment = { task: string; needs: PermissionId[] };

export function assignment(task: string, ...needs: PermissionId[]): Assignment {
  return { task, needs };
}

export function minimum(agent: Agent) {
  return [...new Set(agent.assignments.flatMap(({ needs }) => needs))];
}

export function granted(agent: Agent, access: Access) {
  return access[agent.name] ?? minimum(agent);
}
