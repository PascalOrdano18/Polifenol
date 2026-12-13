import { useGT } from "gt-react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronRight,
  Hand,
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
  pullRequests,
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
import { PullDetails, PullList } from "./PullRequests";
import { eventIcons, statusColors } from "./Map";
import { Identity, IntegrationIcon } from "./Identity";
import { ToolAccess } from "./ToolAccess";
import { granted, permissions, type Provider, type Access, type PermissionId } from "./permissions";

export function Avatar({ person }: { person: Person }) {
  const { color, photo } = team[person];
  return photo ? (
    <img src={photo} className="size-7 rounded-full object-cover" alt={person} />
  ) : (
    <span
      className="grid size-7 place-items-center rounded-full text-xs font-semibold text-[#123a35]"
      style={{ background: color }}
    >
      PO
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
  maximize,
}: {
  title: string;
  back: () => void;
  close: () => void;
  children: ReactNode;
  expanded?: boolean;
  tools?: boolean;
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
        className={`mx-auto flex min-h-0 w-full ${tools ? "access-panel max-w-[1200px]" : "max-w-[800px]"} flex-1 flex-col px-5 ${maximize ? "" : "overflow-y-auto py-5"}`}
      >
        {children}
      </div>
    </aside>
  );
}

type ChatMessage = { id: number; author: Person; body: string; time: string };
export type Chats = Record<string, ChatMessage[]>;
type InspectorProps = {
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
  send: (agent: string, message: ChatMessage) => void;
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

function Decision({
  agent,
  viewer,
  decisions,
  decide,
  select,
}: { agent: Agent } & Pick<InspectorProps, "viewer" | "decisions" | "decide" | "select">) {
  const gt = useGT();
  if (!agent.request) return null;
  const mine = agent.request.person === viewer;
  const answer = decisions[agent.name];
  const next =
    answer && agents.find((other) => other.request?.person === viewer && !decisions[other.name]);
  return (
    <div className="mt-4 rounded-xl border border-warning/40 bg-notice p-3">
      <div className="flex items-center gap-2 font-medium text-warning">
        <Hand size={14} />
        {answer ?? (mine ? "Needs you" : "Waiting on " + agent.request.person)}
      </div>
      <p className="mt-2 leading-relaxed">{agent.request.text}</p>
      {mine && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          {answer ? (
            <>
              <button className="chip" onClick={() => decide(agent.name, null)}>
                Reopen
              </button>
              {next && (
                <button
                  className="primary"
                  onClick={() => select({ node: nodeFor(next.name) }, "Chat")}
                >
                  {gt`Review next`} <ArrowRight size={13} />
                </button>
              )}
            </>
          ) : (
            <>
              <button className="primary" onClick={() => decide(agent.name, "Approved")}>
                <Check size={13} /> Approve
              </button>
              <button className="chip" onClick={() => decide(agent.name, "Changes requested")}>
                Request changes
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Chat({
  agent,
  viewer,
  chats,
  draft,
  setDraft,
  send,
  decide,
  decisions,
  select,
  expanded,
}: {
  agent: Agent;
} & Pick<
  InspectorProps,
  | "viewer"
  | "chats"
  | "draft"
  | "setDraft"
  | "send"
  | "decide"
  | "decisions"
  | "select"
  | "expanded"
>) {
  const messages = chats[agent.name] ?? [];
  const thread = useRef<HTMLDivElement>(null);
  const initialMessages = useRef(messages.length);
  const incoming = !agent.request && events.find((event) => event.to === agent.name);
  const node = nodeFor(agent.name);
  useLayoutEffect(() => {
    if (thread.current && (!agent.request || messages.length > initialMessages.current)) {
      thread.current.scrollTop = thread.current.scrollHeight;
    }
  }, [messages.length, agent.request]);

  return (
    <>
      <div
        ref={thread}
        role="log"
        aria-label="Conversation"
        className={`min-h-0 flex-1 space-y-6 overflow-y-auto py-5 leading-[1.65] text-ink ${expanded ? "text-[15px] sm:py-9" : "text-sm"}`}
      >
        {incoming && (
          <button
            className="flex w-full items-start gap-3 text-left hover:text-ink"
            onClick={() => select({ event: incoming })}
          >
            <Identity node={nodeFor(incoming.from)} size={30} />
            <span className="flex-1">
              <span className="mb-1 flex items-center gap-2 text-[13px] font-semibold text-ink">
                {incoming.from}
                <span className="muted text-xs font-normal">{incoming.kind}</span>
                <ChevronRight size={13} className="muted" />
              </span>
              {incoming.message}
            </span>
          </button>
        )}
        <div className="flex items-start gap-3">
          <Identity node={node} size={30} />
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center gap-2 text-[13px] font-semibold text-ink">
              {agent.name}
              <span className="muted text-xs font-normal">{agent.model}</span>
            </div>
            <p>{agent.task}</p>
          </div>
        </div>
        <Decision {...{ agent, viewer, decisions, decide, select }} />
        {messages.map((message) => (
          <div key={message.id} className="flex items-start gap-3">
            <Avatar person={message.author} />
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex items-center gap-2 text-[13px] font-semibold text-ink">
                {team[message.author].name}
                <time className="muted text-xs font-normal">{message.time}</time>
              </div>
              <p className="break-words whitespace-pre-wrap">{message.body}</p>
            </div>
          </div>
        ))}
      </div>
      <form
        className="my-4 shrink-0 rounded-xl border border-line bg-panel p-3 shadow-sm focus-within:border-[#5374e0]"
        onSubmit={(event) => {
          event.preventDefault();
          const body = draft.trim();
          if (!body) return;
          send(agent.name, {
            id: messages.length + 1,
            body,
            author: viewer,
            time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          });
          setDraft("");
        }}
      >
        <textarea
          className="block max-h-[20dvh] min-h-12 w-full resize-none text-sm outline-none [field-sizing:content] placeholder:text-muted"
          rows={2}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          aria-label="Message"
          placeholder={"Message " + agent.name + "…"}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className="mt-1 flex items-center gap-2">
          <span className="muted mr-auto text-xs">Shift + Enter for a new line</span>
          <button
            aria-label="Send message"
            disabled={!draft.trim()}
            className="primary size-8 p-0 disabled:cursor-default disabled:bg-hover disabled:text-slate-400"
          >
            <ArrowUp size={17} />
          </button>
        </div>
      </form>
    </>
  );
}

export function Inspector(props: InspectorProps) {
  const { selected, select, viewer, decisions, enter, expanded, maximize, back, tab, setTab } =
    props;
  const gt = useGT();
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
  const pulls = openPulls(node);
  return (
    <Panel
      title={
        cluster
          ? "Cluster details"
          : expanded
            ? (tools ? "Permissions for " : "Chat with ") + agent.name
            : "Agent details"
      }
      {...{ close, back, expanded }}
      tools={tools}
      maximize={chat || tools ? maximize : undefined}
    >
      <div className={`flex shrink-0 items-center gap-3 ${chat || tools ? "pt-5" : ""}`}>
        <Identity node={node} size={40} />
        <div className="mr-auto">
          <h2 className="text-base font-semibold tracking-tight">{node.name}</h2>
          <div className="muted mt-0.5 flex items-center gap-1.5 text-xs">
            <span className="size-1.5 rounded-full" style={{ background: statusColors[status] }} />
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
          <div className="mt-3 flex shrink-0 gap-4 border-b border-line">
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
      {expanded && <hr className="mt-5 border-line" />}
      {chat && <Chat {...props} agent={agent} />}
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
  mode: "Agents" | "Events" | "Search" | "Open PRs";
  back: () => void;
  query: string;
  setQuery: (query: string) => void;
  close: () => void;
} & Pick<InspectorProps, "viewer" | "decisions" | "select" | "openPull" | "access">) {
  const matches = (value: string) => value.toLowerCase().includes(query.toLowerCase().trim());
  if (pull) {
    return (
      <Panel title={"Pull request #" + pull.number} back={back} close={close}>
        <PullDetails pr={pull} openChat={(name) => select({ node: nodeFor(name) }, "Chat")} />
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
    const pulls = pullRequests
      .filter((pr) =>
        matches([`#${pr.number}`, pr.title, pr.repo, pr.status, pr.branch, ...pr.agents].join(" ")),
      )
      .reverse();
    return (
      <Panel title="Pull requests" back={back} close={close}>
        {search}
        <h3>{pulls.length} open</h3>
        {pulls.length > 0 ? (
          <PullList pulls={pulls} openPull={openPull} />
        ) : (
          <p className="muted break-words">No open pull requests match “{query}”</p>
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
              ...openPulls(nodeFor(agent.name)).map((pr) => "#" + pr.number + " " + pr.title),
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
