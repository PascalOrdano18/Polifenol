import { createContext, useContext, useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  GripVertical,
  Network,
  Plus,
  Search,
  Users,
  X,
} from "lucide-react";
import type { Agent } from "./factory";
import { Identity, IntegrationIcon } from "./Identity";
import type { Source } from "./live";

type Provider = string;
type PermissionId = string;

// Set by Connections, so its rows read the same demo or live data without threading it through.
const SourceContext = createContext<Source | null>(null);
const useSource = () => useContext(SourceContext)!;
const byService = (source: Source, name: Provider) =>
  Object.keys(source.permissions).filter((id) => source.permissions[id]!.tool === name);
const dragType = "application/x-polifenol-permission";
const matches = (text: string, query: string) =>
  text.toLowerCase().includes(query.toLowerCase().trim());

type Props = {
  source: Source;
  /** Where services and agents are set up, shown while the data is live. */
  settingsUrl: string;
  back: () => void;
  inspect: (agent: Agent) => void;
  highlight: (service: Provider) => void;
  initialService: Provider;
};
function SearchBox({
  label,
  value,
  change,
}: {
  label: string;
  value: string;
  change: (value: string) => void;
}) {
  return (
    <label className="flex items-center gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-muted focus-within:border-accent">
      <Search size={15} className="shrink-0" />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => change(e.target.value)}
        className="w-full min-w-0 text-[13px] text-ink outline-none placeholder:text-muted"
      />
    </label>
  );
}

