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
  type Selection,
} from "./factory";
import { eventIcons, statusColors } from "./Map";
import { Identity, IntegrationIcon } from "./Identity";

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
      <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-[#e4e6eb] bg-[#f7f8fa]">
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
        <Hand size={15} className="text-amber-800" />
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

function Panel({
  title,
  back,
  close,
  children,
  expanded = false,
  maximize,
}: {
  title: string;
  back: () => void;
  close: () => void;
  children: ReactNode;
  expanded?: boolean;
  maximize?: (() => void) | undefined;
}) {
  return (
    <aside
      aria-label={title}
      className={`absolute inset-y-0 right-0 z-20 flex shrink-0 flex-col border-l border-[#e4e6eb] bg-white shadow-[-4px_0_20px_#14192206] ${expanded ? "w-full" : "w-[min(100%,410px)] min-[1440px]:relative"}`}
    >
      <div className="flex items-center gap-2 border-b border-[#e4e6eb] px-3 py-2.5">
        <button className="tool" aria-label="Back" onClick={back}>
          <ArrowLeft />
        </button>
        <h2 className="mr-auto font-medium text-[#343a45]">{title}</h2>
        {maximize && (
          <button
            className="tool"
            aria-label={expanded ? "Restore chat" : "Maximize chat"}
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
        className={`mx-auto flex min-h-0 w-full max-w-[800px] flex-1 flex-col px-5 ${maximize ? "" : "overflow-y-auto py-5"}`}
      >
        {children}
      </div>
    </aside>
  );
}

type ChatMessage = { id: number; author: Person; body: string; time: string };
export type Chats = Record<string, ChatMessage[]>;
type InspectorProps = {
  selected: Selection;
  back: () => void;
  expanded: boolean;
  maximize: () => void;
  tab: string;
  setTab: (tab: string) => void;
  draft: string;
  setDraft: (value: string) => void;
  select: (selection: Selection | null) => void;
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
        <Icon size={20} className="text-[#315bd8]" />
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
      <p className="rounded-xl border border-[#e4e6eb] bg-[#f7f8fa] p-4 leading-relaxed">
        {event.message}
      </p>
    </>
  );
}

function Decision({
  agent,
  viewer,
  decisions,
  decide,
}: { agent: Agent } & Pick<InspectorProps, "viewer" | "decisions" | "decide">) {
  if (!agent.request) return null;
  const mine = agent.request.person === viewer;
  const answer = decisions[agent.name];
  return (
    <div className="mt-4 rounded-xl border border-[#f6d79d] bg-[#fffaee] p-3">
      <div className="flex items-center gap-2 font-medium text-amber-800">
        <Hand size={14} />
        {answer ?? (mine ? "Needs you" : "Waiting on " + agent.request.person)}
      </div>
      <p className="mt-2 leading-relaxed">{agent.request.text}</p>
      {mine && (
        <div className="mt-3 flex items-center gap-2 text-xs">
          {answer ? (
            <button className="chip" onClick={() => decide(agent.name, null)}>
              Reopen
            </button>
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
  const incoming = events.find((event) => event.to === agent.name);
  const node = nodeFor(agent.name);
  useLayoutEffect(() => {
    if (thread.current && messages.length) thread.current.scrollTop = thread.current.scrollHeight;
  }, [messages.length]);

  return (
    <>
      <div
        ref={thread}
        role="log"
        aria-label="Conversation"
        className={`min-h-0 flex-1 space-y-6 overflow-y-auto py-5 leading-[1.65] text-[#3a414d] ${expanded ? "text-[15px] sm:py-9" : "text-sm"}`}
      >
        {incoming && (
          <button
            className="flex w-full items-start gap-3 text-left hover:text-[#161a20]"
            onClick={() => select({ event: incoming })}
          >
            <Identity node={nodeFor(incoming.from)} size={30} />
            <span className="flex-1">
              <span className="mb-1 flex items-center gap-2 text-[13px] font-semibold text-[#161a20]">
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
            <div className="mb-1 flex items-center gap-2 text-[13px] font-semibold text-[#161a20]">
              {agent.name}
              <span className="muted text-xs font-normal">{agent.model}</span>
            </div>
            <p>{agent.task}</p>
            <Decision {...{ agent, viewer, decisions, decide }} />
          </div>
        </div>
        {messages.map((message) => (
          <div key={message.id} className="flex items-start gap-3">
            <Avatar person={message.author} />
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex items-center gap-2 text-[13px] font-semibold text-[#161a20]">
                {team[message.author].name}
                <time className="muted text-xs font-normal">{message.time}</time>
              </div>
              <p className="break-words whitespace-pre-wrap">{message.body}</p>
            </div>
          </div>
        ))}
      </div>
      <form
        className="my-4 shrink-0 rounded-xl border border-[#dce0e5] bg-[#fff] p-3 shadow-sm focus-within:border-[#5374e0]"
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
          className="block max-h-[20dvh] min-h-12 w-full resize-none text-sm outline-none [field-sizing:content] placeholder:text-[#6b7581]"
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
            className="primary size-8 p-0 disabled:cursor-default disabled:bg-[#eef1f5] disabled:text-slate-400"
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
  const close = () => select(null);
  if ("event" in selected)
    return (
      <Panel title="Event details" {...{ close, back }}>
        <EventDetails event={selected.event} select={select} />
      </Panel>
    );
  const { node } = selected;
  const cluster = node.members.length > 1;
  const agent = node.members[0]!;
  const parent = groupOf(agent.name);
  const status = nodeStatus(node, decisions);
  const list = connections(node);
  const chat = !cluster && tab === "Chat";
  const pulls = openPulls(node);
  return (
    <Panel
      title={cluster ? "Cluster details" : expanded ? "Chat with " + agent.name : "Agent details"}
      {...{ close, back, expanded }}
      maximize={chat ? maximize : undefined}
    >
      <div className={`flex shrink-0 items-center gap-3 ${chat ? "pt-5" : ""}`}>
        <Identity node={node} size={40} />
        <div className="mr-auto">
          <h2 className="text-base font-semibold tracking-tight">{node.name}</h2>
          <div className="muted mt-0.5 flex items-center gap-1.5 text-xs">
            <span className="size-1.5 rounded-full" style={{ background: statusColors[status] }} />
            {status}
            {!cluster && parent.members.length > 1 && (
              <button
                className="flex items-center gap-1 hover:text-[#161a20]"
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
          <div className="mt-3 flex shrink-0 gap-4 border-b border-[#e4e6eb]">
            {["Chat", "Connections", "Tools"].map((item) => (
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
      {expanded && <hr className="mt-5 border-[#e4e6eb]" />}
      {chat && <Chat {...props} agent={agent} />}
      {!cluster && tab === "Tools" && (
        <>
          <h3>Provider</h3>
          {agent.model}
          <h3>Tool permissions</h3>
          {agent.tools.map((tool) => {
            const [name, permission] = tool.split(" · ");
            return (
              <div key={tool} className="flex items-center gap-2 border-b border-[#e4e6eb] py-3">
                <IntegrationIcon name={name!} />
                {name}
                <span className="muted ml-auto">{permission}</span>
              </div>
            );
          })}
        </>
      )}
      {(cluster || tab === "Connections") && (
        <>
          {pulls.length > 0 && (
            <>
              <h3>Open PRs · {pulls.length}</h3>
              <PullList select={select} pulls={pulls} />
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

function PullList({
  select,
  pulls,
  expanded = false,
}: {
  select: InspectorProps["select"];
  pulls: typeof pullRequests;
  expanded?: boolean;
}) {
  return pulls.map((pr) => (
    <details open={expanded} key={pr.number} className="border-b border-[#e4e6eb] py-3">
      <summary className="cursor-pointer text-sm font-medium">
        <span style={{ color: pr.color }} className="mr-2 font-mono text-xs">
          #{pr.number}
        </span>
        {pr.title}
        <span className="muted mt-1.5 flex items-center gap-2 text-xs">
          <IntegrationIcon name="GitHub" />
          {pr.repo} · {pr.status} · {pr.agents.length} agents
        </span>
      </summary>
      {pr.agents.map((name) => (
        <button key={name} className="row" onClick={() => select({ node: nodeFor(name) })}>
          <Identity node={nodeFor(name)} size={24} />
          {name}
          {groupOf(name).name !== name && (
            <span className="muted text-xs">{groupOf(name).name}</span>
          )}
          <ChevronRight size={14} className="ml-auto" />
        </button>
      ))}
    </details>
  ));
}

export function Directory({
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
  pull: (typeof pullRequests)[number] | undefined;
  mode: "Agents" | "Events" | "Search" | "Open PRs";
  back: () => void;
  query: string;
  setQuery: (query: string) => void;
  close: () => void;
} & Pick<InspectorProps, "viewer" | "decisions" | "select">) {
  if (mode === "Open PRs")
    return (
      <Panel title={mode} back={back} close={close}>
        <PullList select={select} pulls={pull ? [pull] : pullRequests} expanded={!!pull} />
      </Panel>
    );
  const matches = (value: string) => value.toLowerCase().includes(query.toLowerCase().trim());
  const results =
    mode === "Events"
      ? []
      : agents.filter((agent) =>
          matches(
            [
              agent.name,
              agent.model,
              agent.owner,
              ...agent.tools,
              ...openPulls(nodeFor(agent.name)).map((pr) => "#" + pr.number + " " + pr.title),
              groupOf(agent.name).name,
            ].join(" "),
          ),
        );
  const flows =
    mode === "Agents" ? [] : events.filter((event) => matches(Object.values(event).join(" ")));
  return (
    <Panel title={mode} back={back} close={close}>
      <input
        autoFocus
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="shrink-0 rounded-lg border border-[#dce0e5] bg-[#f7f8fa] px-3 py-2.5"
        aria-label="Search"
        placeholder="Search agents, tools, PRs or events…"
      />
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
