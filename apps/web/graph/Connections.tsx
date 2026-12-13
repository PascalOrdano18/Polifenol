import { useEffect, useState } from "react";
import { T, useGT } from "gt-react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  GripVertical,
  Network,
  Pencil,
  Plus,
  Search,
  Users,
  X,
} from "lucide-react";
import { Button } from "../src/components/ui/button";
import { useFactory } from "./context";
import { type Agent, agentNode, groupOf, personName, withTools } from "./factory";
import type { FormTarget } from "./Form";
import { Identity, IntegrationIcon } from "./Identity";
import { Integrations } from "./Integrations";

const dragType = "application/x-polifenol-permission";
const matches = (text: string, query: string) =>
  text.toLowerCase().includes(query.toLowerCase().trim());

type Props = {
  back: () => void;
  inspect: (agent: Agent) => void;
  highlight: (service: string) => void;
  openForm: (form: FormTarget) => void;
  initialService: string;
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

function ServiceList({ service, choose }: { service: string; choose: (service: string) => void }) {
  const { graph } = useFactory();
  const [query, setQuery] = useState("");
  const counts = new Map<string, number>();
  for (const agent of graph.agents.values()) {
    const reached = new Set(agent.allowed.map((id) => graph.permissions.get(id)!.service));
    for (const id of reached) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const results = graph.services.filter((item) =>
    matches([item.name, item.category, item.account].join(" "), query),
  );
  return (
    <div className="hidden w-[230px] shrink-0 flex-col border-r border-line bg-panel lg:flex xl:w-[260px]">
      <div className="px-4 pt-5">
        <SearchBox label="Find a service" value={query} change={setQuery} />
      </div>
      <div className="min-h-0 overflow-y-auto px-3 pb-5">
        {[...new Set(results.map((item) => item.category))].map((category) => (
          <section key={category}>
            <h3 className="mx-2.5 mt-5">{category}</h3>
            {results
              .filter((item) => item.category === category)
              .map(({ id, name }) => (
                <button
                  key={id}
                  className="row gap-2.5 px-2.5 py-2.5 font-medium aria-pressed:bg-accent/10 aria-pressed:text-accent"
                  aria-pressed={id === service}
                  onClick={() => choose(id)}
                >
                  <IntegrationIcon name={name} size={17} />
                  {name}
                  <span className="ml-auto text-xs tabular-nums text-muted">
                    {counts.get(id) ?? 0}
                  </span>
                </button>
              ))}
          </section>
        ))}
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
  ids: string[];
  selected: string;
  dragging: string | null;
  inspect: Props["inspect"];
  change: (agent: Agent, id: string, enable: boolean) => void;
}) {
  const { graph, canEdit } = useFactory();
  const { permissions } = graph;
  const [over, setOver] = useState(false);
  const group = groupOf(graph, agent);
  const { required } = agent;
  const active = dragging ?? selected;
  const hasAccess = ids.includes(active);
  const needs = required.includes(active);
  const title = permissions.get(active)!.action;
  const action = needs ? "Restore" : "Grant";
  return (
    <li
      data-agent={agent.id}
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
          onClick={() => inspect(agent)}
        >
          <Identity node={agentNode(agent)} size={34} />
          <span className="min-w-0">
            <span className="flex items-center gap-1 font-semibold group-hover:text-accent">
              {agent.name}
              <ArrowUpRight size={13} className="shrink-0 text-muted" />
            </span>
            <span className="text-xs text-muted">
              {group.kind === "team" && group.name + " · "}
              {personName(graph, agent.owner)}
            </span>
          </span>
        </button>
        {hasAccess ? (
          <span className="flex items-center gap-1 text-xs font-medium text-accent">
            <Check size={14} />
            Granted
          </span>
        ) : !canEdit ? null : (
          <button
            className="chip px-2.5 py-2 text-xs text-accent"
            aria-label={
              action + " " + title + " to " + agent.name + " · " + permissions.get(active)!.resource
            }
            onClick={() => change(agent, active, true)}
          >
            <Plus size={14} />
            {dragging && over ? "Drop here" : action}
          </button>
        )}
      </div>
      {ids.map((id) => {
        const { action, resource } = permissions.get(id)!;
        const tasks = agent.tasks.filter((item) => item.needs.includes(id));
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
                <p className="leading-4 text-muted">{tasks.map((item) => item.name).join(" · ")}</p>
              ) : (
                <p className="font-medium text-warning">Extra access · No assigned task</p>
              )}
            </div>
            <button
              className="tool shrink-0 text-muted hover:text-deletion disabled:invisible"
              disabled={!canEdit}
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

export function Connections({ back, ...props }: Props) {
  const gt = useGT();
  const [showServices, setShowServices] = useState(props.initialService !== "");
  return (
    <section
      aria-label="Company connections"
      className="absolute inset-0 z-10 flex flex-col bg-canvas"
    >
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-panel px-3 sm:gap-4 sm:px-5">
        <Button variant="ghost" size="icon-sm" aria-label={gt`Back`} onClick={back}>
          <ArrowLeft />
        </Button>
        <h1 className="text-base font-semibold tracking-tight max-sm:sr-only">Connections</h1>
        <Button
          variant="ghost"
          size="sm"
          className="text-muted aria-pressed:bg-hover aria-pressed:text-ink"
          aria-pressed={!showServices}
          onClick={() => setShowServices(false)}
        >
          <T>Integrations</T>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="text-muted aria-pressed:bg-hover aria-pressed:text-ink"
          aria-pressed={showServices}
          onClick={() => setShowServices(true)}
        >
          <T>Graph services</T>
        </Button>
      </div>
      {showServices ? <GraphServices {...props} /> : <Integrations />}
    </section>
  );
}

function GraphServices({ inspect, highlight, openForm, initialService }: Omit<Props, "back">) {
  const { graph, canEdit, quickSave } = useFactory();
  const { permissions, services } = graph;
  const agents = [...graph.agents.values()];
  const [wanted, setService] = useState(initialService);
  // Somebody else can delete the one that is open.
  const current = services.find(({ id }) => id === wanted) ?? services[0];
  const service = current?.id ?? "";
  const ids = current?.permissions.map(({ id }) => id) ?? [];
  const [chosen, setSelected] = useState("");
  const selected = ids.includes(chosen) ? chosen : (ids[0] ?? "");
  const [dragging, setDragging] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"All" | "Assigned" | "Selected">("All");
  const [notice, setNotice] = useState<{ agent: string; id: string; enable: boolean } | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const rows = agents
    .map((agent) => ({
      agent,
      ids: agent.allowed.filter((id) => ids.includes(id)),
      expected: agent.required.some((id) => ids.includes(id)),
    }))
    .sort(
      (a, b) => Number(b.expected) - Number(a.expected) || a.agent.name.localeCompare(b.agent.name),
    );
  const using = rows.filter((row) => row.ids.length > 0);
  const subsets = {
    All: rows,
    Assigned: using,
    Selected: using.filter((row) => row.ids.includes(selected)),
  };
  const results = subsets[filter].filter(({ agent }) =>
    matches(
      [agent.name, personName(graph, agent.owner), groupOf(graph, agent).name].join(" "),
      query,
    ),
  );
  const actions = ids.filter((id) =>
    matches(permissions.get(id)!.action + " " + permissions.get(id)!.resource, search),
  );
  const shown = permissions.get(dragging ?? selected);
  const told = notice && graph.agents.get(notice.agent);
  function choose(id: string) {
    setService(id);
    setSelected("");
    setQuery("");
    setSearch("");
    setFilter("All");
  }
  function change(agent: Agent, id: string, enable: boolean) {
    const { allowed } = agent;
    if (!canEdit || allowed.includes(id) === enable) return;
    if (dragging) setSelected(id);
    quickSave(
      [withTools(agent, enable ? [...allowed, id] : allowed.filter((item) => item !== id))],
      `${enable ? "Give" : "Take from"} ${agent.name}: ${permissions.get(id)!.action}`,
    );
    setNotice({ agent: agent.id, id, enable });
  }
  return (
    <div className="connections-page relative flex min-h-0 flex-1 flex-col">
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-panel px-3 sm:px-5">
        <span className="hidden text-xs text-muted lg:inline">
          {services.length} services · {agents.length} agents
        </span>
        {current && (
          <select
            className="ml-auto min-w-0 max-w-40 rounded-md border border-line bg-panel px-2 py-2 lg:hidden"
            aria-label="Service"
            value={service}
            onChange={(e) => choose(e.target.value)}
          >
            {[...new Set(services.map((item) => item.category))].map((category) => (
              <optgroup key={category} label={category}>
                {services
                  .filter((item) => item.category === category)
                  .map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        )}
        <span className="ml-auto text-xs text-muted">
          <T>Graph only</T>
        </span>
        {canEdit && (
          <button className="chip text-xs" onClick={() => openForm({ kind: "services", id: null })}>
            <Plus size={14} /> <span className="hidden sm:inline">Add service</span>
          </button>
        )}
      </div>
      {!current ? (
        <p className="m-auto max-w-xs p-6 text-center leading-6 text-muted">
          No services yet. Add the ones your agents use, with what they may do in each.
        </p>
      ) : (
        <div className="flex min-h-0 flex-1">
          <ServiceList {...{ service, choose }} />
          <div className="mx-auto flex min-w-0 max-w-[1440px] flex-1 flex-col">
            <div className="flex items-center gap-3 border-b border-line bg-panel px-4 py-3 md:px-6 md:py-5">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-canvas">
                <IntegrationIcon name={current.name} size={25} />
              </span>
              <div className="min-w-0">
                <h2 className="text-lg font-semibold tracking-tight">{current.name}</h2>
                <p className="text-xs text-muted">
                  {current.account && current.account + " · "}
                  {using.length} {using.length === 1 ? "agent" : "agents"}
                </p>
              </div>
              {canEdit && (
                <button
                  className="chip ml-auto text-xs"
                  aria-label={"Edit " + current.name}
                  onClick={() => openForm({ kind: "services", id: service })}
                >
                  <Pencil size={14} />
                  <span className="hidden sm:inline">Edit</span>
                </button>
              )}
              <button
                className={"chip text-xs" + (canEdit ? "" : " ml-auto")}
                aria-label="Show on graph"
                onClick={() => highlight(service)}
              >
                <Network size={15} />
                <span className="hidden sm:inline">Show on graph</span>
              </button>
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
                    setSelected(e.target.value);
                  }}
                >
                  {ids.map((id) => (
                    <option key={id} value={id}>
                      {permissions.get(id)!.action} · {permissions.get(id)!.resource}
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
                          matches(
                            permissions.get(id)!.action + " " + permissions.get(id)!.resource,
                            value,
                          ),
                        );
                        if (first) setSelected(first);
                      }}
                    />
                  </div>
                )}
                <div className="hidden min-h-0 space-y-2 overflow-y-auto p-0.5 md:block">
                  {actions.map((id) => {
                    const { action, resource, purpose } = permissions.get(id)!;
                    const count = using.filter((row) => row.ids.includes(id)).length;
                    return (
                      <button
                        key={id}
                        draggable={canEdit}
                        aria-pressed={id === selected}
                        data-permission={id}
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = "copy";
                          e.dataTransfer.setData(dragType, id);
                          setDragging(id);
                        }}
                        onDragEnd={() => setDragging(null)}
                        onClick={() => setSelected(id)}
                        className="flex w-full cursor-grab items-center gap-2 rounded-xl border border-line px-2 py-3 text-left hover:bg-hover active:cursor-grabbing aria-pressed:border-accent aria-pressed:bg-accent/5"
                      >
                        <GripVertical className="shrink-0 text-muted" size={16} />
                        <span className="grid min-w-0 flex-1 gap-1">
                          <span className="font-semibold">{action}</span>
                          <span className="text-xs break-words text-muted">{resource}</span>
                          {id === selected && purpose && (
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
                  {!actions.length && (
                    <p className="leading-5 text-muted">
                      {ids.length
                        ? "No matching permissions"
                        : "Nothing listed yet. Edit the service to say what agents may do in it."}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex min-h-0 flex-col gap-3 p-4 md:p-6">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <h2 className="text-sm font-semibold">Agent access</h2>
                  <div className="flex gap-1 text-xs font-medium">
                    {(["All", "Assigned", "Selected"] as const).map((name) => (
                      <button
                        key={name}
                        className="segment px-2"
                        aria-pressed={filter === name}
                        onClick={() => setFilter(name)}
                      >
                        {name === "Assigned" ? <T>Assigned</T> : name} {subsets[name].length}
                      </button>
                    ))}
                  </div>
                </div>
                <SearchBox label="Find an agent, team or owner" value={query} change={setQuery} />
                {!shown ? null : !actions.length ? (
                  <button className="chip text-xs" onClick={() => setSearch("")}>
                    Clear permission search
                  </button>
                ) : (
                  <>
                    <p className="text-xs leading-4 text-muted">
                      {filter === "Selected" && !dragging ? "Agents with " : "Grant "}
                      <span className="font-semibold text-ink">{shown.action}</span> ·{" "}
                      {shown.resource}
                    </p>
                    <ul
                      className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1"
                      key={query + filter}
                    >
                      {results.map(({ agent, ids }) => (
                        <AgentAccess
                          key={agent.id}
                          {...{ agent, ids, selected, dragging, inspect, change }}
                        />
                      ))}
                      {!results.length && <li className="p-3 text-muted">No matching agents</li>}
                    </ul>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      {notice && told && permissions.has(notice.id) && (
        <div
          role="status"
          className="absolute bottom-4 left-1/2 flex w-max max-w-[95%] -translate-x-1/2 items-center gap-4 rounded-xl border border-line bg-ink px-4 py-3 text-xs text-panel shadow-lg"
        >
          <span>
            {told.name} · {permissions.get(notice.id)!.action}{" "}
            {notice.enable ? "granted" : "removed"}
            {notice.enable && !told.required.includes(notice.id) && " · Extra access"}
            {!notice.enable && told.required.includes(notice.id) && " · Required by a task"}
          </span>
          <button
            className="font-semibold underline underline-offset-2"
            onClick={() => {
              change(told, notice.id, !notice.enable);
              setNotice(null);
            }}
          >
            Undo
          </button>
        </div>
      )}
    </div>
  );
}
