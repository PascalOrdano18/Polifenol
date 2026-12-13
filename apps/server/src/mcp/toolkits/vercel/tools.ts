import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as VercelApp from "../../../integrations/VercelApp.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    VercelApp.VercelApp,
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
  ],
};

const Deployment = Schema.Struct({
  id: Schema.String,
  project: Schema.String,
  url: Schema.NullOr(Schema.String),
  state: Schema.String,
  target: Schema.String,
  branch: Schema.NullOr(Schema.String),
  commit: Schema.NullOr(Schema.String),
  createdAt: Schema.NullOr(Schema.String),
  error: Schema.NullOr(Schema.String),
});
const DeploymentRef = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(300)).annotate({
  description: "Deployment id or its URL.",
});

const VercelDeploymentsTool = Tool.make("vercel_deployments", {
  ...shared,
  description:
    "List a Vercel project's latest deployments, newest first: state, preview URL, branch and commit. Use to find the deployment of a branch you pushed.",
  parameters: Schema.Struct({
    project: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120)).annotate({
      description: "Vercel project name.",
    }),
    limit: Schema.optionalKey(
      Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 50 })).annotate({
        description: "Default 10.",
      }),
    ),
  }),
  success: Schema.Struct({ deployments: Schema.Array(Deployment) }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWhileVercelOff);

const VercelDeploymentTool = Tool.make("vercel_deployment", {
  ...shared,
  description:
    "Read one Vercel deployment. With `logs`, also the end of its build log, where a failed build's error is.",
  parameters: Schema.Struct({
    deployment: DeploymentRef,
    logs: Schema.optionalKey(Schema.Boolean),
  }),
  success: Schema.Struct({
    ...Deployment.fields,
    log: Schema.NullOr(Schema.Array(Schema.String)),
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWhileVercelOff);

const VercelReleaseTool = Tool.make("vercel_release", {
  ...shared,
  description:
    "Change what production serves on Vercel, only when the user or your instructions ask: `promote` points it at this deployment, `rollback` points it back at this earlier one.",
  parameters: Schema.Struct({
    deployment: DeploymentRef,
    action: Schema.Literals(["promote", "rollback"]),
  }),
  success: Deployment,
})
  .annotate(Tool.Destructive, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWhileVercelOff);

export const VercelToolkit = Toolkit.make(
  VercelDeploymentsTool,
  VercelDeploymentTool,
  VercelReleaseTool,
);
