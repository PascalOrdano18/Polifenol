import { useGT } from "gt-react";
import { lazy, Suspense, useRef, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Hand,
  History,
  Maximize2,
  Minimize2,
  X,
} from "lucide-react";
import {
  agents,
  connections,
  events,
  groupOf,
  integrations,
  nodeFor,
  nodeStatus,
  pending,
  openPulls,
  team,
  type Agent,
  type Decisions,
  type Flow,
  type Node,
  type Person,
  type PullRequest,
  type Selection,
} from "./factory";
import type { Chats } from "./conversation";
import type { Activity, Playback } from "./activity";
import { PullDetails, PullList } from "./PullRequests";
import { eventIcons, statusColors } from "./Map";
import { Identity, IntegrationIcon } from "./Identity";
import { ToolAccess } from "./ToolAccess";
import { granted, permissions, type Provider, type Access, type PermissionId } from "./permissions";
import { initials } from "./data/people";

export function Avatar({ person }: { person: Person }) {
  const { color, photo } = team[person];
  return photo ? (
    <img src={photo} className="size-7 rounded-full object-cover" alt={person} />
  ) : (
    <span
      className="grid size-7 place-items-center rounded-full text-xs font-semibold text-[#123a35]"
      style={{ background: color }}
    >
      {initials(team[person].name)}
    </span>
  );
}

function EventRow({ event, open }: { event: Flow; open: () => void }) {
  const Icon = eventIcons[event.kind];
  return (
    <button className="row" onClick={open}>
      <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-canvas">
        <Icon size={15} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between">
          {event.kind}
          <span className="muted text-xs">{events.indexOf(event) + 1}m ago</span>
        </span>
        <span className="muted mt-1 block truncate text-xs">
          {event.from} → {event.to}
        </span>
      </span>
    </button>
  );
}

