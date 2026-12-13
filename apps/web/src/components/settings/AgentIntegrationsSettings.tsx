import type {
  EnvironmentId,
  IntegrationGitHubApp,
  IntegrationGitHubRole,
  IntegrationSlack,
} from "@t3tools/contracts";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { useAtomValue } from "@effect/atom-react";
import * as Option from "effect/Option";
import { T, useGT, Var } from "gt-react";
import { ExternalLinkIcon } from "lucide-react";
import { useId, useState } from "react";

import { ensureLocalApi } from "../../localApi";
import { issueTrackerBindings } from "@t3tools/client-runtime/state/issue-trackers";
import { integrationEnvironment } from "../../state/integrations";
import { issueTrackerEnvironment } from "../../state/issueTrackers";
import { useEnvironmentQuery } from "../../state/query";
import { usePreparedConnection } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { GitHubIcon, LinearIcon, SlackIcon } from "../Icons";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { EmailSection, VercelSection } from "./AgentIntegrationsServices";
import { ProjectBindings } from "./IssueTrackerSettings";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";

const ROLES = ["writer", "reviewer"] as const satisfies ReadonlyArray<IntegrationGitHubRole>;

export function AgentIntegrationsSettingsPanel() {
  const setting = useSearchableSetting();
  const { environment } = useSettingsScope();
  return (
    <SettingsPageContainer>
      {environment?.connection.phase === "connected" ? (
        <>
          <GitHubApps key={environment.environmentId} environmentId={environment.environmentId} />
          <LinearSection
            key={`linear:${environment.environmentId}`}
            environmentId={environment.environmentId}
          />
          <SlackSection
            key={`slack:${environment.environmentId}`}
            environmentId={environment.environmentId}
          />
          <PastedKeyServices
            key={`keys:${environment.environmentId}`}
            environmentId={environment.environmentId}
          />
        </>
      ) : (
        <SettingsSection {...setting("agent-integrations-github")}>
          <p className="px-4 py-3 text-sm text-muted-foreground">
            <T>Connect an environment to set up the accounts its agents act through.</T>
          </p>
        </SettingsSection>
      )}
    </SettingsPageContainer>
  );
}