function ServiceList({
  service,
  choose,
}: {
  service: Provider;
  choose: (service: Provider) => void;
}) {
  const { providers, permissions, agents, granted } = useSource();
  const providerNames = Object.keys(providers);
  const categories = [...new Set(providerNames.map((name) => providers[name]!.category))];
  const [query, setQuery] = useState("");
  const counts = new Map(providerNames.map((name) => [name, 0]));
  for (const agent of agents) {
    const services = new Set(granted(agent).map((id) => permissions[id]!.tool));
    for (const name of services)
      if (name !== "Agents") counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const results = providerNames.filter((name) =>
    matches([name, providers[name]!.category, providers[name]!.account].join(" "), query),
  );
  return (
    <div className="hidden w-[230px] shrink-0 flex-col border-r border-line bg-panel lg:flex xl:w-[260px]">
      <div className="px-4 pt-5">
        <SearchBox label="Find a service" value={query} change={setQuery} />
      </div>
      <div className="min-h-0 overflow-y-auto px-3 pb-5">
        {categories.map((category) => {
          const names = results.filter((name) => providers[name]!.category === category);
          if (!names.length) return null;
          return (
            <section key={category}>
              <h3 className="mx-2.5 mt-5">{category}</h3>
              {names.map((name) => (
                <button
                  key={name}
                  className="row gap-2.5 px-2.5 py-2.5 font-medium aria-pressed:bg-accent/10 aria-pressed:text-accent"
                  aria-pressed={name === service}
                  onClick={() => choose(name)}
                >
                  <IntegrationIcon name={name} size={17} />
                  {name}
                  <span className="ml-auto text-xs tabular-nums text-muted">
                    {counts.get(name)}
                  </span>
                </button>
              ))}
            </section>
          );
        })}
        {!results.length && <p className="p-3 text-muted">No matching services</p>}
      </div>
    </div>
  );
}

function AgentAccess({
  agent,
  ids,
  selected,
  dragging,
  inspect,
  change,
}: {
  agent: Agent;
  ids: PermissionId[];
  selected: PermissionId;
  dragging: PermissionId | null;
  inspect: Props["inspect"];
  change: (agent: Agent, id: PermissionId, enable: boolean) => void;
}) {
  const { live, permissions, minimum, groupOf, nodeFor } = useSource();
  const [over, setOver] = useState(false);
  const group = groupOf(agent.name);
  const required = minimum(agent);
  const active = dragging ?? selected;
  const hasAccess = ids.includes(active);
  const needs = required.includes(active);
  const title = permissions[active]!.action;
  const action = needs ? "Restore" : "Grant";
  return (
    <li
      data-agent={agent.name}
      className="rounded-xl border border-line bg-panel p-3 transition-colors data-[over=true]:border-accent data-[over=true]:bg-accent/10"
      data-over={!!dragging && over}
      onDragOver={(e) => {
        if (!dragging) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = hasAccess ? "none" : "copy";
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (dragging && e.dataTransfer.getData(dragType) === dragging)
          change(agent, dragging, true);
      }}
    >
      <div className="flex items-center gap-2">
        <button
          className="group flex min-w-0 flex-1 items-center gap-2.5 text-left"
          aria-label={"Inspect " + agent.name}
          // A live agent has no place on the demo graph to open.
          disabled={live}
          onClick={() => inspect(agent)}
        >
          <Identity node={nodeFor(agent.name)} size={34} />
          <span className="min-w-0">
            <span className="flex items-center gap-1 font-semibold group-hover:text-accent">
              {agent.name}
              <ArrowUpRight size={13} className="shrink-0 text-muted" />
            </span>
            <span className="text-xs text-muted">
              {group.name !== agent.name && group.name + " · "}
              {agent.owner}
            </span>
          </span>
        </button>
        {hasAccess ? (
          <span className="flex items-center gap-1 text-xs font-medium text-accent">
            <Check size={14} />
            Granted
          </span>
        ) : (
          <button
            className="chip px-2.5 py-2 text-xs text-accent"
            aria-label={
              action + " " + title + " to " + agent.name + " · " + permissions[active]!.resource
            }
            onClick={() => change(agent, active, true)}
          >
            <Plus size={14} />
            {dragging && over ? "Drop here" : action}
          </button>
        )}
      </div>
      {ids.map((id) => {
        const { action, resource } = permissions[id]!;
        const tasks = agent.assignments.filter((item) => (item.needs as string[]).includes(id));
        return (
          <div
            key={id}
            className="mt-2.5 flex items-center gap-1.5 border-t border-line pt-2.5 text-xs"
          >
            <div className="min-w-0 flex-1 space-y-1">
              <p className={active === id ? "font-semibold text-accent" : "font-medium"}>
                {action}
              </p>
              <p className="break-words text-muted">{resource}</p>
              {tasks.length ? (
                <p className="leading-4 text-muted">{tasks.map((item) => item.task).join(" · ")}</p>
              ) : (
                <p className="font-medium text-warning">Extra access · No assigned task</p>
              )}
            </div>
            <button
              className="tool shrink-0 text-muted hover:text-deletion"

              aria-label={"Remove " + action + " · " + resource + " from " + agent.name}
              onClick={() => change(agent, id, false)}
            >
              <X />
            </button>
          </div>
        );
      })}
      {!hasAccess && needs && <p className="mt-2 text-xs text-warning">Missing · {title}</p>}
      {dragging && over && !needs && !hasAccess && (
        <p className="mt-2 text-xs text-warning">Extra access · No assigned task</p>
      )}
    </li>
  );
}

export function Connections({
  source,
  settingsUrl,
  back,
  inspect,
  highlight,
  initialService,
}: Props) {
  const { live, providers, permissions, agents, granted, minimum } = source;
  const providerNames = Object.keys(providers);
  const categories = [...new Set(providerNames.map((name) => providers[name]!.category))];
  // The demo opens on any of its services; live data has only the connected ones.
  const first = providers[initialService] ? initialService : providerNames[0]!;
  const [service, setService] = useState(first);
  const [picked, setSelected] = useState<PermissionId>(() => byService(source, first)[0]!);
  const [dragging, setDragging] = useState<PermissionId | null>(null);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"All" | "Connected" | "Selected">("All");
  const [notice, setNotice] = useState<{ agent: Agent; id: PermissionId; enable: boolean } | null>(
    null,
  );
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const ids = byService(source, service);
  // A permission can go away while the page is open, such as a Slack channel no longer allowed.
  const selected = permissions[picked]?.tool === service ? picked : ids[0]!;
  const rows = agents
    .map((agent) => ({
      agent,
      ids: granted(agent).filter((id) => permissions[id]?.tool === service),
      expected: minimum(agent).some((id) => permissions[id]?.tool === service),
    }))
    .sort(
      (a, b) => Number(b.expected) - Number(a.expected) || a.agent.name.localeCompare(b.agent.name),
    );
  const using = rows.filter((row) => row.ids.length > 0);
  const subsets = {
    All: rows,
    Connected: using,
    Selected: using.filter((row) => row.ids.includes(selected)),
  };
  const results = subsets[filter].filter(({ agent }) =>
    matches([agent.name, agent.owner, source.groupOf(agent.name).name].join(" "), query),
  );
  const actions = ids.filter((id) =>
    matches(permissions[id]!.action + " " + permissions[id]!.resource, search),
  );
  const current = permissions[dragging ?? selected]!;
  function choose(name: Provider) {
    setService(name);
    setSelected(byService(source, name)[0]!);
    setQuery("");
    setSearch("");
    setFilter("All");
  }
  function change(agent: Agent, id: PermissionId, enable: boolean) {
    const allowed = granted(agent);
    if (allowed.includes(id) === enable) return;
    if (dragging) setSelected(id);
    source.change(agent, enable ? [...allowed, id] : allowed.filter((item) => item !== id));
    setNotice({ agent, id, enable });
  }
  return (
    <SourceContext value={source}>
      <section
        aria-label="Company connections"
        className="connections-page absolute inset-0 z-10 flex flex-col bg-canvas"
      >
        <div className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-panel px-3 sm:px-5">
          <button className="tool" aria-label="Back from connections" onClick={back}>
            <ArrowLeft />
          </button>
          <h1 className="text-base font-semibold tracking-tight">Connections</h1>
          <span className="hidden text-xs text-muted lg:inline">
            {providerNames.length} services · {agents.length} agents
          </span>
          <select
            className="ml-auto min-w-0 max-w-40 rounded-md border border-line bg-panel px-2 py-2 lg:hidden"
            aria-label="Service"
            value={service}
            onChange={(e) => choose(e.target.value as Provider)}
          >
            {categories.map((category) => (
              <optgroup key={category} label={category}>
                {providerNames
                  .filter((name) => providers[name]!.category === category)
                  .map((name) => (
                    <option key={name}>{name}</option>
                  ))}
              </optgroup>
            ))}
          </select>
          {live ? (
            <a className="chip ml-auto hidden text-xs lg:flex" href={settingsUrl}>
              Live · Set up services and agents
            </a>
          ) : (
            <span className="ml-auto hidden text-xs text-muted lg:block">
              Demo · Resets on reload
            </span>
          )}
        </div>
        <div className="flex min-h-0 flex-1">
          <ServiceList {...{ service, choose }} />
          <div className="mx-auto flex min-w-0 max-w-[1440px] flex-1 flex-col">
            <div className="flex items-center gap-3 border-b border-line bg-panel px-4 py-3 md:px-6 md:py-5">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-canvas">
                <IntegrationIcon name={service} size={25} />
              </span>
              <div className="min-w-0">
                <h2 className="text-lg font-semibold tracking-tight">{service}</h2>
                <p className="text-xs text-muted">
                  {providers[service]!.account} · {using.length}{" "}
                  {using.length === 1 ? "agent" : "agents"}
                </p>
              </div>
              {!live && (
                <button
                  className="chip ml-auto text-xs"
                  aria-label="Show on graph"
                  onClick={() => highlight(service)}
                >
                  <Network size={15} />
                  <span className="hidden sm:inline">Show on graph</span>
                </button>
              )}
            </div>
            <div
              key={service}
              className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] md:grid-cols-[minmax(0,1fr)_minmax(340px,1.1fr)] md:grid-rows-1"
            >
              <div className="flex min-h-0 flex-col gap-3 border-b border-line bg-panel p-4 md:border-r md:border-b-0 md:p-6">
                <h2 className="hidden text-sm font-semibold md:block">
                  Permissions <span className="text-muted">{ids.length}</span>
                </h2>
                <p className="hidden text-xs leading-5 text-muted md:block">
                  Drag a permission onto an agent or select it and click Grant.
                </p>
                <select
                  className="w-full rounded-lg border border-line bg-canvas px-2 py-2 md:hidden"
                  aria-label="Permission to grant"
                  value={selected}
                  onChange={(e) => {
                    setSearch("");
                    setSelected(e.target.value as PermissionId);
                  }}
                >
                  {ids.map((id) => (
                    <option key={id} value={id}>
                      {permissions[id]!.action} · {permissions[id]!.resource}
                    </option>
                  ))}
                </select>
                {ids.length > 5 && (
                  <div className="hidden md:block">
                    <SearchBox
                      label="Search actions or resources"
                      value={search}
                      change={(value) => {
                        setSearch(value);
                        const first = ids.find((id) =>
                          matches(permissions[id]!.action + " " + permissions[id]!.resource, value),
                        );
                        if (first) setSelected(first);
                      }}
                    />
                  </div>
                )}
                <div className="hidden min-h-0 space-y-2 overflow-y-auto p-0.5 md:block">
                  {actions.map((id) => {
                    const { action, resource, purpose } = permissions[id]!;
                    const count = using.filter((row) => row.ids.includes(id)).length;
                    return (
                      <button
                        key={id}
                        draggable
                        aria-pressed={id === selected}
                        data-permission={id}
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = "copy";
                          e.dataTransfer.setData(dragType, id);
                          setDragging(id);
                        }}
                        onDragEnd={() => setDragging(null)}
                        onClick={() => setSelected(id)}
                        className="flex w-full cursor-grab items-center gap-2 rounded-xl border border-line px-2 py-3 text-left transition-colors hover:bg-hover/55 active:cursor-grabbing aria-pressed:border-accent aria-pressed:bg-accent/5"
                      >
                        <GripVertical className="shrink-0 text-muted" size={16} />
                        <span className="grid min-w-0 flex-1 gap-1">
                          <span className="font-semibold">{action}</span>
                          <span className="text-xs break-words text-muted">{resource}</span>
                          {id === selected && (
                            <span className="mt-1 text-xs leading-5">{purpose}</span>
                          )}
                        </span>
                        <span className="flex items-center gap-1 text-xs text-muted">
                          <Users size={13} />
                          {count}
                        </span>
                        <ChevronRight
                          size={15}
                          className={id === selected ? "text-accent" : "text-muted"}
                        />
                      </button>
                    );
                  })}
                  {!actions.length && <p className="text-muted">No matching permissions</p>}
                </div>
              </div>
              <div className="flex min-h-0 flex-col gap-3 p-4 md:p-6">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <h2 className="text-sm font-semibold">Agent access</h2>
                  <div className="flex gap-1 text-xs font-medium">
                    {(["All", "Connected", "Selected"] as const).map((name) => (
                      <button
                        key={name}
                        className="segment px-2"
                        aria-pressed={filter === name}
                        onClick={() => setFilter(name)}
                      >
                        {name} {subsets[name].length}
                      </button>
                    ))}
                  </div>
                </div>
                <SearchBox label="Find an agent, team or owner" value={query} change={setQuery} />
                {!actions.length ? (
                  <button className="chip text-xs" onClick={() => setSearch("")}>
                    Clear permission search
                  </button>
                ) : (
                  <>
                    <p className="text-xs leading-4 text-muted">
                      {filter === "Selected" && !dragging ? "Agents with " : "Grant "}
                      <span className="font-semibold text-ink">{current.action}</span> ·{" "}
                      {current.resource}
                    </p>
                    <ul
                      className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1"
                      key={query + filter}
                    >
                      {results.map(({ agent, ids }) => (
                        <AgentAccess
                          key={agent.name}
                          {...{ agent, ids, selected, dragging, inspect, change }}
                        />
                      ))}
                      {!results.length && (
                        <li className="p-3 text-muted">
                          {live && !agents.length ? (
                            <a className="underline underline-offset-2" href={settingsUrl}>
                              No agents yet. Add one in Settings.
                            </a>
                          ) : (
                            "No matching agents"
                          )}
                        </li>
                      )}
                    </ul>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
        {notice && (
          <div
            role="status"
            className="absolute bottom-4 left-1/2 flex w-max max-w-[95%] -translate-x-1/2 items-center gap-4 rounded-xl border border-line bg-ink px-4 py-3 text-xs text-panel shadow-lg"
          >
            <span>
              {notice.agent.name} · {permissions[notice.id]?.action}{" "}
              {notice.enable ? "granted" : "removed"}
              {notice.enable && !minimum(notice.agent).includes(notice.id) && " · Extra access"}
              {!notice.enable &&
                minimum(notice.agent).includes(notice.id) &&
                " · Required by a task"}
            </span>
            <button
              className="font-semibold underline underline-offset-2"
              onClick={() => {
                change(notice.agent, notice.id, !notice.enable);
                setNotice(null);
              }}
            >
              Undo
            </button>
          </div>
        )}
      </section>
    </SourceContext>
  );
}
