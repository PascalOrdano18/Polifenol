import { assignment, granted, permissions, type Access, type Assignment } from "./permissions";
import julia from "./julia.jpg";
import mateo from "./mateo.jpg";
import sofia from "./sofia.jpg";

export const team = {
  Pascal: { name: "Pascal Ordano", photo: "", color: "#d8e3ff" },
  Julia: { name: "Julia Reyes", photo: julia, color: "#ccbbfa" },
  Mateo: { name: "Mateo Costa", photo: mateo, color: "#9fc8f8" },
  Sofia: { name: "Sofia Díaz", photo: sofia, color: "#ffbfa7" },
};

export type Person = keyof typeof team;
export const people = Object.keys(team) as Person[];

export type Agent = {
  name: string;
  owner: Person;
  model: string;
  assignments: Assignment[];
  task: string;
  request?: { person: Person; text: string };
  idle?: boolean;
};

export type Node = {
  name: string;
  color: string;
  x: number;
  y: number;
  members: Agent[];
};

const sonnet = "Claude Sonnet 4.6";
const opus = "Claude Opus 4.6";
const codex = "GPT-5.3 Codex";

const organization: Node[] = [
  {
    name: "Slack Intake",
    color: "light-dark(#0c859a, #70d4ee)",
    x: 0.098,
    y: 0.49,
    members: [
      {
        name: "Slack Intake",
        owner: "Sofia",
        model: sonnet,
        assignments: [
          assignment("Capture product requests", "readRequests"),
          assignment("Open a tracking issue", "createIssues"),
        ],
        task: "I picked up a request in #product for a CSV export and opened POL-184.",
      },
    ],
  },
  {
    name: "Product",
    color: "light-dark(#7239d0, #bb95ff)",
    x: 0.298,
    y: 0.535,
    members: [
      {
        name: "Planner",
        owner: "Julia",
        model: opus,
        assignments: [
          assignment("Read the export spec", "readSpec"),
          assignment("Break work into subtasks", "createSubtasks"),
        ],
        task: "I split POL-184 into two tasks for the export endpoint and the download button.",
      },
      {
        name: "Researcher",
        owner: "Sofia",
        model: sonnet,
        assignments: [
          assignment("Review interviews", "readResearch"),
          assignment("Collect customer feedback", "readFeedback"),
        ],
        task: "I found three teams that requested exports with the same date filters.",
      },
      {
        name: "Designer",
        owner: "Julia",
        model: sonnet,
        assignments: [
          assignment("Design the export button", "editDesign"),
          assignment("Share the design", "commentIssue"),
        ],
        task: "I drafted the download interaction in Figma. Julia, can you review the button placement?",
        request: { person: "Julia", text: "Review the download interaction for POL-184." },
      },
    ],
  },
  {
    name: "GitHub Sync",
    color: "light-dark(#48587b, #afc1ef)",
    x: 0.098,
    y: 0.78,
    members: [
      {
        name: "GitHub Sync",
        owner: "Mateo",
        model: sonnet,
        assignments: [
          assignment("Sync check results", "readPulls"),
          assignment("Link PRs to the issue", "readPulls", "linkPulls"),
        ],
        task: "I linked pull request #842 to POL-184 and synced the latest check results.",
        idle: true,
      },
    ],
  },
  {
    name: "Engineering",
    color: "light-dark(#235fd4, #72aaff)",
    x: 0.298,
    y: 0.825,
    members: [
      {
        name: "Frontend",
        owner: "Julia",
        model: codex,
        assignments: [
          assignment("Inspect toolbar designs", "readDesign"),
          assignment("Build the export button", "editWeb"),
        ],
        task: "I added the Export button to the reports toolbar in pull request #842.",
      },
      {
        name: "Backend",
        owner: "Mateo",
        model: codex,
        assignments: [
          assignment("Implement CSV export", "editApi"),
          assignment("Cover export edge cases", "editTests"),
          assignment("Post API updates", "commentIssue"),
        ],
        task: "I implemented the CSV endpoint and added coverage for empty reports.",
      },
      {
        name: "Code Review",
        owner: "Pascal",
        model: opus,
        assignments: [
          assignment("Inspect PR changes", "readPulls"),
          assignment("Review submitted changes", "readPulls", "review"),
        ],
        task: "I’m checking #843 against the merged changes for v2.8.0 and verifying the release links.",
      },
    ],
  },
  {
    name: "Orchestrator",
    color: "light-dark(#00785a, #57e0b1)",
    x: 0.5,
    y: 0.465,
    members: [
      {
        name: "Orchestrator",
        owner: "Pascal",
        model: opus,
        assignments: [
          assignment("Update delivery status", "updateStatus"),
          assignment("Send progress updates", "postUpdates"),
          assignment("Coordinate QA and staging", "delegate"),
        ],
        task: "I coordinated POL-184 across Product and Engineering. QA passed and the release is waiting on approvals.",
      },
    ],
  },
  {
    name: "Cyber Security",
    color: "light-dark(#c45120, #ff955e)",
    x: 0.702,
    y: 0.535,
    members: [
      {
        name: "Policy Agent",
        owner: "Pascal",
        model: opus,
        assignments: [
          assignment("Verify export columns", "readColumns"),
          assignment("Report the policy decision", "commentIssue"),
        ],
        task: "The CSV export includes team names. Can we include that column in the public release?",
        request: { person: "Pascal", text: "Approve the team name column for CSV exports." },
      },
      {
        name: "Compliance",
        owner: "Sofia",
        model: sonnet,
        assignments: [assignment("Compare export requirements", "readPolicy", "readSpec")],
        task: "I compared the new export format with our data handling policy.",
      },
      {
        name: "Audit Log",
        owner: "Mateo",
        model: sonnet,
        assignments: [assignment("Record the review decision", "commentIssue")],
        task: "I recorded the review of POL-184 in the audit log.",
        idle: true,
      },
    ],
  },
  {
    name: "QA Agent",
    color: "light-dark(#b7296a, #ff83bb)",
    x: 0.902,
    y: 0.46,
    members: [
      {
        name: "QA Agent",
        owner: "Julia",
        model: codex,
        assignments: [
          assignment("Verify PR previews", "runTests"),
          assignment("Report test results", "commentPull"),
        ],
        task: "All 26 export scenarios passed. I’m checking that #842 hides team names when the viewer lacks permission.",
      },
    ],
  },
  {
    name: "Infrastructure",
    color: "light-dark(#007b82, #48d5dc)",
    x: 0.5,
    y: 0.78,
    members: [
      {
        name: "Build Agent",
        owner: "Mateo",
        model: codex,
        assignments: [assignment("Build a release preview", "runPreview")],
        task: "I built the release candidate for #842 and published the preview.",
      },
      {
        name: "Observability",
        owner: "Mateo",
        model: sonnet,
        assignments: [assignment("Check staging latency", "readMetrics")],
        task: "I checked staging latency after the CSV update. The median is 85 ms.",
      },
      {
        name: "Cost Monitor",
        owner: "Pascal",
        model: sonnet,
        assignments: [assignment("Track preview spend", "readCosts")],
        task: "Preview usage is within this week's budget.",
        idle: true,
      },
    ],
  },
  {
    name: "Release Manager",
    color: "light-dark(#996009, #ffcc53)",
    x: 0.902,
    y: 0.78,
    members: [
      {
        name: "Release Manager",
        owner: "Mateo",
        model: sonnet,
        assignments: [
          assignment("Write release notes", "releaseNotes"),
          assignment("Prepare the draft release", "stageRelease"),
          assignment("Announce the rollout", "announceRelease"),
        ],
        task: "Release v2.8.0 is staged. Can I schedule rollout for 16:00 once all reviews pass?",
        request: { person: "Pascal", text: "Authorize the 16:00 rollout window for v2.8.0." },
      },
    ],
  },
  {
    name: "Support",
    x: 0.098,
    y: 0.155,
    color: "light-dark(#c44359, #ff7d94)",
    members: [
      {
        name: "Inbox Triage",
        owner: "Sofia",
        model: sonnet,
        task: "I grouped 14 reports of duplicate payment attempts and filed PAY-91.",
        assignments: [
          assignment("Triage checkout reports", "readTickets", "tagTickets"),
          assignment("Escalate checkout issues", "billingCase"),
        ],
      },
      {
        name: "Support Writer",
        owner: "Julia",
        model: codex,
        task: "The updated guide in #844 explains why a declined payment may show a pending hold.",
        assignments: [assignment("Update payment help", "helpPage", "supportDocs")],
      },
      {
        name: "Customer Reply",
        owner: "Sofia",
        model: sonnet,
        task: "I drafted replies to the 14 affected buyers. Can we send the new explanation?",
        assignments: [assignment("Prepare customer replies", "readTickets", "replyTickets")],
        request: { person: "Sofia", text: "Check the payment retry reply before sending." },
      },
    ],
  },
  {
    name: "Commerce",
    x: 0.298,
    y: 0.21,
    color: "light-dark(#b54a16, #ff9856)",
    members: [
      {
        name: "Checkout Dev",
        owner: "Julia",
        model: codex,
        task: "I added a retry hint for recoverable declines in #848. The preview is ready.",
        assignments: [
          assignment("Build retry interaction", "checkout", "storefront"),
          assignment("Publish the preview", "publish"),
        ],
      },
      {
        name: "Order Watch",
        owner: "Mateo",
        model: sonnet,
        task: "Seven paid orders still need confirmation. I tagged them for manual review.",
        assignments: [assignment("Flag unresolved orders", "orders", "writeOrder")],
      },
      {
        name: "Payments",
        owner: "Mateo",
        model: opus,
        task: "I matched 12 checkout failures to temporary card declines. Two need a second look.",
        assignments: [assignment("Diagnose card declines", "payments", "checkoutEvents")],
      },
    ],
  },
  {
    name: "Finance",
    x: 0.5,
    y: 0.145,
    color: "light-dark(#158158, #5cdaa1)",
    members: [
      {
        name: "Reconciliation",
        owner: "Pascal",
        model: codex,
        task: "I matched 316 invoices in #847. Two credits still need a manual decision.",
        assignments: [
          assignment("Match orders to invoices", "invoices", "warehouse"),
          assignment("Correct the matching job", "reconcile"),
        ],
        request: {
          person: "Pascal",
          text: "Confirm the two unmatched EU credits for the daily report.",
        },
      },
      {
        name: "Credit Monitor",
        owner: "Mateo",
        model: sonnet,
        task: "I matched 42 credit notes against their original invoices.",
        assignments: [assignment("Check credit notes", "credits", "invoices")],
      },
      {
        name: "Revenue Ops",
        owner: "Sofia",
        model: sonnet,
        task: "I posted the daily totals in #finance and updated 8 upcoming renewals.",
        assignments: [
          assignment("Share the daily close", "dashboard", "billingSlack"),
          assignment("Update renewal notes", "deals", "addNote"),
        ],
      },
    ],
  },
  {
    name: "Data",
    x: 0.702,
    y: 0.21,
    color: "light-dark(#186dba, #6dbbff)",
    members: [
      {
        name: "Analytics Engineer",
        owner: "Mateo",
        model: codex,
        task: "I removed cancelled orders from the rollup in #846 and ran a backfill for seven days.",
        assignments: [assignment("Fix daily order totals", "sql", "transform")],
      },
      {
        name: "Data Quality",
        owner: "Pascal",
        model: opus,
        task: "Daily order counts now match across the EU store and BigQuery.",
        assignments: [assignment("Compare EU order counts", "warehouse", "orders")],
      },
      {
        name: "BI Publisher",
        owner: "Julia",
        model: sonnet,
        task: "Looker has the latest revenue totals and activation numbers.",
        assignments: [
          assignment("Refresh the revenue board", "dashboard"),
          assignment("Compare activation rates", "funnel"),
        ],
      },
    ],
  },
  {
    name: "Growth",
    x: 0.902,
    y: 0.155,
    color: "light-dark(#9741ba, #e698ff)",
    members: [
      {
        name: "Lifecycle",
        owner: "Sofia",
        model: codex,
        task: "I added a setup checklist to the trial email in #845. The campaign is ready for review.",
        assignments: [assignment("Update trial sequence", "onboarding", "draftCampaign")],
        request: { person: "Julia", text: "Approve the trial email before the next send." },
      },
      {
        name: "Experiment Lead",
        owner: "Julia",
        model: opus,
        task: "Activation rose by 4.2 points in the new onboarding cohort. I kept rollout at 20%.",
        assignments: [assignment("Manage onboarding rollout", "funnel", "experiment")],
      },
      {
        name: "Audience Sync",
        owner: "Sofia",
        model: sonnet,
        task: "I matched 960 trials to the onboarding list and checked yesterday’s opens.",
        assignments: [assignment("Compare campaign reach", "segments", "campaignStats")],
      },
    ],
  },
  {
    name: "Reliability",
    x: 0.702,
    y: 0.825,
    color: "light-dark(#5650c8, #afa0ff)",
    members: [
      {
        name: "Incident Lead",
        owner: "Mateo",
        model: opus,
        task: "I opened a checkout incident after three elevated error windows in Europe.",
        assignments: [assignment("Escalate checkout spikes", "errors", "escalate")],
        request: {
          person: "Mateo",
          text: "Review the checkout incident before closing the alert.",
        },
      },
      {
        name: "Edge Ops",
        owner: "Pascal",
        model: codex,
        task: "I shortened the checkout cache window in #849. Traffic is back to its normal range.",
        assignments: [
          assignment("Review regional delivery", "traffic"),
          assignment("Refresh checkout assets", "edge", "cache"),
        ],
      },
      {
        name: "Regression Watch",
        owner: "Mateo",
        model: sonnet,
        task: "The checkout fix passed staging. I marked the regression as resolved in Sentry.",
        assignments: [
          assignment("Check the latest preview", "buildLogs", "incidents"),
          assignment("Close staging regressions", "resolve"),
        ],
      },
    ],
  },
];