/** The services connected by pasting one key: Vercel and email. */
function PastedKeyServices({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const state = useEnvironmentQuery(integrationEnvironment.state({ environmentId, input: {} }));
  if (!state.data) return null;
  return (
    <>
      <VercelSection environmentId={environmentId} vercel={state.data.vercel} />
      <EmailSection environmentId={environmentId} email={state.data.email} />
    </>
  );
}

function GitHubApps({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const setting = useSearchableSetting();
  const gt = useGT();
  const organizationId = useId();
  const state = useEnvironmentQuery(integrationEnvironment.state({ environmentId, input: {} }));
  const [organization, setOrganization] = useState("");
  const apps = state.data?.github ?? [];
  const connected = apps.some((app) => app.status === "connected");
  const creating = apps.some((app) => app.status === "not-created");

  return (
    <SettingsSection
      {...setting("agent-integrations-github")}
      icon={<GitHubIcon className="size-3.5" />}
      description={
        <T>
          Agents act on GitHub as two apps of their own, not as you. There are two because GitHub
          does not let an account approve its own pull request. Set them up once per environment.
        </T>
      }
    >
      {creating ? (
        <SettingsRow
          title={<label htmlFor={organizationId}>{gt`Organization`}</label>}
          description={gt`Leave empty to create the apps under your own GitHub account.`}
          control={
            <div className="w-full min-w-0 @min-[32rem]/settings-row:w-56">
              <Input
                id={organizationId}
                size="sm"
                autoComplete="off"
                spellCheck={false}
                value={organization}
                onChange={(event) => setOrganization(event.target.value)}
              />
            </div>
          }
        />
      ) : null}
      {ROLES.map((role) => (
        <GitHubAppRow
          key={role}
          environmentId={environmentId}
          role={role}
          app={apps.find((app) => app.role === role)}
          organization={organization.trim()}
        />
      ))}
      {connected ? (
        <p className="px-4 py-3 text-xs text-muted-foreground">
          {state.data?.proxyActive ? (
            <T>
              Claude and Codex sessions that start from now on use these apps for GitHub. A session
              that is already running keeps its own sign-in until it restarts.
            </T>
          ) : (
            <T>
              The apps are connected, but sessions can&apos;t be routed through them on this
              machine. Check that openssl is installed, then restart the server.
            </T>
          )}
        </p>
      ) : null}
    </SettingsSection>
  );
}

function GitHubAppRow({
  environmentId,
  role,
  app,
  organization,
}: {
  readonly environmentId: EnvironmentId;
  readonly role: IntegrationGitHubRole;
  readonly app: IntegrationGitHubApp | undefined;
  readonly organization: string;
}) {
  const gt = useGT();
  const prepared = usePreparedConnection(environmentId);
  const canEdit = useAtomValue(integrationEnvironment.startGitHubApp.permissionAtom(environmentId));
  const start = useAtomCommand(integrationEnvironment.startGitHubApp, { reportFailure: false });
  const refresh = useAtomCommand(integrationEnvironment.refreshGitHubApp, {
    reportFailure: false,
  });
  const remove = useAtomCommand(integrationEnvironment.removeGitHubApp, { reportFailure: false });
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const run = async (action: () => Promise<string | null>) => {
    setBusy(true);
    setFailure(null);
    const message = await action();
    setBusy(false);
    setFailure(message);
  };
  const failureOf = (result: Parameters<typeof squashAtomCommandFailure>[0]) => {
    const error = squashAtomCommandFailure(result);
    return error instanceof Error ? error.message : gt`The request failed.`;
  };

  const create = () =>
    run(async () => {
      if (Option.isNone(prepared)) return gt`This environment is not connected.`;
      const result = await start({
        environmentId,
        input: {
          role,
          baseUrl: prepared.value.httpBaseUrl,
          organization: organization.length === 0 ? null : organization,
        },
      });
      if (result._tag !== "Success") return failureOf(result);
      return ensureLocalApi()
        .shell.openExternal(result.value.url)
        .then(
          () => null,
          () => gt`The browser blocked the new tab. Allow pop-ups and try again.`,
        );
    });
  const act = (command: typeof refresh) => () =>
    run(async () => {
      const result = await command({ environmentId, input: { role } });
      return result._tag === "Success" ? null : failureOf(result);
    });

  const status = app?.status ?? "not-created";
  const what =
    role === "writer"
      ? gt`Pushes branches, opens pull requests and comments on issues.`
      : gt`Reviews and approves pull requests. Cannot push code.`;

  return (
    <SettingsRow
      title={
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="truncate">
            {app?.name ?? (role === "writer" ? gt`Agent app` : gt`Reviewer app`)}
          </span>
          {status === "connected" ? (
            <Badge variant="success" size="sm">
              <T>Connected</T>
            </Badge>
          ) : status === "needs-install" ? (
            <Badge variant="warning" size="sm">
              <T>Not installed</T>
            </Badge>
          ) : null}
        </span>
      }
      description={
        <>
          {what}
          {status === "connected" && app?.account ? (
            <>
              {" "}
              <T>
                Installed on <Var>{app.account}</Var>.
              </T>
            </>
          ) : null}
          {status === "needs-install" ? (
            <>
              {" "}
              <T>Install it on the repositories agents should work in.</T>
            </>
          ) : null}
          {status === "connected" && app ? (
            <>
              {" "}
              {app.ci ? (
                <T>Agents can read CI results.</T>
              ) : (
                <T>
                  It cannot read CI results yet: on GitHub, give it read access to Checks, Actions
                  and Commit statuses, then check again.
                </T>
              )}
            </>
          ) : null}
          {failure ? <span className="block text-destructive">{failure}</span> : null}
        </>
      }
      control={
        <fieldset disabled={!canEdit || busy} className="contents">
          <div className="flex shrink-0 items-center gap-2">
            {status === "not-created" ? (
              <Button size="sm" onClick={create}>
                <T>Create on GitHub</T>
              </Button>
            ) : null}
            {status === "needs-install" && app?.installUrl ? (
              <>
                <Button size="sm" variant="ghost" onClick={act(refresh)}>
                  <T>Check again</T>
                </Button>
                <Button
                  size="sm"
                  render={<a href={app.installUrl} target="_blank" rel="noreferrer noopener" />}
                >
                  <T>Install</T>
                  <ExternalLinkIcon aria-hidden className="size-3" />
                </Button>
              </>
            ) : null}
            {status === "connected" && app && !app.ci && app.permissionsUrl ? (
              <>
                <Button size="sm" variant="ghost" onClick={act(refresh)}>
                  <T>Check again</T>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  render={<a href={app.permissionsUrl} target="_blank" rel="noreferrer noopener" />}
                >
                  <T>Grant CI access</T>
                  <ExternalLinkIcon aria-hidden className="size-3" />
                </Button>
              </>
            ) : null}
            {status === "connected" && app?.installUrl ? (
              <Button
                size="sm"
                variant="ghost"
                render={<a href={app.installUrl} target="_blank" rel="noreferrer noopener" />}
              >
                <T>Repositories</T>
                <ExternalLinkIcon aria-hidden className="size-3" />
              </Button>
            ) : null}
            {status !== "not-created" ? (
              <Button size="sm" variant="ghost-destructive" onClick={act(remove)}>
                <T>Disconnect</T>
              </Button>
            ) : null}
          </div>
        </fieldset>
      }
    />
  );
}

function SlackSection({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const setting = useSearchableSetting();
  const gt = useGT();
  const tokenId = useId();
  const state = useEnvironmentQuery(integrationEnvironment.state({ environmentId, input: {} }));
  const canEdit = useAtomValue(integrationEnvironment.connectSlack.permissionAtom(environmentId));
  const connect = useAtomCommand(integrationEnvironment.connectSlack, { reportFailure: false });
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const slack = state.data?.slack;
  if (slack === undefined) return null;

  const submit = async (value: string | null) => {
    setBusy(true);
    setFailure(null);
    const result = await connect({ environmentId, input: { token: value } });
    setBusy(false);
    if (result._tag === "Success") {
      setToken("");
      return;
    }
    const error = squashAtomCommandFailure(result);
    setFailure(error instanceof Error ? error.message : gt`The request failed.`);
  };

  return (
    <SettingsSection
      {...setting("agent-integrations-slack")}
      icon={<SlackIcon className="size-3.5" />}
      description={
        <T>
          Agents post and read in Slack as one bot your workspace owns. A Slack admin creates it
          once; agents never see its token.
        </T>
      }
    >
      <fieldset disabled={!canEdit || busy} className="contents">
        {slack.status === "connected" ? (
          <SettingsRow
            title={
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="truncate">{slack.team}</span>
                <Badge variant="success" size="sm">
                  <T>Connected</T>
                </Badge>
              </span>
            }
            description={
              <>
                <T>
                  Posting as <Var>{slack.bot}</Var>. Invite it to each channel agents should use.
                </T>
                {failure ? <span className="block text-destructive">{failure}</span> : null}
              </>
            }
            control={
              <Button size="sm" variant="ghost-destructive" onClick={() => submit(null)}>
                <T>Disconnect</T>
              </Button>
            }
          />
        ) : (
          <>
            <SettingsRow
              title={gt`1. Create the app`}
              description={gt`Slack opens with the app already filled in. Pick your workspace and create it.`}
              control={
                <Button
                  size="sm"
                  render={<a href={slack.createUrl} target="_blank" rel="noreferrer noopener" />}
                >
                  <T>Create on Slack</T>
                  <ExternalLinkIcon aria-hidden className="size-3" />
                </Button>
              }
            />
            <SettingsRow
              title={<label htmlFor={tokenId}>{gt`2. Install it and paste its bot token`}</label>}
              description={
                <>
                  <T>
                    In the left menu of the Slack app page, open Install App and install it to your
                    workspace. Slack then shows a Bot User OAuth Token starting with xoxb-. Paste it
                    here.
                  </T>
                  {failure ? <span className="block text-destructive">{failure}</span> : null}
                </>
              }
              control={
                <div className="flex w-full min-w-0 items-center gap-2 @min-[32rem]/settings-row:w-80">
                  <Input
                    id={tokenId}
                    size="sm"
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="xoxb-…"
                    value={token}
                    onChange={(event) => setToken(event.target.value)}
                  />
                  <Button
                    size="sm"
                    disabled={token.trim().length === 0}
                    onClick={() => submit(token.trim())}
                  >
                    <T>Connect</T>
                  </Button>
                </div>
              }
            />
          </>
        )}
      </fieldset>
      {slack.status === "connected" ? (
        <SlackSettings key={slack.mentions} environmentId={environmentId} slack={slack} />
      ) : null}
    </SettingsSection>
  );
}

function SlackSettings({
  environmentId,
  slack,
}: {
  readonly environmentId: EnvironmentId;
  readonly slack: IntegrationSlack;
}) {
  const gt = useGT();
  const appTokenId = useId();
  const canEdit = useAtomValue(integrationEnvironment.updateSlack.permissionAtom(environmentId));
  const update = useAtomCommand(integrationEnvironment.updateSlack, { reportFailure: false });
  const [appToken, setAppToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const save = async (value: string | null) => {
    setBusy(true);
    setFailure(null);
    const result = await update({ environmentId, input: { appToken: value } });
    setBusy(false);
    if (result._tag === "Success") {
      setAppToken("");
      return;
    }
    const error = squashAtomCommandFailure(result);
    setFailure(error instanceof Error ? error.message : gt`The request failed.`);
  };

  return (
    <fieldset disabled={!canEdit || busy} className="contents">
      <SettingsRow
        title={gt`Channels the bot is in`}
        description={
          slack.channels.length === 0
            ? gt`None yet. Invite the bot to a channel in Slack. Each agent is then given its own channels below.`
            : gt`${{ channels: slack.channels.map((channel) => `#${channel}`).join(", ") }}. Each agent is given its own channels below.`
        }
      />
      <SettingsRow
        title={
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <label htmlFor={appTokenId}>{gt`Start agents by mentioning the bot`}</label>
            {slack.mentions === "listening" ? (
              <Badge variant="success" size="sm">
                <T>Listening</T>
              </Badge>
            ) : slack.mentions === "connecting" ? (
              <Badge variant="warning" size="sm">
                <T>Connecting</T>
              </Badge>
            ) : null}
          </span>
        }
        description={
          <>
            {slack.mentions === "off"
              ? gt`Optional. Lets people start an agent by mentioning the bot in Slack. To turn it on, generate an App-Level Token with connections:write under Basic Information in the Slack app.`
              : gt`People can start an agent by mentioning the bot in Slack. Each agent below chooses the channels it answers in.`}
            {failure ? <span className="block text-destructive">{failure}</span> : null}
          </>
        }
        control={
          slack.mentions === "off" ? (
            <div className="flex w-full min-w-0 items-center gap-2 @min-[32rem]/settings-row:w-80">
              <Input
                id={appTokenId}
                size="sm"
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder="xapp-…"
                value={appToken}
                onChange={(event) => setAppToken(event.target.value)}
              />
              <Button
                size="sm"
                disabled={appToken.trim().length === 0}
                onClick={() => save(appToken.trim())}
              >
                <T>Save</T>
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="ghost-destructive" onClick={() => save(null)}>
              <T>Turn off</T>
            </Button>
          )
        }
      />
    </fieldset>
  );
}

function LinearSection({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const setting = useSearchableSetting();
  const gt = useGT();
  const clientIdId = useId();
  const clientSecretId = useId();
  const state = useEnvironmentQuery(integrationEnvironment.state({ environmentId, input: {} }));
  const canEdit = useAtomValue(integrationEnvironment.connectLinear.permissionAtom(environmentId));
  const connect = useAtomCommand(integrationEnvironment.connectLinear, { reportFailure: false });
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const linear = state.data?.linear;
  // The issue tools read each project's linked team, so linking happens here, where Linear is set up.
  const trackers = useEnvironmentQuery(
    issueTrackerEnvironment.connections({ environmentId, input: {} }),
  );
  const tracker = trackers.data?.trackers.find((entry) => entry.tracker === "linear");
  if (linear === undefined) return null;

  const submit = async (disconnect: boolean) => {
    setBusy(true);
    setFailure(null);
    const result = await connect({
      environmentId,
      input: {
        credentials: disconnect
          ? null
          : { clientId: clientId.trim(), clientSecret: clientSecret.trim() },
      },
    });
    setBusy(false);
    if (result._tag === "Success") {
      setClientId("");
      setClientSecret("");
      return;
    }
    const error = squashAtomCommandFailure(result);
    setFailure(error instanceof Error ? error.message : gt`The request failed.`);
  };

  return (
    <SettingsSection
      {...setting("agent-integrations-linear")}
      icon={<LinearIcon className="size-3.5" />}
      description={
        <T>
          Agents read and update Linear issues as an application your workspace owns, not as a
          person. A Linear admin creates it once.
        </T>
      }
    >
      <fieldset disabled={!canEdit || busy} className="contents">
        {linear.status === "connected" ? (
          <SettingsRow
            title={
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="truncate">{linear.account ?? gt`Linear workspace`}</span>
                <Badge variant="success" size="sm">
                  <T>Connected</T>
                </Badge>
              </span>
            }
            description={
              <>
                <T>
                  Agents now reach Linear as this application. Link each project to its team below.
                </T>
                {failure ? <span className="block text-destructive">{failure}</span> : null}
              </>
            }
            control={
              <Button size="sm" variant="ghost-destructive" onClick={() => submit(true)}>
                <T>Disconnect</T>
              </Button>
            }
          />
        ) : (
          <>
            <SettingsRow
              title={gt`1. Create the application`}
              description={gt`In Linear, name it, turn on Client credentials, and save.`}
              control={
                <Button
                  size="sm"
                  render={<a href={linear.createUrl} target="_blank" rel="noreferrer noopener" />}
                >
                  <T>Create on Linear</T>
                  <ExternalLinkIcon aria-hidden className="size-3" />
                </Button>
              }
            />
            <SettingsRow
              title={<label htmlFor={clientIdId}>{gt`2. Paste its client ID and secret`}</label>}
              description={
                <>
                  <T>
                    Both are shown on the application&apos;s page. They are stored on the server.
                    This replaces a personal Linear key saved under Source control &amp; issues.
                  </T>
                  {failure ? <span className="block text-destructive">{failure}</span> : null}
                </>
              }
              control={
                <div className="flex w-full min-w-0 flex-col gap-2 @min-[32rem]/settings-row:w-80">
                  <Input
                    id={clientIdId}
                    size="sm"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={gt`Client ID`}
                    value={clientId}
                    onChange={(event) => setClientId(event.target.value)}
                  />
                  <div className="flex items-center gap-2">
                    <Input
                      id={clientSecretId}
                      size="sm"
                      type="password"
                      autoComplete="off"
                      spellCheck={false}
                      aria-label={gt`Client secret`}
                      placeholder={gt`Client secret`}
                      value={clientSecret}
                      onChange={(event) => setClientSecret(event.target.value)}
                    />
                    <Button
                      size="sm"
                      disabled={clientId.trim().length === 0 || clientSecret.trim().length === 0}
                      onClick={() => submit(false)}
                    >
                      <T>Connect</T>
                    </Button>
                  </div>
                </div>
              }
            />
          </>
        )}
      </fieldset>
      {linear.status === "connected" && tracker?.connected ? (
        <ProjectBindings
          environmentId={environmentId}
          tracker={tracker}
          bindings={issueTrackerBindings(trackers.data)}
          refreshing={trackers.isPending}
          refreshFailed={trackers.error !== null}
        />
      ) : null}
    </SettingsSection>
  );
}
