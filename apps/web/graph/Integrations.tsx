import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { AGENT_ACCESS_ALL, type AgentDefinition, type IntegrationsState } from "@t3tools/contracts";
import * as Equal from "effect/Equal";
import { T, useGT } from "gt-react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";

import { Button } from "../src/components/ui/button";
import { Checkbox } from "../src/components/ui/checkbox";
import { applyGrant, grantsOf } from "../src/polifenolGrants";
import { integrationEnvironment } from "../src/state/integrations";
import { useEnvironmentQuery } from "../src/state/query";
import { useAtomCommand } from "../src/state/use-atom-command";
import { useFactory } from "./context";
import { IntegrationIcon } from "./Identity";

const services = {
  github: "GitHub",
  slack: "Slack",
  linear: "Linear",
  vercel: "Vercel",
  email: "Email",
} as const;
const serviceIds = Object.keys(services) as (keyof typeof services)[];

function Account({
  status,
  details,
}: {
  status: IntegrationsState["github"][number]["status"] | IntegrationsState["slack"]["status"];
  details: (string | null)[];
}) {
  const gt = useGT();
  const label = {
    connected: gt`Connected`,
    "needs-install": gt`Not installed`,
    "not-created": gt`Not created`,
    "not-connected": gt`Not connected`,
  };
  return (
    <span className="block text-xs leading-5 break-words text-muted">
      <span
        className={
          status === "connected"
            ? "text-accent"
            : status === "needs-install"
              ? "text-warning"
              : undefined
        }
      >
        {label[status]}
      </span>
      {details.some(Boolean) && " · " + details.filter(Boolean).join(" · ")}
    </span>
  );
}

function Organization({ state }: { state: IntegrationsState }) {
  const { environmentId } = useFactory();
  const gt = useGT();
  const { github, linear, slack, vercel, email, proxyActive } = state;
  const mentions = { off: gt`Mentions off`, connecting: gt`Connecting`, listening: gt`Listening` };
  const accounts = {
    github: (
      <>
        {github.map((app) => (
          <Account
            key={app.role}
            status={app.status}
            details={[
              app.role === "writer" ? gt`Agent app` : gt`Reviewer app`,
              app.name,
              app.account,
              app.status === "connected" ? gt`Repositories` + " " + app.repositories.length : null,
              app.status === "connected" ? (app.ci ? "CI" : gt`CI unavailable`) : null,
            ]}
          />
        ))}
        {github.some((app) => app.status === "connected") && !proxyActive && (
          <span className="text-xs text-warning">
            <T>GitHub proxy inactive</T>
          </span>
        )}
      </>
    ),
    slack: (
      <Account
        status={slack.status}
        details={[
          slack.team,
          slack.bot,
          slack.status === "connected" ? gt`Channels` + " " + slack.channels.length : null,
          slack.status === "connected" ? mentions[slack.mentions] : null,
        ]}
      />
    ),
    linear: (
      <Account
        status={linear.status}
        details={[
          linear.account,
          linear.status === "connected" ? gt`Teams` + " " + linear.teams.length : null,
        ]}
      />
    ),
    vercel: (
      <Account
        status={vercel.status}
        details={[
          vercel.account,
          vercel.status === "connected" ? gt`Projects` + " " + vercel.projects.length : null,
        ]}
      />
    ),
    email: <Account status={email.status} details={[email.domain]} />,
  };
  return (
    <div className="divide-y divide-line rounded-xl border border-line bg-panel">
      {serviceIds.map((service) => (
        <Link
          key={service}
          to="/settings/agent-integrations"
          search={{ machine: environmentId }}
          hash={`agent-integrations-${service}`}
          className="flex items-center gap-3 p-4 first:rounded-t-xl last:rounded-b-xl hover:bg-hover"
        >
          <IntegrationIcon name={services[service]} size={21} />
          <span className="min-w-0 flex-1">
            <span className="font-semibold">
              {service === "email" ? <T>Email</T> : services[service]}
            </span>
            {accounts[service]}
          </span>
          <ChevronRight size={16} className="shrink-0 text-muted" />
        </Link>
      ))}
    </div>
  );
}

