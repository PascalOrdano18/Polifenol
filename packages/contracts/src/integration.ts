import * as Schema from "effect/Schema";

import { AgentDefinition } from "./agentDefinition.ts";
import { ScheduledTaskId, TrimmedNonEmptyString } from "./baseSchemas.ts";

/**
 * The two GitHub Apps agents act through. They are separate apps because GitHub does not let an
 * account approve its own pull request: the writer opens it, the reviewer approves it.
 */
export const IntegrationGitHubRole = Schema.Literals(["writer", "reviewer"]);
export type IntegrationGitHubRole = typeof IntegrationGitHubRole.Type;

export const IntegrationGitHubApp = Schema.Struct({
  role: IntegrationGitHubRole,
  /** `needs-install`: the app exists but is installed on no account yet. */
  status: Schema.Literals(["not-created", "needs-install", "connected"]),
  name: Schema.NullOr(Schema.String),
  appUrl: Schema.NullOr(Schema.String),
  installUrl: Schema.NullOr(Schema.String),
  /** The user or organization the app is installed on. */
  account: Schema.NullOr(Schema.String),
  /** The repositories it is installed on, as `owner/name`, which an agent can be narrowed to. */
  repositories: Schema.Array(Schema.String),
  /** Whether the installation lets agents read CI results. Apps made before this ask for it. */
  ci: Schema.Boolean,
  /** Where the app's owner grants it more permissions. */
  permissionsUrl: Schema.NullOr(Schema.String),
});
export type IntegrationGitHubApp = typeof IntegrationGitHubApp.Type;

/**
 * A Slack app the workspace's own admin creates from T3's manifest. Its bot token is pasted in
 * once, which is the pattern for a service that cannot hand an app's key back by itself.
 */
export const IntegrationSlack = Schema.Struct({
  status: Schema.Literals(["not-connected", "connected"]),
  team: Schema.NullOr(Schema.String),
  bot: Schema.NullOr(Schema.String),
  /** Opens Slack's "create an app" page with the manifest filled in. */
  createUrl: Schema.String,
  /** The channels the bot has been invited to, which is where any agent can be given access. */
  channels: Schema.Array(Schema.String),
  /** `off`: no app-level token saved. `connecting`: saved, but Slack is not sending events yet. */
  mentions: Schema.Literals(["off", "connecting", "listening"]),
});
export type IntegrationSlack = typeof IntegrationSlack.Type;

/**
 * A Linear OAuth application the workspace's own admin creates. Agents reach Linear as the
 * application through the issue tools, never as a person.
 */
export const IntegrationLinear = Schema.Struct({
  status: Schema.Literals(["not-connected", "connected"]),
  /** The Linear workspace the application acts in. */
  account: Schema.NullOr(Schema.String),
  /** The teams the application reaches, which an agent can be narrowed to. */
  teams: Schema.Array(Schema.Struct({ key: Schema.String, name: Schema.String })),
  createUrl: Schema.String,
});
export type IntegrationLinear = typeof IntegrationLinear.Type;

/** A Vercel token an admin pastes once. Agents reach deployments through tools, never the token. */
export const IntegrationVercel = Schema.Struct({
  status: Schema.Literals(["not-connected", "connected"]),
  /** The team or account the token acts in. */
  account: Schema.NullOr(Schema.String),
  /** The projects it reaches, which an agent can be narrowed to. */
  projects: Schema.Array(Schema.String),
  createUrl: Schema.String,
});
export type IntegrationVercel = typeof IntegrationVercel.Type;

/** A transactional email account with a verified domain. Each agent gets an address on it. */
export const IntegrationEmail = Schema.Struct({
  status: Schema.Literals(["not-connected", "connected"]),
  /** The domain agents send from and receive at. */
  domain: Schema.NullOr(Schema.String),
  createUrl: Schema.String,
});
export type IntegrationEmail = typeof IntegrationEmail.Type;

export const IntegrationsState = Schema.Struct({
  github: Schema.Array(IntegrationGitHubApp),
  slack: IntegrationSlack,
  linear: IntegrationLinear,
  vercel: IntegrationVercel,
  email: IntegrationEmail,
  /** Whether agent sessions that start now are routed through the credential proxy. */
  proxyActive: Schema.Boolean,
});
export type IntegrationsState = typeof IntegrationsState.Type;