function AgentRow({
  agent,
  open,
  decisions,
  viewer,
}: {
  agent: Agent;
  open: () => void;
  decisions: Decisions;
  viewer: Person;
}) {
  const node = nodeFor(agent.name);
  return (
    <button className="row" onClick={open}>
      <Identity node={node} size={35} />
      <span className="min-w-0 flex-1">
        {agent.name}
        <span className="muted mt-0.5 block text-xs">
          {agent.owner} · {agent.model}
        </span>
      </span>
      {pending(node, decisions, viewer).length > 0 ? (
        <Hand size={15} className="text-warning" />
      ) : (
        <span
          className="size-1.5 rounded-full"
          style={{ background: statusColors[nodeStatus(node, decisions)] }}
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
  chat = false,
  firstMessage,
  maximize,
}: {
  title: string;
  back: () => void;
  close: () => void;
  children: ReactNode;
  expanded?: boolean;
  tools?: boolean;
  chat?: boolean;
  firstMessage?: () => void;
  maximize?: (() => void) | undefined;
}) {
  const gt = useGT();
  return (
    <aside
      aria-label={title}
      className={`absolute inset-y-0 right-0 z-20 flex shrink-0 flex-col border-l border-line ${chat ? "bg-background text-foreground" : "bg-panel"} ${expanded ? "w-full" : chat ? "w-[min(100%,520px)] min-[1180px]:relative" : "w-[min(100%,410px)] min-[1180px]:relative"}`}
    >
      <div className="flex items-center gap-2 px-3 py-2.5">
        <button className="tool" aria-label="Back" onClick={back}>
          <ArrowLeft />
        </button>
        <h2 className="mr-auto font-medium text-ink">{title}</h2>
        {chat && (
          <button className="tool" aria-label={gt`Jump to first message`} onClick={firstMessage}>
            <History />
          </button>
        )}
        {maximize && (
          <button
            className="tool"
            aria-label={(expanded ? "Restore " : "Maximize ") + (tools ? "permissions" : "chat")}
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
        className={`mx-auto flex min-h-0 w-full ${chat ? "" : tools ? "access-panel max-w-[1200px] px-5" : "max-w-[800px] px-5"} flex-1 flex-col ${maximize ? "" : "overflow-y-auto py-5"}`}
      >
        {children}
      </div>
    </aside>
  );
}

export type InspectorProps = {
  pulls: PullRequest[];
  theme: "light" | "dark";
  automate: (event: Flow) => void;
  selected: Selection;
  back: () => void;
  expanded: boolean;
  maximize: () => void;
  tab: string;
  setTab: (tab: string) => void;
  draft: string;
  setDraft: (value: string) => void;
  access: Access;
  openService: (service: Provider) => void;
  changeAccess: (agent: string, ids: PermissionId[]) => void;
  select: (selection: Selection | null, tab?: string) => void;
  openPull: (pr: PullRequest) => void;
  enter: (node: Node) => void;
  viewer: Person;
  decisions: Decisions;
  decide: (name: string, decision: Decisions[string] | null) => void;
  chats: Chats;
  playback: Playback;
  send: (agent: string, body: string) => void;
};

function EventDetails({ event, select }: { event: Flow; select: InspectorProps["select"] }) {
  const Icon = eventIcons[event.kind];
  return (
    <>
      <h2 className="flex items-center gap-3 text-xl font-semibold">
        <Icon size={20} className="text-accent" />
        {event.kind}
      </h2>
      <p className="muted mt-2 font-mono text-xs">
        evt_{String(8142 - events.indexOf(event))} · {events.indexOf(event) + 1}m ago
      </p>
      <h3>Triggered by</h3>
      <p>{event.trigger}</p>
      <h3>Route</h3>
      {[event.from, event.to].map((name, index) => (
        <button className="row" key={name} onClick={() => select({ node: nodeFor(name) })}>
          <Identity node={nodeFor(name)} size={36} />
          <span className="flex-1">
            <span className="muted block text-xs">{index === 0 ? "Source" : "Destination"}</span>
            {name}
          </span>
          <ChevronRight size={15} />
        </button>
      ))}
      <h3>Communication</h3>
      <p className="rounded-xl border border-line bg-canvas p-4 leading-relaxed">{event.message}</p>
    </>
  );
}

const AgentChat = lazy(() => import("./AgentChat"));

export function Inspector(props: InspectorProps) {
  const { selected, select, viewer, decisions, enter, expanded, maximize, back, tab, setTab } =
    props;
  const gt = useGT();
  const historyRef = useRef<() => void>(null);
  const close = () => select(null);
  if ("event" in selected)
    return (
      <Panel title="Event details" {...{ close, back }}>
        <EventDetails event={selected.event} select={select} />
        <button className="primary mt-6" onClick={() => props.automate(selected.event)}>
          {gt`Automate this event`} <ArrowRight size={14} />
        </button>
      </Panel>
    );
  const { node } = selected;
  const cluster = node.members.length > 1;
  const agent = node.members[0]!;
  const parent = groupOf(agent.name);
  const status = nodeStatus(node, decisions);
  const list = connections(node);
  const chat = !cluster && tab === "Chat";
  const tools = !cluster && tab === "Tools";
  const pulls = openPulls(node, props.pulls);
  return (
    <Panel
      title={
        chat
          ? agent.name
          : cluster
            ? "Cluster details"
            : expanded
              ? "Permissions for " + agent.name
              : "Agent details"
      }
      {...{ close, back, expanded }}
      tools={tools}
      chat={chat}
      firstMessage={() => historyRef.current?.()}
      maximize={chat || tools ? maximize : undefined}
    >
      {!chat && (
        <div className={`flex shrink-0 items-center gap-3 ${tools ? "pt-5" : ""}`}>
          <Identity node={node} size={40} />
          <div className="mr-auto">
            <h2 className="text-base font-semibold tracking-tight">{node.name}</h2>
            <div className="muted mt-0.5 flex items-center gap-1.5 text-xs">
              <span
                className="size-1.5 rounded-full"
                style={{ background: statusColors[status] }}
              />
              {status}
              {!cluster && parent.members.length > 1 && (
                <button
                  className="flex items-center gap-1 hover:text-ink"
                  onClick={() => select({ node: parent })}
                >
                  · {parent.name}
                  <ArrowRight size={12} />
                </button>
              )}
            </div>
          </div>
          {!cluster && (
            <div className="flex items-center gap-2">
              <Avatar person={agent.owner} />
              <div className="text-xs">
                <span className="muted block text-[11px]">Owner</span>
                {agent.owner}
              </div>
            </div>
          )}
        </div>
      )}
      {cluster ? (
        <>
          <button className="chip mt-5" onClick={() => enter(node)}>
            <Maximize2 size={14} /> Explore cluster
          </button>
          <h3>Agents · {node.members.length}</h3>
          {node.members.map((member) => (
            <AgentRow
              key={member.name}
              agent={member}
              viewer={viewer}
              decisions={decisions}
              open={() => select({ node: nodeFor(member.name) })}
            />
          ))}
        </>
      ) : (
        !expanded && (
          <div className={`flex shrink-0 gap-4 ${chat ? "px-5" : "mt-3"}`}>
            {["Tools", "Chat", "Connections"].map((item) => (
              <button
                key={item}
                className="tab"
                aria-pressed={item === tab}
                onClick={() => setTab(item)}
              >
                {item}
              </button>
            ))}
          </div>
        )
      )}
      {expanded && tools && <hr className="mt-5 border-line" />}
      {chat && (
        <Suspense
          fallback={
            <div role="status" className="m-auto text-sm text-muted">{gt`Loading the thread…`}</div>
          }
        >
          <AgentChat key={viewer} historyRef={historyRef} {...props} agent={agent} />
        </Suspense>
      )}
      {tools && (
        <ToolAccess
          agent={agent}
          allowed={granted(agent, props.access)}
          change={(ids) => props.changeAccess(agent.name, ids)}
          expanded={expanded}
        />
      )}
      {(cluster || tab === "Connections") && (
        <>
          <h3>External services</h3>
          <div className="flex flex-wrap gap-2">
            {integrations(node, props.access)
              .filter((tool) => tool !== "Agents")
              .map((tool) => (
                <button key={tool} className="chip text-xs" onClick={() => props.openService(tool)}>
                  <IntegrationIcon name={tool} />
                  {tool}
                  <ArrowRight size={12} />
                </button>
              ))}
          </div>
          {pulls.length > 0 && (
            <>
              <h3>Open PRs · {pulls.length}</h3>
              <PullList openPull={props.openPull} pulls={pulls} />
            </>
          )}
          <h3>Connections · {list.length}</h3>
          {list.map((event) => (
            <EventRow key={event.from + event.to} event={event} open={() => select({ event })} />
          ))}
        </>
      )}
    </Panel>
  );
}

export function Directory({
  activity,
  access,
  openPull,
  mode,
  pull,
  back,
  query,
  setQuery,
  viewer,
  decisions,
  select,
  close,
}: {
  pull: PullRequest | undefined;
  activity: Activity;
  mode: "Agents" | "Events" | "Search" | "Open PRs";
  back: () => void;
  query: string;
  setQuery: (query: string) => void;
  close: () => void;
} & Pick<InspectorProps, "viewer" | "decisions" | "select" | "openPull" | "access">) {
  const gt = useGT();
  const matches = (value: string) => value.toLowerCase().includes(query.toLowerCase().trim());
  if (pull) {
    return (
      <Panel title={"Pull request #" + pull.number} back={back} close={close}>
        <PullDetails
          run={activity.lookup(pull.number)}
          pr={pull}
          openChat={(name) => select({ node: nodeFor(name) }, "Chat")}
        />
      </Panel>
    );
  }
  const isPullList = mode === "Open PRs";
  const search = (
    <input
      autoFocus={!isPullList}
      type="search"
      value={query}
      onChange={(e) => setQuery(e.target.value)}
      className="shrink-0 rounded-lg border border-line bg-canvas px-3 py-2.5"
      aria-label={isPullList ? "Search pull requests" : "Search"}
      placeholder={
        isPullList
          ? "Search by title, number, repo or agent…"
          : "Search agents, tools, PRs or events…"
      }
    />
  );
  if (isPullList) {
    const matchPull = (pr: PullRequest) =>
      matches(
        [
          `#${pr.number}`,
          pr.title,
          pr.repo,
          pr.status,
          pr.branch,
          ...pr.agents,
          ...pr.files.map((file) => file.path),
        ].join(" "),
      );
    const pulls = activity.open.filter(matchPull).reverse();
    const merged = activity.merged.filter(matchPull);
    return (
      <Panel title="Pull requests" back={back} close={close}>
        {search}
        <h3>{pulls.length} open</h3>
        {pulls.length > 0 ? (
          <PullList pulls={pulls} openPull={openPull} />
        ) : merged.length ? null : (
          <p className="muted break-words">No open pull requests match “{query}”</p>
        )}
        {merged.length > 0 && (
          <>
            <h3>
              {gt`Recently merged`} · {merged.length}
            </h3>
            <PullList pulls={merged} openPull={openPull} />
          </>
        )}
      </Panel>
    );
  }
  const results =
    mode === "Events"
      ? []
      : agents.filter((agent) =>
          matches(
            [
              agent.name,
              agent.model,
              agent.owner,
              ...granted(agent, access).map((id) => {
                const { tool, action, resource } = permissions[id];
                return [tool, action, resource].join(" ");
              }),
              ...openPulls(nodeFor(agent.name), activity.open).map(
                (pr) => "#" + pr.number + " " + pr.title,
              ),
              groupOf(agent.name).name,
            ].join(" "),
          ),
        );
  const flows =
    mode === "Agents" ? [] : events.filter((event) => matches(Object.values(event).join(" ")));
  return (
    <Panel title={mode} back={back} close={close}>
      {search}
      {results.length > 0 && <h3>Agents · {results.length}</h3>}
      {results.map((agent) => (
        <AgentRow
          key={agent.name}
          agent={agent}
          viewer={viewer}
          decisions={decisions}
          open={() => select({ node: nodeFor(agent.name) })}
        />
      ))}
      {flows.length > 0 && <h3>Events · {flows.length}</h3>}
      {flows.map((event) => (
        <EventRow key={event.from + event.to} event={event} open={() => select({ event })} />
      ))}
      {!results.length && !flows.length && <p className="muted mt-5">No results for “{query}”</p>}
    </Panel>
  );
}
