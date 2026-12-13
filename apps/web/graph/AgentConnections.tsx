import { useState } from "react";
import { Num, part, plural, T, useGT, useLocale, Var } from "gt-react";
import { Network, Plus, X } from "lucide-react";
import { Switch } from "../src/components/ui/switch";
import { useFactory } from "./context";
import {
  type Agent,
  agentNode,
  type Graph,
  groupOf,
  type Permission,
  personName,
  type Service,
} from "./factory";
import { GrantNotice, matches, SearchBox, useGrants } from "./grants";
import { Identity, IntegrationIcon } from "./Identity";

type Change = (agent: Agent, id: string, enable: boolean) => boolean;

const missingOf = (agent: Agent) => agent.required.filter((id) => !agent.allowed.includes(id));
const extraOf = (agent: Agent) => agent.allowed.filter((id) => !agent.required.includes(id));
const needsReview = (agent: Agent) => missingOf(agent).length > 0 || extraOf(agent).length > 0;

/** The services the permissions are in, in the order they are listed. */
function servicesIn(graph: Graph, ids: readonly string[]) {
  const used = new Set(ids.map((id) => graph.permissions.get(id)!.service));
  return graph.services.filter((service) => used.has(service.id));
}

/** The agents by team, in the order of the map, with the ones without a team last. */
function byTeam(graph: Graph, agents: Agent[]) {
  const teams = graph.nodes.filter((node) => node.kind === "team");
  return [
    ...teams.map((team) => ({
      id: team.id,
      name: team.name as string | null,
      agents: agents.filter((agent) => agent.entry.team === team.id),
    })),
    {
      id: "",
      name: null,
      agents: agents.filter((agent) => groupOf(graph, agent).kind !== "team"),
    },
  ].filter((section) => section.agents.length > 0);
}

/** A task or purpose written to stand alone, made to read inside a sentence. */
function inSentence(text: string) {
  const plain = text.trim().replace(/[.!]+$/, "");
  // Names and acronyms such as GitHub or QA stay as they are.
  return /^\p{Lu}\p{Ll}*(\s|$)/u.test(plain) ? plain[0]!.toLowerCase() + plain.slice(1) : plain;
}

/** Why the agent needs what it needs, from its tasks and the purposes of their permissions. */
function Reason({ agent }: { agent: Agent }) {
  const { graph } = useFactory();
  const gt = useGT();
  const list = new Intl.ListFormat(useLocale(), { type: "conjunction" });
  const { name, required } = agent;
  if (!agent.tasks.length)
    return agent.allowed.length
      ? gt`${{ name }} has no tasks yet, so none of its access is needed.`
      : gt`${{ name }} has no tasks yet, so it needs no access.`;
  if (!required.length) return gt`None of the tasks of ${{ name }} need a service.`;
  const named = agent.tasks
    .filter((task) => task.needs.length)
    .map((task) => inSentence(task.name));
  const count = named.length - 3;
  const tasks = list.format(
    count > 0
      ? [
          ...named.slice(0, 3),
          gt`${plural({ count }, { one: part`${{ count }} more task`, other: part`${{ count }} more tasks` })}`,
        ]
      : named,
  );
  const needed = servicesIn(graph, required);
  const services = list.format(needed.map((service) => service.name));
  // One purpose for each service, so the sentence covers what it reaches without repeating itself.
  const purposes = needed
    .flatMap(
      (service) =>
        service.permissions.find((item) => required.includes(item.id) && item.purpose)?.purpose ??
        [],
    )
    .slice(0, 3)
    .map(inSentence);
  const first = gt`${{ name }} needs ${{ services }} to ${{ tasks }}.`;
  if (!purposes.length) return first;
  return first + " " + gt`That access lets it ${{ purposes: list.format(purposes) }}.`;
}