/** Everything the organization graph shows that is real: connections, agents and their tasks. */
export const PolifenolLiveState = Schema.Struct({
  integrations: IntegrationsState,
  agents: Schema.Array(AgentDefinition),
  tasks: Schema.Array(Schema.Struct({ id: ScheduledTaskId, title: Schema.String })),
});
export type PolifenolLiveState = typeof PolifenolLiveState.Type;

export const IntegrationGitHubStartInput = Schema.Struct({
  role: IntegrationGitHubRole,
  /** The origin the browser reaches this environment on; GitHub redirects back to it. */
  baseUrl: Schema.String,
  /** Create the app under this organization instead of the signed-in user's account. */
  organization: Schema.NullOr(TrimmedNonEmptyString.check(Schema.isPattern(/^[A-Za-z0-9-]+$/))),
});
export type IntegrationGitHubStartInput = typeof IntegrationGitHubStartInput.Type;

export const IntegrationGitHubStartResult = Schema.Struct({ url: Schema.String });
export type IntegrationGitHubStartResult = typeof IntegrationGitHubStartResult.Type;

export const IntegrationGitHubRoleInput = Schema.Struct({ role: IntegrationGitHubRole });
export type IntegrationGitHubRoleInput = typeof IntegrationGitHubRoleInput.Type;

export const IntegrationSlackConnectInput = Schema.Struct({
  /** The app's bot token. Null disconnects. */
  token: Schema.NullOr(TrimmedNonEmptyString.check(Schema.isMaxLength(512))),
});
export type IntegrationSlackConnectInput = typeof IntegrationSlackConnectInput.Type;

export const IntegrationLinearConnectInput = Schema.Struct({
  /** The application's client id and secret. Null disconnects. */
  credentials: Schema.NullOr(
    Schema.Struct({
      clientId: TrimmedNonEmptyString.check(Schema.isMaxLength(256)),
      clientSecret: TrimmedNonEmptyString.check(Schema.isMaxLength(512)),
    }),
  ),
});
export type IntegrationLinearConnectInput = typeof IntegrationLinearConnectInput.Type;

export const IntegrationVercelConnectInput = Schema.Struct({
  /** A Vercel access token, scoped to the team agents work in. Null disconnects. */
  token: Schema.NullOr(TrimmedNonEmptyString.check(Schema.isMaxLength(512))),
});
export type IntegrationVercelConnectInput = typeof IntegrationVercelConnectInput.Type;

export const IntegrationEmailConnectInput = Schema.Struct({
  /** The email service's API key and the verified domain to use. Null disconnects. */
  account: Schema.NullOr(
    Schema.Struct({
      apiKey: TrimmedNonEmptyString.check(Schema.isMaxLength(512)),
      /** Needed only when the key reaches several verified domains, or cannot list them. */
      domain: Schema.NullOr(TrimmedNonEmptyString.check(Schema.isMaxLength(253))),
    }),
  ),
});
export type IntegrationEmailConnectInput = typeof IntegrationEmailConnectInput.Type;

export const IntegrationSlackSettingsInput = Schema.Struct({
  /**
   * The app-level token: it lets this server open the connection Slack sends mentions over, so
   * the machine needs no public address. Null removes it, and mentions then start nothing.
   */
  appToken: Schema.NullOr(TrimmedNonEmptyString.check(Schema.isMaxLength(512))),
});
export type IntegrationSlackSettingsInput = typeof IntegrationSlackSettingsInput.Type;

export class IntegrationError extends Schema.TaggedError<IntegrationError>()("IntegrationError", {
  reason: Schema.Literals(["invalid-base-url", "expired", "rejected", "unavailable", "storage"]),
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message() {
    switch (this.reason) {
      case "invalid-base-url":
        return "This address can't receive the redirect.";
      case "expired":
        return "This setup link expired. Start again from Settings.";
      case "rejected":
        return "The service didn't accept this. Check the token or permissions and try again.";
      case "unavailable":
        return "Couldn't reach the service. Try again.";
      case "storage":
        return "Couldn't save the integration.";
    }
  }
}