function useGrantCatalog(
  state: IntegrationsState,
  agent: AgentDefinition,
  recipients: Set<string>,
) {
  const gt = useGT();
  const catalog = new Map<string, string>();
  const all = AGENT_ACCESS_ALL;
  for (const app of state.github) {
    if (app.status !== "connected") continue;
    const role = app.role === "writer" ? gt`Push and open pull requests` : gt`Review pull requests`;
    for (const repo of [...app.repositories, all]) {
      catalog.set(
        `github:${app.role}:${repo}`,
        role + " · " + (repo === all ? gt`All repositories` : repo),
      );
    }
    if (app.role === agent.github.role && app.ci)
      catalog.set(`github:ci:${all}`, gt`Read CI results`);
  }
  if (state.slack.status === "connected") {
    const mentionState =
      !agent.slackMention || state.slack.mentions === "off"
        ? gt`Mentions off`
        : state.slack.mentions === "connecting"
          ? gt`Connecting`
          : null;
    for (const channel of state.slack.channels) {
      catalog.set(`slack:read:${channel}`, gt`Read messages` + " · #" + channel);
      catalog.set(`slack:post:${channel}`, gt`Post messages` + " · #" + channel);
      catalog.set(
        `slack:mention:${channel}`,
        [gt`Start on mentions`, "#" + channel, mentionState].filter(Boolean).join(" · "),
      );
    }
  }
  if (state.linear.status === "connected") {
    for (const { key, name } of [...state.linear.teams, { key: all, name: gt`All teams` }]) {
      const team = key === all ? name : `${key} · ${name}`;
      catalog.set(`linear:read:${key}`, gt`Read issues` + " · " + team);
      catalog.set(`linear:create:${key}`, gt`Create issues` + " · " + team);
      catalog.set(`linear:comment:${key}`, gt`Comment on issues` + " · " + team);
      catalog.set(`linear:status:${key}`, gt`Change issue status` + " · " + team);
    }
  }
  if (state.vercel.status === "connected") {
    for (const project of [...state.vercel.projects, all]) {
      const name = project === all ? gt`All projects` : project;
      catalog.set(`vercel:read:${project}`, gt`Read deployments and build logs` + " · " + name);
      catalog.set(`vercel:promote:${project}`, gt`Promote to production` + " · " + name);
      catalog.set(`vercel:rollback:${project}`, gt`Roll back production` + " · " + name);
    }
  }
  const domain = state.email.domain;
  if (state.email.status === "connected" && domain) {
    catalog.set(
      `email:read:${all}`,
      gt`Read email` + " · " + (agent.email?.address ?? agent.name) + "@" + domain,
    );
    for (const recipient of [...recipients, "*@" + domain, all]) {
      catalog.set(
        `email:send:${recipient}`,
        gt`Send email` + " · " + (recipient === all ? gt`Anyone` : recipient),
      );
    }
  }
  catalog.set(`feed:post:${all}`, gt`Post updates to the feed`);
  catalog.set(`feed:ask:${all}`, gt`Ask people for decisions in the feed`);
  return catalog;
}

