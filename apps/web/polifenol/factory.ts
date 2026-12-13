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

export const factory: Node[] = [
  {
    name: "Slack Intake",
    color: "light-dark(#0c859a, #70d4ee)",
    x: 0.095,
    y: 0.29,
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
    x: 0.287,
    y: 0.17,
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
    x: 0.095,
    y: 0.66,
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
    x: 0.294,
    y: 0.754,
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
    y: 0.448,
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
    y: 0.17,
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
    x: 0.905,
    y: 0.29,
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
    x: 0.706,
    y: 0.754,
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
    x: 0.905,
    y: 0.66,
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
];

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
