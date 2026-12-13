import type { FactoryFlowType, ProjectId } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Hand,
  Maximize2,
  Minimize2,
  Pencil,
  Play,
  Plus,
  Server as ServerIcon,
  TriangleAlert,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { useProjects } from "../src/state/entities";
import { formatRelativeTimeLabel } from "../src/timestampFormat";
import { agentWarning, useFactory } from "./context";
import {
  type Agent,
  agentName,
  agentNode,
  connections,
  type Flow,
  type Graph,
  groupOf,
  integrations,
  type Node,
  nodeAt,
  nodeStatus,
  pending,
  personName,
  type Run,
  type Selection,
  statusOfRun,
  withTools,
} from "./factory";
import { Failure, type FormTarget, Note } from "./Form";
import { Avatar, Identity, IntegrationIcon } from "./Identity";
import { flowKinds, statusColors } from "./Map";
import { ToolAccess } from "./ToolAccess";

const flowLabel = (graph: Graph, { from, to }: Flow) =>
  agentName(graph, from) + " → " + agentName(graph, to);

function FlowRow({ flow, open }: { flow: Flow; open: () => void }) {
  const { graph } = useFactory();
  const { icon: Icon, label } = flowKinds[flow.type];
  return (
    <button className="row" onClick={open}>
      <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-canvas">
        <Icon size={15} />
      </span>
      <span className="min-w-0 flex-1">
        {label}
        <span className="muted mt-1 block truncate text-xs">{flowLabel(graph, flow)}</span>
      </span>
      <ChevronRight size={14} className="muted" />
    </button>
  );
}

function AgentRow({ agent, open }: { agent: Agent; open: () => void }) {
  const factory = useFactory();
  const node = agentNode(agent);
  const warning = agentWarning(agent, factory);
  return (
    <button className="row" onClick={open}>
      <Identity node={node} size={35} />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{agent.name}</span>
        <span className="muted mt-0.5 block truncate text-xs">
          {personName(factory.graph, agent.owner)} · {agent.entry.model}
        </span>
      </span>
      {warning && <TriangleAlert size={14} className="text-warning" aria-label={warning} />}
      {pending(node, factory.viewer).length > 0 ? (
        <Hand size={15} className="text-warning" aria-label="Needs you" />
      ) : (
        <span
          className="size-1.5 rounded-full"
          style={{ background: statusColors[nodeStatus(node)] }}
        />
      )}
      <ChevronRight size={14} className="muted" />
    </button>
  );
}

export function Panel({
  title,
  back,
  close,
  children,
  expanded = false,
  tools = false,
  fills = false,
  maximize,
}: {
  title: string;
  back: () => void;
  close: () => void;
  children: ReactNode;
  expanded?: boolean;
  tools?: boolean;
  /** Its content scrolls by itself. */
  fills?: boolean;
  maximize?: (() => void) | undefined;
}) {
  return (
    <aside
      aria-label={title}
      className={`absolute inset-y-0 right-0 z-20 flex shrink-0 flex-col border-l border-line bg-panel shadow-[-4px_0_20px_#14192206] ${expanded ? "w-full" : "w-[min(100%,410px)] min-[1180px]:relative"}`}
    >
      <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
        <button className="tool" aria-label="Back" onClick={back}>
          <ArrowLeft />
        </button>
        <h2 className="mr-auto font-medium text-ink">{title}</h2>
        {maximize && (
          <button
            className="tool"
            aria-label={(expanded ? "Restore" : "Maximize") + " permissions"}
            onClick={expanded ? back : maximize}
          >
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </button>
        )}
        <button className="tool" aria-label="Close panel" onClick={close}>
          <X />
        </button>
      </div>
      <div
        className={`mx-auto flex min-h-0 w-full ${tools ? "access-panel max-w-[1200px]" : "max-w-[800px]"} flex-1 flex-col px-5 ${fills ? "" : "overflow-y-auto py-5"}`}
      >
        {children}
      </div>
    </aside>
  );
}

const runWords: Record<Run["state"], string> = {
  starting: "Starting",
  running: "Running",
  waiting: "Waiting on something in the background",
  needs_you: "Needs an answer",
  idle: "Idle",
  failed: "Failed",
};

function RunRow({ run }: { run: Run }) {
  const { environmentId } = useFactory();
  return (
    <Link
      to="/$environmentId/$threadId"
      params={{ environmentId, threadId: run.thread }}
      className="row"
    >
      <span
        className="size-2 shrink-0 rounded-full"
        style={{ background: statusColors[statusOfRun(run)] }}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{run.title}</span>
        <span
          className={`mt-0.5 block text-xs ${run.state === "needs_you" ? "text-warning" : "muted"}`}
        >
          {runWords[run.state]} · {formatRelativeTimeLabel(run.updated_at)}
        </span>
      </span>
      <ChevronRight size={14} className="muted" />
    </Link>
  );
}