function GrantEditor({
  agent,
  state,
  recipients,
  close,
}: {
  agent: AgentDefinition;
  state: IntegrationsState;
  recipients: Set<string>;
  close: () => void;
}) {
  const { environmentId } = useFactory();
  const canEdit = useAtomValue(integrationEnvironment.saveAgent.permissionAtom(environmentId));
  const save = useAtomCommand(integrationEnvironment.saveAgent, { reportFailure: false });
  const [draft, setDraft] = useState<{ before: AgentDefinition; after: AgentDefinition } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stale = !busy && draft !== null && !Equal.equals(agent, draft.before);
  const current = draft?.after ?? agent;
  const catalog = useGrantCatalog(state, current, recipients);
  const granted = new Set(grantsOf(current));
  // A disconnected account or a removed channel can still have grants to revoke.
  const ids = [...new Set([...grantsOf(agent), ...catalog.keys(), ...granted])];
  const submit = async () => {
    if (!canEdit || !draft || busy || stale) return;
    setBusy(true);
    setError(null);
    const result = await save({ environmentId, input: draft.after });
    setBusy(false);
    if (result._tag === "Success") {
      close();
    } else {
      const cause = squashAtomCommandFailure(result);
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  return (
    <div className="px-4 pb-4">
      {!canEdit && (
        <p className="text-muted">
          <T>Read-only</T>
        </p>
      )}
      {!ids.length && (
        <p className="text-muted">
          <T>Connect a service to grant access.</T>
        </p>
      )}
      {([...serviceIds, "feed"] as const).map((service) => {
        const permissions = ids.filter((id) => id.startsWith(service + ":"));
        if (!permissions.length) return null;
        return (
          <fieldset key={service} className="mt-3 min-w-0">
            <legend className="flex items-center gap-2 font-semibold">
              <IntegrationIcon name={service === "feed" ? "Feed" : services[service]} />
              {service === "email" ? (
                <T>Email</T>
              ) : service === "feed" ? (
                <T>Feed</T>
              ) : (
                services[service]
              )}
            </legend>
            <div className="mt-2 max-h-52 overflow-y-auto">
              {permissions.map((id) => (
                <label
                  key={id}
                  className="flex items-center gap-2 rounded-md px-1 py-2 hover:bg-hover"
                >
                  <Checkbox
                    checked={granted.has(id)}
                    disabled={!canEdit || busy || stale || (!granted.has(id) && !catalog.has(id))}
                    onCheckedChange={(enable) => {
                      setDraft({ before: agent, after: applyGrant(current, id, enable) });
                      setError(null);
                    }}
                  />
                  <span className="min-w-0 break-words">
                    {catalog.get(id) ?? id}
                    {!catalog.has(id) && (
                      <span className="ml-2 text-warning">
                        <T>Unavailable</T>
                      </span>
                    )}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}
      {stale && (
        <p role="alert" className="text-warning">
          <T>Permissions changed on the server. Reopen this agent to edit.</T>
        </p>
      )}
      {error && (
        <p role="alert" className="text-deletion">
          {error}
        </p>
      )}
      {canEdit && draft && (
        <div className="mt-4 flex justify-end gap-2">
          <Button size="sm" variant="outline" disabled={busy} onClick={close}>
            <T>Cancel</T>
          </Button>
          <Button
            size="sm"
            disabled={busy || stale || Equal.equals(agent, current)}
            onClick={submit}
          >
            <T>Save</T>
          </Button>
        </div>
      )}
    </div>
  );
}

function AgentPermissions({
  agents,
  state,
}: {
  agents: readonly AgentDefinition[];
  state: IntegrationsState | null;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const recipients = new Set(agents.flatMap((agent) => agent.email?.recipients ?? []));
  if (!agents.length) {
    return (
      <p className="rounded-xl border border-line bg-panel p-5 text-muted">
        <T>No agents defined on this server.</T>
      </p>
    );
  }
  return (
    <ul className="space-y-2">
      {agents.map((agent) => {
        const grants = grantsOf(agent);
        const open = agent.name === selected;
        const Chevron = open ? ChevronDown : ChevronRight;
        return (
          <li key={agent.name} className="rounded-xl border border-line bg-panel">
            <Button
              variant="ghost"
              className="h-auto w-full gap-3 p-4 text-left text-[13px] whitespace-normal hover:bg-hover"
              aria-expanded={open}
              disabled={!state}
              onClick={() => setSelected(open ? null : agent.name)}
            >
              <span className="min-w-0 flex-1 break-words">
                <span className="font-semibold">{agent.name}</span>
                {agent.description && (
                  <span className="block text-xs text-muted">{agent.description}</span>
                )}
                <span className="block text-xs text-muted">
                  <T>Tasks</T> · {agent.tasks.length}
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-1.5">
                {serviceIds.map((service) =>
                  grants.some((id) => id.startsWith(service + ":")) ? (
                    <IntegrationIcon key={service} name={services[service]} size={16} />
                  ) : null,
                )}
              </span>
              <Chevron size={16} className="shrink-0 text-muted" />
            </Button>
            {open && state && (
              <GrantEditor
                agent={agent}
                state={state}
                recipients={recipients}
                close={() => setSelected((name) => (name === agent.name ? null : name))}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function QueryStatus({ error, refresh }: { error: string | null; refresh: () => void }) {
  return error ? (
    <div className="space-y-2" role="alert">
      <p className="text-deletion">{error}</p>
      <Button variant="outline" size="sm" onClick={refresh}>
        <T>Retry</T>
      </Button>
    </div>
  ) : (
    <p role="status" className="text-muted">
      <T>Loading…</T>
    </p>
  );
}

export function Integrations() {
  const { environmentId, members } = useFactory();
  const state = useEnvironmentQuery(integrationEnvironment.state({ environmentId, input: {} }));
  const agents = useEnvironmentQuery(integrationEnvironment.agents({ environmentId, input: {} }));
  return (
    <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto grid max-w-6xl gap-6 p-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:p-8">
        <section className="min-w-0">
          <h2 className="mb-3 text-base font-semibold">
            {members?.organization?.name ?? <T>Organization</T>}
          </h2>
          {state.data ? <Organization state={state.data} /> : <QueryStatus {...state} />}
        </section>
        <section className="min-w-0">
          <h2 className="mb-3 text-base font-semibold">
            <T>Agent permissions</T>
          </h2>
          {agents.data ? (
            <AgentPermissions agents={agents.data.agents} state={state.data} />
          ) : (
            <QueryStatus {...agents} />
          )}
        </section>
      </div>
    </div>
  );
}
