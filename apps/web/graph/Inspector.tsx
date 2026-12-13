import type { FactoryFlowType, FactoryPlaceProblem, ProjectId } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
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
import { SettingsLink, VercelToken } from "./ConnectVercel";
import { SessionMessagesSwitch } from "./SessionMessages";
import { agentWarning, useFactory, useProjectTitle } from "./context";
import {
  type Agent,
  agentName,
  agentNode,
  chatKey,
  connections,
  engineOf,
  type Flow,
  type Graph,
  groupOf,
  integrations,
  isVercel,
  type Node,
  nodeAt,
  nodeStatus,
  personName,
  type Place,
  placeName,
  type Run,
  type Selection,
  statusOfRun,
  vercelUrl,
  waitingOn,
  withTools,
} from "./factory";
import { Failure, type FormTarget, Note } from "./Form";
import { Avatar, Identity, IntegrationIcon } from "./Identity";
import { flowKinds, statusColors } from "./Map";
import { ToolAccess } from "./ToolAccess";

const flowLabel = (graph: Graph, { from, to }: Flow) =>
  agentName(graph, from) + " → " + agentName(graph, to);
const flowTitle = (flow: Flow) => flow.when ?? flowKinds[flow.type].label;

/** Why the agent a flow leads to can't do its part: access its tasks take, or its provider. */
function flowIssue(flow: Flow, factory: ReturnType<typeof useFactory>) {
  const agent = factory.graph.agents.get(flow.to);
  if (!agent) return null;
  const missing = agent.required.filter((id) => !agent.allowed.includes(id));
  if (missing.length) {
    const permission = factory.graph.permissions.get(missing[0]!);
    const what = permission ? permission.tool + " · " + permission.action : missing[0];
    const more = missing.length > 1 ? ` and ${missing.length - 1} more` : "";
    return { agent, text: `${agent.name} is missing ${what}${more}.` };
  }
  const warning = agentWarning(agent, factory);
  return warning ? { agent, text: warning } : null;
}

const needsLook = (flow: Flow, factory: ReturnType<typeof useFactory>) => {
  const agent = factory.graph.agents.get(flow.to);
  return (
    !!flowIssue(flow, factory) ||
    (!!agent && waitingOn(agentNode(agent), factory.viewer).length > 0)
  );
};

