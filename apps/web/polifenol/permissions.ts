import type { Agent } from "./factory";

function permission(tool: string, action: string, resource: string, purpose: string) {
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