// Every task also needs access to the agent's configured inference model.
export const factory: Node[] = organization.map((group) => ({
  ...group,
  members: group.members.map((agent) => {
    const model = agent.model === opus ? "opus" : agent.model === sonnet ? "sonnet" : "codex";
    return {
      ...agent,
      assignments: agent.assignments.map(({ task, needs }) => assignment(task, ...needs, model)),
    };
  }),
}));

export const agents = factory.flatMap((node) => node.members);

export const eventKinds = ["Webhook", "Message", "Trigger", "Summon", "Handoff"] as const;
export type EventKind = (typeof eventKinds)[number];
export type Flow = {
  from: string;
  to: string;
  kind: EventKind;
  trigger: string;
  message: string;
};

function flow(from: string, to: string, kind: EventKind, trigger: string, message: string): Flow {
  return { from, to, kind, trigger, message };
}

export const events = [
  flow(
    "Inbox Triage",
    "Support Writer",
    "Handoff",
    "PAY-91 documented",
    "Clarify pending holds in the payment guide.",
  ),
  flow(
    "Support Writer",
    "Customer Reply",
    "Message",
    "Help article ready · #844",
    "Use the new explanation in the reply draft.",
  ),
  flow(
    "Inbox Triage",
    "Payments",
    "Trigger",
    "Intercom · 14 new reports",
    "Check whether the duplicate holds correspond to actual charges.",
  ),
  flow(
    "Slack Intake",
    "Inbox Triage",
    "Message",
    "Support escalation",
    "Customers report two attempts after a retry.",
  ),
  flow(
    "Payments",
    "Checkout Dev",
    "Handoff",
    "Temporary decline identified",
    "Show a retry hint only on recoverable declines.",
  ),
  flow(
    "Payments",
    "Order Watch",
    "Trigger",
    "Order reconciliation requested",
    "Tag any paid orders still pending confirmation.",
  ),
  flow(
    "Order Watch",
    "Reconciliation",
    "Message",
    "Shopify · orders updated",
    "Seven orders require matching against Stripe.",
  ),
  flow(
    "Checkout Dev",
    "Designer",
    "Handoff",
    "Checkout preview ready",
    "Review the copy and spacing in the new hint.",
  ),
  flow(
    "Credit Monitor",
    "Reconciliation",
    "Webhook",
    "Stripe · credit_note.created",
    "Include 42 credit notes in the next reconciliation.",
  ),
  flow(
    "Reconciliation",
    "Revenue Ops",
    "Handoff",
    "Daily close ready",
    "Publish the matched totals for today.",
  ),
  flow(
    "Reconciliation",
    "Orchestrator",
    "Message",
    "Close awaiting approval",
    "Hold the final report until both credits have been checked.",
  ),
  flow(
    "Data Quality",
    "Reconciliation",
    "Handoff",
    "EU orders verified",
    "Use the reconciled order totals for the daily close.",
  ),
  flow(
    "Analytics Engineer",
    "Data Quality",
    "Trigger",
    "BigQuery · refresh completed",
    "Compare the new order rollup to the store.",
  ),
  flow(
    "Data Quality",
    "BI Publisher",
    "Handoff",
    "Warehouse checks passed",
    "Refresh the Looker revenue dashboard.",
  ),
  flow(
    "BI Publisher",
    "Experiment Lead",
    "Message",
    "Activation report updated",
    "The onboarding changes improved activation by 4.2 points.",
  ),
  flow(
    "Audience Sync",
    "Lifecycle",
    "Webhook",
    "HubSpot · list refreshed",
    "960 active trials are eligible for the next send.",
  ),
  flow(
    "Experiment Lead",
    "Lifecycle",
    "Trigger",
    "Cohort updated",
    "Use the approved checklist for the day three email.",
  ),
  flow(
    "Lifecycle",
    "QA Agent",
    "Summon",
    "Email draft ready",
    "Check the link to the report preview.",
  ),
  flow(
    "Incident Lead",
    "Edge Ops",
    "Summon",
    "PagerDuty · checkout incident",
    "Compare regional delivery times before and after the release.",
  ),
  flow(
    "Edge Ops",
    "Regression Watch",
    "Handoff",
    "Edge preview updated",
    "Verify the checkout regression in staging.",
  ),
  flow(
    "Observability",
    "Incident Lead",
    "Trigger",
    "Datadog · checkout alert",
    "Investigate elevated checkout errors in Europe.",
  ),
  flow(
    "Regression Watch",
    "Release Manager",
    "Message",
    "Preview verified",
    "Checkout is ready for the next release window.",
  ),
  flow(
    "Regression Watch",
    "Incident Lead",
    "Handoff",
    "Vercel · preview verified",
    "Preview logs are clean. Check the incident timeline before closing.",
  ),
  flow(
    "Policy Agent",
    "Release Manager",
    "Message",
    "Review requested · POL-184",
    "Hold the rollout until the export columns are approved.",
  ),
  flow(
    "Observability",
    "Release Manager",
    "Handoff",
    "Staging checks completed",
    "Staging looks healthy. The release window can be scheduled.",
  ),
  flow(
    "Build Agent",
    "Observability",
    "Trigger",
    "Preview published",
    "Check the latency of report downloads in staging.",
  ),
  flow(
    "Cost Monitor",
    "Build Agent",
    "Message",
    "Weekly budget check",
    "Preview budget available for build #842.",
  ),
  flow(
    "QA Agent",
    "Release Manager",
    "Trigger",
    "QA suite passed",
    "Prepare the release notes for v2.8.0.",
  ),
  flow(
    "Orchestrator",
    "QA Agent",
    "Summon",
    "Review completed · #842",
    "Run export scenarios against the latest preview.",
  ),
  flow(
    "Compliance",
    "Audit Log",
    "Message",
    "Policy review completed",
    "Record the export review in the audit log.",
  ),
  flow(
    "Compliance",
    "Policy Agent",
    "Handoff",
    "Column list reviewed",
    "Confirm whether team names can appear in exported reports.",
  ),
  flow(
    "Orchestrator",
    "Policy Agent",
    "Trigger",
    "Export schema changed",
    "Review the new report columns for POL-184.",
  ),
  flow(
    "Policy Agent",
    "QA Agent",
    "Message",
    "Column policy updated",
    "Include a scenario for hiding team names.",
  ),
  flow(
    "Orchestrator",
    "Build Agent",
    "Summon",
    "Ready for staging · #842",
    "Build a release candidate from the approved changes.",
  ),
  flow(
    "Code Review",
    "Orchestrator",
    "Handoff",
    "Pull request reviewed",
    "Review is complete. Start QA and staging for #842.",
  ),
  flow(
    "Frontend",
    "Code Review",
    "Trigger",
    "Release notes ready · #843",
    "Please check that #843 describes the new Export button and links to the right guide.",
  ),
  flow(
    "Backend",
    "Frontend",
    "Message",
    "Endpoint ready",
    "The reports endpoint accepts a date range and returns a CSV.",
  ),
  flow(
    "GitHub Sync",
    "Backend",
    "Webhook",
    "GitHub · issues.assigned",
    "POL-184 assigned. Implement the CSV export endpoint.",
  ),
  flow(
    "GitHub Sync",
    "Orchestrator",
    "Webhook",
    "GitHub · issues.opened",
    "Track the engineering work for POL-184.",
  ),
  flow(
    "Designer",
    "Frontend",
    "Handoff",
    "Design ready in Figma",
    "Use the download interaction from the reports toolbar.",
  ),
  flow(
    "Planner",
    "Orchestrator",
    "Handoff",
    "Linear · POL-184 planned",
    "Coordinate implementation of filtered CSV exports.",
  ),
  flow(
    "Planner",
    "Designer",
    "Summon",
    "Task created · POL-185",
    "Draft the export interaction for the reports toolbar.",
  ),
  flow(
    "Researcher",
    "Planner",
    "Message",
    "Customer feedback collected",
    "Three teams use date filters before exporting.",
  ),
  flow(
    "Slack Intake",
    "Planner",
    "Webhook",
    "Slack · #product · app_mention",
    "Can we export the current reports view as CSV?",
  ),
  flow(
    "Slack Intake",
    "Orchestrator",
    "Message",
    "Linear · issue created",
    "New request POL-184 from #product.",
  ),
];