function FlowRow({ flow, open }: { flow: Flow; open: () => void }) {
  const factory = useFactory();
  const { graph } = factory;
  const { icon: Icon, label } = flowKinds[flow.type];
  const from = graph.agents.get(flow.from);
  return (
    <button className="row py-2.5" onClick={open}>
      {from ? (
        <Identity node={agentNode(from)} size={32} />
      ) : (
        <span className="grid size-8 shrink-0 place-items-center rounded-full border border-line bg-canvas">
          <Icon size={15} />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{flowTitle(flow)}</span>
        <span className="muted mt-0.5 block truncate text-xs">
          {flow.when && label + " · "}
          {flowLabel(graph, flow)}
        </span>
      </span>
      {needsLook(flow, factory) && (
        <span
          className="size-1.5 shrink-0 rounded-full"
          style={{ background: statusColors.Waiting }}
          aria-label="Needs attention"
        />
      )}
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
          {personName(factory.graph, agent.owner)} · {engineOf(agent.entry)}
        </span>
      </span>
      {warning && <TriangleAlert size={14} className="text-warning" aria-label={warning} />}
      {waitingOn(node, factory.viewer).length > 0 ? (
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

/** Goes to the chat where that is possible: one on another computer only opens there. */
function ChatLink({
  run,
  className,
  children,
  otherwise,
}: {
  run: Run;
  className: string;
  children: ReactNode;
  otherwise: ReactNode;
}) {
  const { environmentId, server } = useFactory();
  if (run.environment !== server || run.thread === undefined) return otherwise;
  return (
    <Link
      to="/$environmentId/$threadId"
      params={{ environmentId, threadId: run.thread }}
      className={className}
    >
      {children}
    </Link>
  );
}

function RunRow({ run, select }: { run: Run } & Pick<Open, "select">) {
  const project = useProjectTitle()(run);
  const content = (
    <>
      <span
        className="size-2 shrink-0 rounded-full"
        style={{ background: statusColors[statusOfRun(run)] }}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{run.title}</span>
        <span className="muted mt-0.5 block truncate text-xs">
          <span className={run.state === "needs_you" ? "text-warning" : undefined}>
            {runWords[run.state]}
          </span>{" "}
          · {formatRelativeTimeLabel(run.updated_at)}
          {project && " · " + project}
        </span>
      </span>
      <ChevronRight size={14} className="muted" />
    </>
  );
  return (
    <ChatLink
      run={run}
      className="row"
      otherwise={
        <button className="row" onClick={() => select({ node: chatKey(run) })}>
          {content}
        </button>
      }
    >
      {content}
    </ChatLink>
  );
}

function ChatDetails({ run, select }: { run: Run } & Pick<Open, "select">) {
  const { graph } = useFactory();
  const project = useProjectTitle()(run);
  const place = placeName(graph, run.environment);
  const vercel = isVercel(graph.definitions, run.environment);
  const facts = [
    ["State", runWords[run.state]],
    ["Last change", formatRelativeTimeLabel(run.updated_at)],
    ["Project", project],
    ["Runs with", [run.provider, run.model].filter(Boolean).join(" · ")],
  ].filter(([, value]) => value);
  return (
    <>
      {vercel ? (
        <VercelLink place={run.environment} run={run.id}>
          Open run on Vercel
        </VercelLink>
      ) : (
        <ChatLink
          run={run}
          className="primary mt-5 w-fit"
          otherwise={
            <div className="mt-5">
              <Note>This chat is on {place}. It opens in T3 Code there.</Note>
            </div>
          }
        >
          Open chat <ArrowRight size={13} />
        </ChatLink>
      )}
      <dl className="mt-5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2.5 leading-5">
        {facts.map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="muted">{name}</dt>
            <dd className="wrap-anywhere">{value}</dd>
          </div>
        ))}
        <dt className="muted">Where</dt>
        <dd>
          <button
            className="flex items-center gap-1 text-left hover:text-accent"
            onClick={() => select({ node: "environment." + run.environment })}
          >
            {place} <ArrowRight size={12} className="shrink-0" />
          </button>
        </dd>
      </dl>
    </>
  );
}

const problemWords: Record<FactoryPlaceProblem, string> = {
  not_connected: "Vercel isn't connected",
  token_refused: "Vercel refused the connection",
  not_found: "Not found on Vercel",
  unreachable: "Vercel can't be reached",
};

/** Whether what a place does is known now. */
function placeWords({ main, status }: Place, type: string | undefined) {
  if (main) return "This server";
  if (status === undefined)
    return type === "vercel" ? "Reading from Vercel…" : "Not heard from yet";
  if (status.problem) return problemWords[status.problem];
  if (status.online) return "Online";
  return (
    "Offline" + (status.last_seen ? ", last seen " + formatRelativeTimeLabel(status.last_seen) : "")
  );
}

function VercelLink({
  place,
  run,
  children,
}: {
  place: string;
  run?: string;
  children: ReactNode;
}) {
  const { graph } = useFactory();
  return (
    <a
      className={`${run === undefined ? "chip text-xs" : "primary"} mt-5 w-fit`}
      href={vercelUrl(graph.definitions, place, run)}
      target="_blank"
      rel="noreferrer noopener"
    >
      {children} <ArrowUpRight size={14} />
    </a>
  );
}

function ProjectProblem({ place, problem }: { place: string; problem: FactoryPlaceProblem }) {
  const { graph } = useFactory();
  if (problem === "not_connected")
    return (
      <>
        <p className="mb-4 leading-5">Connect this server to Vercel to see what runs here.</p>
        <VercelToken />
      </>
    );
  const { vercel_team: team, vercel_project: project } = graph.definitions.environments[place]!;
  return (
    <p className="rounded-lg border border-warning/40 bg-notice px-3 py-2 text-xs leading-5 wrap-anywhere text-warning">
      {problem === "unreachable" ? (
        "Vercel can't be read right now. This is tried again every minute."
      ) : (
        <>
          {problem === "token_refused"
            ? `Vercel doesn't let this server read ${team}/${project}. Its token was revoked, or is for another team.`
            : `The team ${team} has no project called ${project}.`}{" "}
          {problem === "token_refused" ? (
            <>
              Connect a new one in <SettingsLink />.
            </>
          ) : (
            "If it was renamed, edit this place."
          )}
        </>
      )}
    </p>
  );
}

function ProjectDetails({
  node,
  place: { id, status },
  select,
}: { node: Node; place: Place } & Pick<Open, "select">) {
  const { graph } = useFactory();
  const agents = [...graph.agents.values()].filter(({ entry }) => entry.runs_on === id);
  return (
    <>
      {status?.problem ? (
        <div className="mt-5">
          <ProjectProblem place={id} problem={status.problem} />
        </div>
      ) : (
        <VercelLink place={id}>Open on Vercel</VercelLink>
      )}
      <h3>Agents · {agents.length}</h3>
      {agents.map((agent) => (
        <AgentRow key={agent.id} agent={agent} open={() => select({ node: "agent." + agent.id })} />
      ))}
      {agents.length === 0 && (
        <p className="muted leading-5">
          None yet. Each workflow of this project is added here once it has run.
        </p>
      )}
      {node.runs.length > 0 && <h3>Other runs · {node.runs.length}</h3>}
      {node.runs.map((run) => (
        <RunRow key={run.id} run={run} select={select} />
      ))}
    </>
  );
}

function PlaceDetails({
  node,
  place,
  enter,
  select,
}: { node: Node; place: Place; enter: (node: Node) => void } & Pick<Open, "select">) {
  const { environmentId } = useFactory();
  return (
    <>
      {place.main && (
        <div className="mt-5 rounded-lg border border-line p-3">
          <SessionMessagesSwitch computer={environmentId} />
        </div>
      )}
      {node.inside.length > 0 && (
        <button className="chip mt-5 w-fit text-xs" onClick={() => enter(node)}>
          <Maximize2 size={14} /> Show on the map
        </button>
      )}
      <h3>Chats · {node.runs.length}</h3>
      {node.runs.map((run) => (
        <RunRow key={run.id} run={run} select={select} />
      ))}
      {!node.runs.length && (
        <p className="muted leading-5">
          {place.status?.online === false
            ? "What runs there shows up again once the computer is on and sharing."
            : "Nothing open right now. Chats of the graph's agents are with their agent."}
        </p>
      )}
    </>
  );
}

function WorkflowRuns({ agent, select }: { agent: Agent } & Pick<Open, "select">) {
  const { graph } = useFactory();
  return (
    <div className="min-h-0 flex-1 overflow-y-auto pb-5">
      <div className="mt-5">
        <Note>
          This is a workflow of {placeName(graph, agent.entry.runs_on)} on Vercel. Your code there
          starts it.
        </Note>
      </div>
      <h3>Runs · {agent.runs.length}</h3>
      {agent.runs.map((run) => (
        <RunRow key={chatKey(run)} run={run} select={select} />
      ))}
      {!agent.runs.length && (
        <p className="muted leading-5">
          Nothing running. Runs show up here with what they're doing.
        </p>
      )}
    </div>
  );
}

function Runs({ agent, select }: { agent: Agent } & Pick<Open, "select">) {
  const { graph, environmentId, canEdit, server, start, accountOf } = useFactory();
  const projects = useProjects().filter(
    (project) => project.environmentId === environmentId && !project.isScratch,
  );
  const [project, setProject] = useState<string>("");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = projects.find(({ id }) => id === project) ?? projects[0];
  const here = agent.entry.runs_on === server;
  const account = accountOf(agent.entry.provider);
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
            This agent runs on {placeName(graph, agent.entry.runs_on)}, so it can't be started from
            here yet.
          </Note>
        </div>
      ) : !canEdit ? null : account ? (
        <div className="mt-5">
          <Note>
            This agent runs on {account.displayName}'s account, so only they can start it. To start
            it yourself, change its provider to one of yours.
          </Note>
        </div>
      ) : !chosen ? (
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
        <RunRow key={chatKey(run)} run={run} select={select} />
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
  openTools: (node: string) => void;
};

function Step({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[48px_1fr] gap-2 border-t border-line px-3 py-2.5 first:border-t-0">
      <span className="pt-1 text-[10.5px] font-semibold tracking-[.08em] text-muted uppercase">
        {label}
      </span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function FlowDetails({ flow, select, openForm, openTools }: { flow: Flow } & Open) {
  const factory = useFactory();
  const { graph, canEdit } = factory;
  const { icon: Icon, label, meaning } = flowKinds[flow.type];
  const from = graph.agents.get(flow.from);
  const to = graph.agents.get(flow.to);
  const issue = flowIssue(flow, factory);
  const next = graph.flows.filter((item) => item.from === flow.to && item.id !== flow.id);
  const named = meaning
    .replace("the second agent", to?.name ?? "the second agent")
    .replace(/the first agent/i, from?.name ?? "The first agent")
    .replace("the second", to?.name ?? "the second");
  const agentButton = (agent: Agent) => (
    <button
      className="flex min-w-0 items-center gap-2 font-medium hover:underline"
      onClick={() => select({ node: agentNode(agent).key })}
    >
      <Identity node={agentNode(agent)} size={22} />
      <span className="truncate">{agent.name}</span>
    </button>
  );
  const kind = (type: Flow["type"]) => (
    <span className="ml-1.5 shrink-0 rounded-md border border-line px-1.5 text-[11px] leading-[18px] font-medium text-muted">
      {flowKinds[type].label}
    </span>
  );
  return (
    <>
      <div className="flex shrink-0 items-center gap-3">
        {to ? (
          <Identity node={agentNode(to)} size={40} />
        ) : (
          <Icon size={20} className="text-accent" />
        )}
        <div className="mr-auto min-w-0">
          <h2 className="line-clamp-2 text-base font-semibold tracking-tight wrap-anywhere">
            {flowTitle(flow)}
          </h2>
          <div className="muted mt-0.5 truncate text-xs">
            {to ? to.name + " · Owned by " + personName(graph, to.owner) : label}
          </div>
        </div>
        {canEdit && (
          <button className="chip text-xs" onClick={() => openForm({ kind: "flows", id: flow.id })}>
            <Pencil size={13} /> Edit
          </button>
        )}
      </div>
      {issue && (
        <p className="mt-4 flex items-start gap-2 text-xs leading-5 font-medium text-warning">
          <span
            className="mt-2 size-1.5 shrink-0 rounded-full"
            style={{ background: statusColors.Waiting }}
          />
          <span className="flex-1">{issue.text}</span>
          <button
            className="shrink-0 underline underline-offset-2"
            onClick={() => openTools(agentNode(issue.agent).key)}
          >
            Review in Tools →
          </button>
        </p>
      )}
      <p className="mt-4 leading-relaxed">{named}</p>
      <div className="mt-3">
        <Note>Saved and shown only. Flows don't start agents yet.</Note>
      </div>

      <h3>How it runs</h3>
      <div className="rounded-xl border border-line">
        <Step label="When">
          <div className="flex items-center">
            {from ? agentButton(from) : <span className="font-medium">{flow.from}</span>}
            {kind(flow.type)}
          </div>
          {flow.when && <p className="muted mt-1 text-xs">{flow.when}</p>}
        </Step>
        <Step label="Runs">
          {to ? agentButton(to) : <span className="font-medium">{flow.to}</span>}
          {flow.message && (
            <p className="mt-2 rounded-lg border border-line bg-canvas px-3 py-2 text-xs leading-5 whitespace-pre-wrap">
              <span className="muted mb-0.5 block text-[11px]">What it's told</span>
              {flow.message}
            </p>
          )}
        </Step>
        {(next.length > 0 || (canEdit && graph.agents.size > 1)) && (
          <Step label="Then">
            {next.map((item) => (
              <button
                key={item.id}
                className="flex w-full items-center rounded-md py-1 text-left hover:bg-hover"
                onClick={() => select({ flow: item.id })}
              >
                <span className="min-w-0 flex-1">
                  <span className="flex items-center">
                    <span className="truncate font-medium">{agentName(graph, item.to)}</span>
                    {kind(item.type)}
                  </span>
                  {item.when && <span className="muted block truncate text-xs">{item.when}</span>}
                </span>
                <ChevronRight size={14} className="muted shrink-0" />
              </button>
            ))}
            {canEdit && graph.agents.size > 1 && (
              <button
                className="muted mt-1 flex items-center gap-1.5 text-xs hover:text-accent"
                onClick={() =>
                  openForm({ kind: "flows", id: null, preset: { from: flow.to, type: "handoff" } })
                }
              >
                <Plus size={13} /> Add a next step
              </button>
            )}
          </Step>
        )}
      </div>

      {to && to.required.length > 0 && (
        <>
          <h3 className="flex items-center">
            Access it needs
            <button
              className="ml-auto text-xs font-medium tracking-normal text-accent normal-case hover:underline"
              onClick={() => openTools(agentNode(to).key)}
            >
              Tools →
            </button>
          </h3>
          {to.required.map((id) => {
            const permission = graph.permissions.get(id);
            const granted = to.allowed.includes(id);
            return (
              <div key={id} className="flex items-center gap-2.5 py-1.5 text-xs">
                {permission && <IntegrationIcon name={permission.tool} />}
                <span className="min-w-0 flex-1 truncate">
                  {permission ? permission.action + " · " + permission.resource : id}
                </span>
                {granted ? (
                  <Check size={13} className="text-accent" aria-label="Granted" />
                ) : (
                  <span className="font-semibold text-warning">Missing</span>
                )}
              </div>
            );
          })}
        </>
      )}

      {to && (
        <>
          <h3>{to.name} right now</h3>
          {to.runs.slice(0, 3).map((run) => (
            <RunRow key={chatKey(run)} run={run} select={select} />
          ))}
          {!to.runs.length && <p className="muted leading-5">Nothing running.</p>}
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
        <p className="muted">
          {selected.node.startsWith("chat.")
            ? "This chat is closed."
            : selected.node.startsWith("environment.")
              ? "Nothing is open here right now."
              : "This was deleted."}
        </p>
      </Panel>
    );
  const place = node.kind === "place" ? graph.places.get(node.id) : undefined;
  if (place || node.kind === "chat") {
    const entry = graph.definitions.environments[node.id];
    const vercel = isVercel(graph.definitions, place ? node.id : node.runs[0]!.environment);
    return (
      <Panel
        title={place ? (vercel ? "Vercel project" : "Place") : vercel ? "Run" : "Chat"}
        {...{ close, back }}
      >
        <div className="flex shrink-0 items-center gap-3">
          <Identity node={node} size={40} />
          <div className="mr-auto min-w-0">
            <h2 className="line-clamp-2 text-base font-semibold tracking-tight wrap-anywhere">
              {node.name}
            </h2>
            <div className="muted mt-0.5 flex items-center gap-1.5 text-xs">
              {place ? (
                placeWords(place, entry?.type)
              ) : (
                <>
                  <span
                    className="size-1.5 rounded-full"
                    style={{ background: statusColors[nodeStatus(node)] }}
                  />
                  {nodeStatus(node)}
                </>
              )}
            </div>
          </div>
          {place && entry && canEdit && (
            <button
              className="tool"
              aria-label={"Edit " + node.name}
              onClick={() => openForm({ kind: "environments", id: node.id })}
            >
              <Pencil />
            </button>
          )}
        </div>
        {place && vercel ? (
          <ProjectDetails {...{ node, place, select }} />
        ) : place ? (
          <PlaceDetails {...{ node, place, enter, select }} />
        ) : (
          <ChatDetails run={node.runs[0]!} select={select} />
        )}
      </Panel>
    );
  }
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
          {[agent.entry.provider, engineOf(agent.entry)].filter(Boolean).join(" · ")} · on{" "}
          {placeName(graph, agent.entry.runs_on)}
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
      {agent &&
        current === "Chats" &&
        (isVercel(graph.definitions, agent.entry.runs_on) ? (
          <WorkflowRuns agent={agent} select={select} />
        ) : (
          <Runs agent={agent} select={select} />
        ))}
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
  const factory = useFactory();
  const { graph, canEdit, viewer } = factory;
  const project = useProjectTitle();
  const [show, setShow] = useState<"All" | "Needs attention" | "Mine">("All");
  const everything = mode === "Search";
  const matches = (value: string) => value.toLowerCase().includes(query.toLowerCase().trim());
  const agents =
    mode !== "Agents" && !everything
      ? []
      : [...graph.agents.values()].filter((agent) =>
          matches(
            [
              agent.name,
              engineOf(agent.entry),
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
  const owned = (flow: Flow) =>
    [flow.from, flow.to].some((id) => graph.agents.get(id)?.owner === viewer);
  const shown = flows.filter((flow) =>
    show === "Needs attention" ? needsLook(flow, factory) : show === "Mine" ? owned(flow) : true,
  );
  // The team of the agent a flow leads to, in the order teams sit on the graph.
  const teams = new Map<string, { name: string; flows: Flow[] }>();
  for (const flow of shown) {
    const agent = graph.agents.get(flow.to);
    const team = agent ? groupOf(graph, agent) : null;
    const key = team?.kind === "team" ? team.key : "";
    const group = teams.get(key) ?? {
      name: team?.kind === "team" ? team.name : "Other",
      flows: [],
    };
    group.flows.push(flow);
    teams.set(key, group);
  }
  const order = (key: string) =>
    key === "" ? graph.nodes.length : graph.nodes.findIndex((node) => node.key === key);
  const grouped = [...teams.entries()].sort(([a], [b]) => order(a) - order(b));
  const company = mode === "People and places" || everything;
  const people = company ? graph.people.filter(({ name }) => matches(name)) : [];
  const places = company ? [...graph.places.values()].filter(({ name }) => matches(name)) : [];
  const chats = everything
    ? [...graph.chats.values()].filter(({ name, runs }) => matches(name + " " + project(runs[0]!)))
    : [];
  return (
    <Panel title={mode} back={back} close={close}>
      {mode === "Flows" && canEdit && (
        <button
          className="primary mb-4 w-fit disabled:opacity-50"
          disabled={graph.agents.size < 2}
          onClick={() => openForm({ kind: "flows", id: null })}
        >
          <Plus size={14} /> New flow
        </button>
      )}
      <input
        autoFocus
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="shrink-0 rounded-lg border border-line bg-canvas px-3 py-2.5"
        aria-label="Search"
        placeholder={
          everything
            ? "Search agents, chats, flows or people…"
            : mode === "Flows"
              ? "Find a flow, agent or event…"
              : "Search…"
        }
      />
      {mode === "Flows" && (
        <div className="mt-2 flex shrink-0 gap-0.5 text-xs">
          {(["All", "Needs attention", ...(viewer ? (["Mine"] as const) : [])] as const).map(
            (option) => (
              <button
                key={option}
                className="segment h-[26px] px-2"
                aria-pressed={show === option}
                onClick={() => setShow(option)}
              >
                {option}
                {option === "Needs attention" &&
                  " " + flows.filter((flow) => needsLook(flow, factory)).length}
              </button>
            ),
          )}
        </div>
      )}
      {agents.length > 0 && <h3>Agents · {agents.length}</h3>}
      {agents.map((agent) => (
        <AgentRow key={agent.id} agent={agent} open={() => select({ node: "agent." + agent.id })} />
      ))}
      {chats.length > 0 && <h3>Chats · {chats.length}</h3>}
      {chats.map(({ key, runs }) => (
        <RunRow key={key} run={runs[0]!} select={select} />
      ))}
      {mode === "Flows"
        ? grouped.map(([key, group]) => (
            <section key={key}>
              <h3>{group.name}</h3>
              {group.flows.map((flow) => (
                <FlowRow key={flow.id} flow={flow} open={() => select({ flow: flow.id })} />
              ))}
            </section>
          ))
        : flows.length > 0 && (
            <>
              <h3>Flows · {flows.length}</h3>
              {flows.map((flow) => (
                <FlowRow key={flow.id} flow={flow} open={() => select({ flow: flow.id })} />
              ))}
            </>
          )}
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
      {places.map((place) => {
        const { id, name } = place;
        const entry = graph.definitions.environments[id];
        const key = "environment." + id;
        return (
          <button
            key={id}
            className="row py-2"
            onClick={() =>
              entry && !nodeAt(graph, key)
                ? openForm({ kind: "environments", id })
                : select({ node: key })
            }
          >
            <span className="grid size-7 shrink-0 place-items-center rounded-lg border border-line bg-canvas">
              {entry?.type === "vercel" ? (
                <IntegrationIcon name="Vercel" />
              ) : (
                <ServerIcon size={14} />
              )}
            </span>
            <span className="mr-auto truncate">{name}</span>
            <span className="muted shrink-0 text-xs">{placeWords(place, entry?.type)}</span>
            <ChevronRight size={14} className="muted shrink-0" />
          </button>
        );
      })}
      {!agents.length &&
        !chats.length &&
        !(mode === "Flows" ? shown : flows).length &&
        !people.length &&
        !places.length && (
          <p className="muted mt-5">{query ? `No results for “${query}”` : "Nothing here yet"}</p>
        )}
    </Panel>
  );
}