function Runs({ agent }: { agent: Agent }) {
  const factory = useFactory();
  const { environmentId, canEdit, server, start } = factory;
  const projects = useProjects().filter(
    (project) => project.environmentId === environmentId && !project.isScratch,
  );
  const [project, setProject] = useState<string>("");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = projects.find(({ id }) => id === project) ?? projects[0];
  const here = agent.entry.runs_on === server;
  async function submit(id: ProjectId) {
    setBusy(true);
    setError(null);
    const result = await start(agent.id, id, prompt.trim());
    setBusy(false);
    if ("error" in result) setError(result.error);
    else setPrompt("");
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto pb-5">
      {!here ? (
        <div className="mt-5">
          <Note>
            This agent runs on {agent.entry.runs_on}, which isn't connected yet, so it can't be
            started from here.
          </Note>
        </div>
      ) : !canEdit ? null : !chosen ? (
        <div className="mt-5">
          <Note>Add a project to this server before starting an agent.</Note>
        </div>
      ) : (
        <form
          className="mt-5 rounded-xl border border-line bg-panel p-3 shadow-sm focus-within:border-accent"
          onSubmit={(event) => {
            event.preventDefault();
            void submit(chosen.id);
          }}
        >
          <textarea
            className="block max-h-[30dvh] min-h-16 w-full resize-none text-sm outline-none [field-sizing:content] placeholder:text-muted"
            aria-label={"What should " + agent.name + " do?"}
            placeholder={"What should " + agent.name + " do?"}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <div className="mt-2 flex items-center gap-2">
            <select
              className="mr-auto min-w-0 rounded-md border border-line bg-canvas px-2 py-1.5 text-xs"
              aria-label="Project"
              value={chosen.id}
              onChange={(event) => setProject(event.target.value)}
            >
              {projects.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
            <button
              className="primary disabled:cursor-default disabled:opacity-50"
              disabled={busy || !prompt.trim()}
            >
              <Play size={13} /> {busy ? "Starting…" : "Start"}
            </button>
          </div>
        </form>
      )}
      {error && (
        <div className="mt-3">
          <Failure>{error}</Failure>
        </div>
      )}
      <h3>Chats · {agent.runs.length}</h3>
      {agent.runs.map((run) => (
        <RunRow key={run.thread} run={run} />
      ))}
      {!agent.runs.length && (
        <p className="muted leading-5">
          Nothing running. Chats started here show up with what they're doing.
        </p>
      )}
    </div>
  );
}

type Open = {
  select: (selection: Selection | null) => void;
  openService: (service: string) => void;
  openForm: (form: FormTarget) => void;
};

function FlowDetails({ flow, select, openForm }: { flow: Flow } & Open) {
  const { graph, canEdit } = useFactory();
  const { icon: Icon, label, meaning } = flowKinds[flow.type];
  return (
    <>
      <div className="flex items-center gap-3">
        <Icon size={20} className="text-accent" />
        <h2 className="mr-auto text-xl font-semibold">{label}</h2>
        {canEdit && (
          <button className="chip text-xs" onClick={() => openForm({ kind: "flows", id: flow.id })}>
            <Pencil size={13} /> Edit
          </button>
        )}
      </div>
      <p className="muted mt-2 leading-5">{meaning}</p>
      <div className="mt-4">
        <Note>Saved and shown only. Flows don't start agents yet.</Note>
      </div>
      <h3>Route</h3>
      {(["from", "to"] as const).flatMap((end) => {
        const id = flow[end];
        const agent = graph.agents.get(id);
        if (!agent) return [];
        const node = agentNode(agent);
        return [
          <button className="row" key={end} onClick={() => select({ node: node.key })}>
            <Identity node={node} size={36} />
            <span className="flex-1">
              <span className="muted block text-xs">{end === "from" ? "From" : "To"}</span>
              {agent.name}
            </span>
            <ChevronRight size={15} className="muted" />
          </button>,
        ];
      })}
      {flow.when && (
        <>
          <h3>When</h3>
          <p className="leading-relaxed">{flow.when}</p>
        </>
      )}
      {flow.message && (
        <>
          <h3>Message</h3>
          <p className="rounded-xl border border-line bg-canvas p-4 leading-relaxed whitespace-pre-wrap">
            {flow.message}
          </p>
        </>
      )}
    </>
  );
}

const tabs = ["Chats", "Tools", "Connections"] as const;

function NodeConnections({ node, select, openService, openForm }: { node: Node } & Open) {
  const { graph, canEdit } = useFactory();
  const services = integrations(graph, node);
  const flows = connections(graph, node);
  return (
    <>
      <h3>Services</h3>
      <div className="flex flex-wrap gap-2">
        {services.map((id) => (
          <button key={id} className="chip text-xs" onClick={() => openService(id)}>
            <IntegrationIcon name={graph.definitions.services[id]!.name} />
            {graph.definitions.services[id]!.name}
            <ArrowRight size={12} />
          </button>
        ))}
        {!services.length && <p className="muted">None yet</p>}
      </div>
      <h3>Flows · {flows.length}</h3>
      {flows.map((flow) => (
        <FlowRow key={flow.id} flow={flow} open={() => select({ flow: flow.id })} />
      ))}
      {canEdit && graph.agents.size > 1 && node.kind === "agent" && (
        <button
          className="chip mt-2 w-fit text-xs"
          onClick={() =>
            openForm({ kind: "flows", id: null, preset: { from: node.id, type: "handoff" } })
          }
        >
          <Plus size={14} /> Add flow from here
        </button>
      )}
    </>
  );
}

export function Inspector({
  selected,
  back,
  enter,
  expanded,
  maximize,
  tab,
  setTab,
  ...open
}: {
  selected: Selection;
  back: () => void;
  enter: (node: Node) => void;
  expanded: boolean;
  maximize: () => void;
  tab: string;
  setTab: (tab: string) => void;
} & Open) {
  const factory = useFactory();
  const { graph, canEdit, quickSave } = factory;
  const { select, openForm } = open;
  const close = () => select(null);
  if ("flow" in selected) {
    const flow = graph.flows.find(({ id }) => id === selected.flow);
    return (
      <Panel title="Flow" {...{ close, back }}>
        {flow ? <FlowDetails flow={flow} {...open} /> : <p className="muted">This flow is gone.</p>}
      </Panel>
    );
  }
  const node = nodeAt(graph, selected.node);
  if (!node)
    return (
      <Panel title="Details" {...{ close, back }}>
        <p className="muted">This was deleted.</p>
      </Panel>
    );
  const agent = node.kind === "agent" ? node.members[0]! : null;
  const parent = agent && groupOf(graph, agent);
  const status = nodeStatus(node);
  const warning = agent && agentWarning(agent, factory);
  const current = tabs.find((item) => item === tab) ?? "Chats";
  const tools = agent !== null && current === "Tools";
  const fills = tools || (agent !== null && current === "Chats");
  return (
    <Panel
      title={agent ? (expanded ? "Permissions for " + agent.name : "Agent") : "Team"}
      {...{ close, back, expanded }}
      tools={tools}
      fills={fills}
      maximize={tools ? maximize : undefined}
    >
      <div className={`flex shrink-0 items-center gap-3 ${fills ? "pt-5" : ""}`}>
        <Identity node={node} size={40} />
        <div className="mr-auto min-w-0">
          <h2 className="truncate text-base font-semibold tracking-tight">{node.name}</h2>
          <div className="muted mt-0.5 flex items-center gap-1.5 text-xs">
            <span className="size-1.5 rounded-full" style={{ background: statusColors[status] }} />
            {status}
            {parent?.kind === "team" && (
              <button
                className="flex items-center gap-1 hover:text-ink"
                onClick={() => select({ node: parent.key })}
              >
                · {parent.name}
                <ArrowRight size={12} />
              </button>
            )}
          </div>
        </div>
        {agent && (
          <div className="flex items-center gap-2">
            <Avatar person={agent.owner} />
            <div className="sr-only text-xs min-[400px]:not-sr-only">
              <span className="muted block text-[11px]">Owner</span>
              {personName(graph, agent.owner).split(" ")[0]}
            </div>
          </div>
        )}
        {canEdit && (
          <button
            className="tool"
            aria-label={"Edit " + node.name}
            onClick={() => openForm({ kind: agent ? "agents" : "teams", id: node.id })}
          >
            <Pencil />
          </button>
        )}
      </div>
      {agent && !expanded && (
        <p className="muted mt-2 truncate text-xs">
          {agent.entry.provider} · {agent.entry.model} · on {agent.entry.runs_on}
        </p>
      )}
      {warning && (
        <p className="mt-3 flex shrink-0 gap-2 rounded-lg border border-warning/40 bg-notice px-3 py-2 text-xs leading-5 text-warning">
          <TriangleAlert size={14} className="mt-0.5 shrink-0" />
          {warning}
        </p>
      )}
      {agent ? (
        !expanded && (
          <div className="mt-3 flex shrink-0 gap-4 border-b border-line">
            {tabs.map((item) => (
              <button
                key={item}
                className="tab"
                aria-pressed={item === current}
                onClick={() => setTab(item)}
              >
                {item}
              </button>
            ))}
          </div>
        )
      ) : (
        <>
          <div className="mt-5 flex gap-2">
            <button
              className="chip text-xs"
              disabled={!node.members.length}
              onClick={() => enter(node)}
            >
              <Maximize2 size={14} /> Open team
            </button>
            {canEdit && (
              <button
                className="chip text-xs"
                onClick={() => openForm({ kind: "agents", id: null, preset: { team: node.id } })}
              >
                <Plus size={14} /> Add agent
              </button>
            )}
          </div>
          <h3>Agents · {node.members.length}</h3>
          {node.members.map((member) => (
            <AgentRow
              key={member.id}
              agent={member}
              open={() => select({ node: "agent." + member.id })}
            />
          ))}
          {!node.members.length && <p className="muted">No agents yet</p>}
        </>
      )}
      {expanded && <hr className="mt-5 border-line" />}
      {agent && current === "Chats" && <Runs agent={agent} />}
      {agent && tools && (
        <ToolAccess
          agent={agent}
          change={(ids) =>
            quickSave([withTools(agent, ids)], "Change what " + agent.name + " may use")
          }
          expanded={expanded}
        />
      )}
      {(!agent || current === "Connections") && <NodeConnections node={node} {...open} />}
    </Panel>
  );
}

export type DirectoryMode = "Agents" | "Flows" | "Search" | "People and places";

export function Directory({
  mode,
  kind,
  back,
  close,
  query,
  setQuery,
  select,
  openForm,
}: {
  mode: DirectoryMode;
  kind: FactoryFlowType | null;
  back: () => void;
  close: () => void;
  query: string;
  setQuery: (query: string) => void;
} & Pick<Open, "select" | "openForm">) {
  const { graph, server } = useFactory();
  const everything = mode === "Search";
  const matches = (value: string) => value.toLowerCase().includes(query.toLowerCase().trim());
  const agents =
    mode !== "Agents" && !everything
      ? []
      : [...graph.agents.values()].filter((agent) =>
          matches(
            [
              agent.name,
              agent.entry.model,
              personName(graph, agent.owner),
              groupOf(graph, agent).name,
              ...agent.runs.map((run) => run.title),
              ...agent.allowed.flatMap((id) => {
                const { tool, action, resource } = graph.permissions.get(id)!;
                return [tool, action, resource];
              }),
            ].join(" "),
          ),
        );
  const flows =
    mode !== "Flows" && !everything
      ? []
      : graph.flows.filter(
          (flow) =>
            (!kind || flow.type === kind) &&
            matches(
              [
                flowKinds[flow.type].label,
                flowLabel(graph, flow),
                flow.when ?? "",
                flow.message ?? "",
              ].join(" "),
            ),
        );
  const company = mode === "People and places" || everything;
  const people = company ? graph.people.filter(({ name }) => matches(name)) : [];
  const places = company
    ? Object.entries(graph.definitions.environments).filter(([id]) => matches(id))
    : [];
  return (
    <Panel title={mode} back={back} close={close}>
      <input
        autoFocus
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="shrink-0 rounded-lg border border-line bg-canvas px-3 py-2.5"
        aria-label="Search"
        placeholder={everything ? "Search agents, tools, flows or people…" : "Search…"}
      />
      {agents.length > 0 && <h3>Agents · {agents.length}</h3>}
      {agents.map((agent) => (
        <AgentRow key={agent.id} agent={agent} open={() => select({ node: "agent." + agent.id })} />
      ))}
      {flows.length > 0 && <h3>Flows · {flows.length}</h3>}
      {flows.map((flow) => (
        <FlowRow key={flow.id} flow={flow} open={() => select({ flow: flow.id })} />
      ))}
      {people.length > 0 && <h3>People · {people.length}</h3>}
      {people.map((person) => (
        <button
          key={person.id}
          className="row py-2"
          onClick={() => openForm({ kind: "people", id: person.id })}
        >
          <Avatar person={person.id} />
          <span className="mr-auto">{person.name}</span>
          <ChevronRight size={14} className="muted" />
        </button>
      ))}
      {places.length > 0 && <h3>Places · {places.length}</h3>}
      {places.map(([id, { type }]) => (
        <button
          key={id}
          className="row py-2"
          onClick={() => openForm({ kind: "environments", id })}
        >
          <span className="grid size-7 place-items-center rounded-lg border border-line bg-canvas">
            {type === "vercel" ? <IntegrationIcon name="Vercel" /> : <ServerIcon size={14} />}
          </span>
          <span className="mr-auto">{id}</span>
          <span className="muted text-xs">
            {id === server ? "This server" : "Not connected yet"}
          </span>
          <ChevronRight size={14} className="muted" />
        </button>
      ))}
      {!agents.length && !flows.length && !people.length && !places.length && (
        <p className="muted mt-5">{query ? `No results for “${query}”` : "Nothing here yet"}</p>
      )}
    </Panel>
  );
}