function AgentList({
  sections,
  current,
  choose,
}: {
  sections: ReturnType<typeof byTeam>;
  current: string;
  choose: (id: string) => void;
}) {
  const { graph, viewer } = useFactory();
  const gt = useGT();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"All" | "Attention" | "Mine">("All");
  const agents = sections.flatMap((section) => section.agents);
  const subsets = {
    All: agents,
    Attention: agents.filter(needsReview),
    Mine: agents.filter((agent) => agent.owner === viewer),
  };
  const labels = { All: gt`All`, Attention: gt`Attention`, Mine: gt`Mine` };
  const shown = new Set(
    subsets[filter].filter((agent) =>
      matches(
        [agent.name, personName(graph, agent.owner), groupOf(graph, agent).name].join(" "),
        query,
      ),
    ),
  );
  const results = sections
    .map((section) => ({ ...section, agents: section.agents.filter((agent) => shown.has(agent)) }))
    .filter((section) => section.agents.length > 0);
  return (
    <div className="hidden w-[260px] shrink-0 flex-col border-r border-line bg-panel lg:flex xl:w-[290px]">
      <div className="px-4 pt-5">
        <SearchBox label={gt`Find an agent, team or owner`} value={query} change={setQuery} />
        <div className="mt-2.5 flex gap-0.5 text-xs font-medium">
          {(["All", "Attention", "Mine"] as const).map((name) => (
            <button
              key={name}
              className="segment px-2"
              aria-pressed={filter === name}
              onClick={() => setFilter(name)}
            >
              {labels[name]} {subsets[name].length}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 overflow-y-auto px-3 pb-5">
        {results.map((section) => (
          <section key={section.id}>
            <h3 className="mx-2.5 mt-5">{section.name ?? gt`No team`}</h3>
            {section.agents.map((agent) => {
              const logos = servicesIn(graph, [...agent.allowed, ...agent.required]);
              return (
                <button
                  key={agent.id}
                  className="row gap-2.5 px-2.5 py-2 aria-pressed:bg-accent/10 aria-pressed:text-accent"
                  aria-pressed={agent.id === current}
                  onClick={() => choose(agent.id)}
                >
                  <Identity node={agentNode(agent)} size={28} />
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate font-medium">{agent.name}</span>
                    <span className="truncate text-xs text-muted">
                      {personName(graph, agent.owner)}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {logos.slice(0, 3).map((service) => (
                      <IntegrationIcon key={service.id} name={service.name} size={14} />
                    ))}
                    {logos.length > 3 && (
                      <span className="text-[11px] text-muted">+{logos.length - 3}</span>
                    )}
                  </span>
                  {needsReview(agent) && (
                    <span
                      role="img"
                      aria-label={gt`Needs review`}
                      className="size-1.5 shrink-0 rounded-full bg-amber-500"
                    />
                  )}
                </button>
              );
            })}
          </section>
        ))}
        {!results.length && (
          <p className="p-3 text-muted">
            <T>No matching agents</T>
          </p>
        )}
      </div>
    </div>
  );
}

function PermissionRow({
  agent,
  permission,
  change,
}: {
  agent: Agent;
  permission: Permission;
  change: Change;
}) {
  const { canEdit } = useFactory();
  const list = new Intl.ListFormat(useLocale(), { type: "conjunction" });
  const { id, action, resource, purpose } = permission;
  const has = agent.allowed.includes(id);
  const tasks = agent.tasks.filter((task) => task.needs.includes(id)).map((task) => task.name);
  const toggle = (
    <Switch
      size="sm"
      checked={has}
      disabled={!canEdit}
      aria-label={action + " · " + resource}
      onCheckedChange={(enable) => change(agent, id, enable)}
    />
  );
  return (
    <div className="mt-2.5 flex items-center gap-2 border-t border-line pt-2.5 text-xs">
      <div className="grid min-w-0 flex-1 gap-0.5">
        <p className="font-medium">{action}</p>
        <p className="break-words text-muted">{resource}</p>
        {!tasks.length ? (
          has ? (
            <p className="font-medium text-warning">
              <T>Extra access · No assigned task</T>
            </p>
          ) : (
            purpose && <p className="leading-4 text-muted">{purpose}</p>
          )
        ) : has ? (
          <p className="leading-4 text-muted">{tasks.join(" · ")}</p>
        ) : (
          <p className="font-medium text-warning">
            <T>
              Missing · needed by <Var>{list.format(tasks.map((task) => `"${task}"`))}</Var>
            </T>
          </p>
        )}
      </div>
      {tasks.length && !has ? (
        <span className="flex rounded-full ring-2 ring-amber-500/45">{toggle}</span>
      ) : (
        toggle
      )}
    </div>
  );
}

function ServiceCard({
  agent,
  service,
  open,
  toggle,
  change,
}: {
  agent: Agent;
  service: Service;
  open: boolean;
  toggle: () => void;
  change: Change;
}) {
  const gt = useGT();
  const listed = service.permissions.filter(
    ({ id }) => agent.allowed.includes(id) || agent.required.includes(id),
  );
  const available = service.permissions.filter((item) => !listed.includes(item));
  const count = available.length;
  const granted = listed.filter(({ id }) => agent.allowed.includes(id)).length;
  return (
    <li className="rounded-xl border border-line bg-panel p-3">
      <div className="flex items-center gap-2.5">
        <IntegrationIcon name={service.name} size={20} />
        <span className="grid min-w-0 flex-1">
          <span className="font-semibold">{service.name}</span>
          {service.account && (
            <span className="truncate text-xs text-muted">{service.account}</span>
          )}
        </span>
        <span className="text-xs whitespace-nowrap tabular-nums text-muted">
          <T>
            <Num>{granted}</Num> of <Num>{service.permissions.length}</Num>
          </T>
        </span>
      </div>
      {listed.map((permission) => (
        <PermissionRow key={permission.id} {...{ agent, permission, change }} />
      ))}
      {open &&
        available.map((permission) => (
          <PermissionRow key={permission.id} {...{ agent, permission, change }} />
        ))}
      {count > 0 && (
        <button
          className="mt-2.5 flex w-full items-center gap-1.5 border-t border-line pt-2.5 text-xs font-semibold text-accent"
          aria-expanded={open}
          onClick={toggle}
        >
          {open ? (
            <T>Hide available permissions</T>
          ) : (
            <>
              <Plus size={13} />
              {gt`${plural(
                { count },
                {
                  one: part`${{ count }} more permission available`,
                  other: part`${{ count }} more permissions available`,
                },
              )}`}
            </>
          )}
        </button>
      )}
    </li>
  );
}

function AgentDetail({
  agent,
  sections,
  choose,
  inspect,
  change,
}: {
  agent: Agent;
  sections: ReturnType<typeof byTeam>;
  choose: (id: string) => void;
  inspect: (agent: Agent) => void;
  change: Change;
}) {
  const { graph, canEdit } = useFactory();
  const gt = useGT();
  // Services whose other permissions are shown, and ones it was just connected to.
  const [open, setOpen] = useState<string[]>([]);
  const [added, setAdded] = useState<string[]>([]);
  const [connecting, setConnecting] = useState(false);
  const { required } = agent;
  const used = servicesIn(graph, [...agent.allowed, ...required]);
  const shown = graph.services.filter(
    (service) => used.includes(service) || added.includes(service.id),
  );
  const others = graph.services.filter(
    (service) => !shown.includes(service) && service.permissions.length > 0,
  );
  const granted = required.length - missingOf(agent).length;
  const missing = missingOf(agent).length;
  const extra = extraOf(agent).length;
  const group = groupOf(graph, agent);
  return (
    <div className="mx-auto flex min-w-0 max-w-[1440px] flex-1 flex-col">
      <div className="flex items-center gap-3 border-b border-line bg-panel px-4 py-3 md:px-6 md:py-5">
        <Identity node={agentNode(agent)} size={44} />
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-tight">{agent.name}</h2>
          <p className="text-xs text-muted">
            {group.kind === "team" && group.name + " · "}
            {personName(graph, agent.owner)} · {agent.entry.model}
          </p>
        </div>
        <select
          className="ml-auto min-w-0 max-w-40 rounded-md border border-line bg-panel px-2 py-2 lg:hidden"
          aria-label={gt`Agent`}
          value={agent.id}
          onChange={(e) => choose(e.target.value)}
        >
          {sections.map((section) => (
            <optgroup key={section.id} label={section.name ?? gt`No team`}>
              {section.agents.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <button
          className="chip text-xs lg:ml-auto"
          aria-label={gt`Open ${{ name: agent.name }} on graph`}
          onClick={() => inspect(agent)}
        >
          <Network size={15} />
          <span className="hidden sm:inline">
            <T>Open on graph</T>
          </span>
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-20 md:px-6 md:pt-5">
        <section className="mb-4 rounded-xl border border-line bg-panel px-4 py-3.5">
          <div className="flex flex-wrap items-center gap-x-4.5 gap-y-2 text-xs">
            <span>
              <span className="font-semibold">
                <T>Minimum access</T>
              </span>{" "}
              <span className="text-muted">
                · <T>what its tasks need</T>
              </span>
            </span>
            {required.length > 0 && (
              <span className="h-1.5 w-44 overflow-hidden rounded-full bg-hover">
                <span
                  className="block h-full bg-accent"
                  style={{ width: `${(granted / required.length) * 100}%` }}
                />
              </span>
            )}
            <span>
              <T>
                <span className="font-semibold">
                  <Num>{granted}</Num>
                </span>{" "}
                <span className="text-muted">
                  of <Num>{required.length}</Num> granted
                </span>
              </T>
            </span>
            {missing > 0 && (
              <span className="text-warning">
                <T>
                  <span className="font-semibold">
                    <Num>{missing}</Num>
                  </span>{" "}
                  missing
                </T>
              </span>
            )}
            {extra > 0 && (
              <span className="text-warning">
                <T>
                  <span className="font-semibold">
                    <Num>{extra}</Num>
                  </span>{" "}
                  extra
                </T>
              </span>
            )}
          </div>
          <p className="mt-2 max-w-[900px] text-[13px] leading-[1.55]">
            <Reason agent={agent} />
          </p>
        </section>
        <div className="mb-3 flex items-center gap-2.5">
          <h2 className="text-sm font-semibold">
            <T>Connectors</T>
          </h2>
          <span className="text-muted">{shown.length}</span>
        </div>
        <ul className="grid items-start gap-2.5 md:grid-cols-2">
          {shown.map((service) => (
            <ServiceCard
              key={service.id}
              {...{ agent, service, change }}
              open={open.includes(service.id)}
              toggle={() =>
                setOpen((ids) =>
                  ids.includes(service.id)
                    ? ids.filter((id) => id !== service.id)
                    : [...ids, service.id],
                )
              }
            />
          ))}
          {!shown.length && !connecting && (
            <li className="text-muted md:col-span-2">
              <T>It doesn't use any service yet.</T>
            </li>
          )}
          {canEdit && others.length > 0 && (
            <li className="rounded-xl border-[1.5px] border-dashed border-line p-3.5 text-muted md:col-span-2">
              {connecting ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mr-1 text-xs">
                    <T>
                      Connect <Var>{agent.name}</Var> to
                    </T>
                  </span>
                  {others.map((service) => (
                    <button
                      key={service.id}
                      className="chip text-xs text-ink"
                      onClick={() => {
                        setAdded((ids) => [...ids, service.id]);
                        setOpen((ids) => [...ids, service.id]);
                        setConnecting(false);
                      }}
                    >
                      <IntegrationIcon name={service.name} size={15} />
                      {service.name}
                    </button>
                  ))}
                  <button
                    className="tool ml-auto"
                    aria-label={gt`Cancel`}
                    onClick={() => setConnecting(false)}
                  >
                    <X />
                  </button>
                </div>
              ) : (
                <button
                  className="flex w-full items-center gap-2.5 text-left hover:text-ink"
                  onClick={() => setConnecting(true)}
                >
                  <Plus size={15} />
                  <T>
                    Connect <Var>{agent.name}</Var> to another service
                  </T>
                </button>
              )}
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}

export function AgentConnections({ inspect }: { inspect: (agent: Agent) => void }) {
  const { graph } = useFactory();
  const grants = useGrants();
  const sections = byTeam(graph, [...graph.agents.values()]);
  const [wanted, choose] = useState("");
  // Somebody else can delete the one that is open.
  const current = graph.agents.get(wanted) ?? sections[0]?.agents[0];
  return (
    <div className="relative flex min-h-0 flex-1">
      {!current ? (
        <p className="m-auto max-w-xs p-6 text-center leading-6 text-muted">
          <T>No agents yet. Add one on the graph to see what it can reach.</T>
        </p>
      ) : (
        <>
          <AgentList {...{ sections, choose }} current={current.id} />
          <AgentDetail
            key={current.id}
            agent={current}
            {...{ sections, choose, inspect }}
            change={grants.change}
          />
        </>
      )}
      <GrantNotice notice={grants.notice} change={grants.change} dismiss={grants.dismiss} />
    </div>
  );
}