export function groupOf(name: string) {
  const group = factory.find((node) => node.members.some((member) => member.name === name));
  if (!group) throw new Error(`Unknown agent ${name}`);
  return group;
}

export function nodeFor(name: string): Node {
  const node = factory.find((entry) => entry.name === name);
  if (node) return node;
  const group = groupOf(name);
  const index = group.members.findIndex((member) => member.name === name);
  return { ...group, name, members: [group.members[index]!] };
}

export const pullRequests = [
  {
    number: 842,
    color: "light-dark(#2858c7, #8dbaff)",
    title: "Export filtered reports as CSV",
    repo: "flode/reports",
    status: "Approved",
    author: "Frontend",
    opened: "42m ago",
    branch: "feat/csv-export",
    base: "main",
    summary:
      "Adds a CSV export to the reports toolbar. The new endpoint applies the current date range and column permissions before returning the file.",
    activeAgent: "QA Agent",
    files: [
      { path: "web/reports/Toolbar.tsx", additions: 24, deletions: 3 },
      { path: "api/reports/export.ts", additions: 71, deletions: 0 },
      { path: "api/reports/columns.ts", additions: 12, deletions: 5 },
      { path: "tests/export.spec.ts", additions: 36, deletions: 0 },
    ],
    agents: [
      "GitHub Sync",
      "Frontend",
      "Backend",
      "Code Review",
      "Orchestrator",
      "QA Agent",
      "Build Agent",
      "Policy Agent",
    ],
  },
  {
    number: 843,
    color: "light-dark(#7845b4, #d0acff)",
    title: "Prepare the v2.8.0 release notes",
    repo: "flode/reports",
    status: "In review",
    author: "Release Manager",
    opened: "8m ago",
    branch: "docs/release-2.8.0",
    base: "main",
    summary:
      "Documents CSV exports and permission changes for v2.8.0. Adds a changelog entry and links to the release guide.",
    activeAgent: "Code Review",
    files: [
      { path: "CHANGELOG.md", additions: 9, deletions: 2 },
      { path: "docs/releases/v2.8.0.md", additions: 32, deletions: 0 },
    ],
    agents: ["GitHub Sync", "Release Manager", "Code Review"],
  },
  {
    number: 844,
    color: "light-dark(#c44359, #ff7d94)",
    title: "Explain payment holds after a retry",
    repo: "flode/help",
    status: "In review",
    author: "Support Writer",
    opened: "24m ago",
    branch: "docs/payment-holds",
    base: "main",
    summary:
      "Explains the difference between a temporary hold and a settled payment. Links to the bank timeline.",
    activeAgent: "Support Writer",
    files: [
      { path: "billing/retries.md", additions: 34, deletions: 5 },
      { path: "billing/faq.md", additions: 12, deletions: 4 },
    ],
    agents: ["Support Writer", "Customer Reply", "Inbox Triage"],
  },
  {
    number: 845,
    color: "light-dark(#9741ba, #e698ff)",
    title: "Add a setup checklist to the day three email",
    repo: "flode/growth",
    status: "Draft",
    author: "Lifecycle",
    opened: "16m ago",
    branch: "feat/trial-checklist",
    base: "main",
    summary:
      "Adds a three-step activation checklist to the trial email and updates its plain text fallback.",
    activeAgent: "Lifecycle",
    files: [
      { path: "emails/day-3.tsx", additions: 61, deletions: 19 },
      { path: "emails/day-3.txt", additions: 9, deletions: 2 },
    ],
    agents: ["Lifecycle", "Audience Sync", "Experiment Lead"],
  },
  {
    number: 846,
    color: "light-dark(#186dba, #6dbbff)",
    title: "Exclude cancelled orders from daily totals",
    repo: "flode/data",
    status: "Approved",
    author: "Analytics Engineer",
    opened: "12m ago",
    branch: "fix/cancelled-orders",
    base: "main",
    summary: "Rebuilds seven days of order data and validates the totals against the EU store.",
    activeAgent: "Analytics Engineer",
    files: [
      { path: "models/orders_daily.sql", additions: 17, deletions: 4 },
      { path: "models/orders_daily.yml", additions: 8, deletions: 1 },
    ],
    agents: ["Analytics Engineer", "Data Quality", "BI Publisher"],
  },
  {
    number: 847,
    color: "light-dark(#158158, #5cdaa1)",
    title: "Match credits against the original invoice",
    repo: "flode/finance",
    status: "In review",
    author: "Reconciliation",
    opened: "9m ago",
    branch: "fix/credit-matching",
    base: "main",
    summary:
      "Reconciles partial credits before the daily close and reports any unmatched rows for review.",
    activeAgent: "Reconciliation",
    files: [
      { path: "jobs/reconcile.ts", additions: 53, deletions: 11 },
      { path: "jobs/reconcile.test.ts", additions: 41, deletions: 0 },
    ],
    agents: ["Reconciliation", "Credit Monitor", "Data Quality"],
  },
  {
    number: 848,
    color: "light-dark(#b54a16, #ff9856)",
    title: "Show retry hints for temporary card declines",
    repo: "flode/storefront",
    status: "Draft",
    author: "Checkout Dev",
    opened: "6m ago",
    branch: "fix/decline-hints",
    base: "main",
    summary:
      "Offers a retry for recoverable payment errors and preserves the current shopping cart.",
    activeAgent: "Checkout Dev",
    files: [
      { path: "checkout/Payment.tsx", additions: 63, deletions: 14 },
      { path: "checkout/messages.ts", additions: 12, deletions: 1 },
    ],
    agents: ["Checkout Dev", "Payments", "Designer", "Regression Watch"],
  },
  {
    number: 849,
    color: "light-dark(#5650c8, #afa0ff)",
    title: "Shorten the checkout cache window",
    repo: "flode/edge",
    status: "Approved",
    author: "Edge Ops",
    opened: "3m ago",
    branch: "fix/checkout-cache",
    base: "main",
    summary:
      "Sets a shorter lifetime for checkout assets during rollouts and retains the existing defaults elsewhere.",
    activeAgent: "Edge Ops",
    files: [
      { path: "rules/checkout.ts", additions: 18, deletions: 6 },
      { path: "rules/checkout.test.ts", additions: 21, deletions: 0 },
    ],
    agents: ["Edge Ops", "Incident Lead", "Observability"],
  },
];

export type PullRequest = (typeof pullRequests)[number];

export function openPulls(node: Node) {
  return pullRequests.filter((pr) => node.members.some((agent) => pr.agents.includes(agent.name)));
}

export function integrations(node: Node, access: Access) {
  return [
    ...new Set(
      node.members.flatMap((agent) => granted(agent, access).map((id) => permissions[id].tool)),
    ),
  ];
}

export type Selection = { node: Node } | { event: Flow };
export type Decisions = Record<string, "Approved" | "Changes requested">;

export function pending(node: Node, decisions: Decisions, viewer?: Person) {
  return node.members.filter(
    (agent) =>
      agent.request && !decisions[agent.name] && (!viewer || agent.request.person === viewer),
  );
}

export function nodeStatus(node: Node, decisions: Decisions) {
  if (pending(node, decisions).length) return "Waiting";
  return node.members.every((agent) => agent.idle) ? "Idle" : "Running";
}

export function connections(node: Node) {
  return events.filter((event) =>
    node.members.some((agent) => agent.name === event.from || agent.name === event.to),
  );
}
