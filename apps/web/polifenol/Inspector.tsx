import { useState, type ReactNode } from "react";
import { ArrowRight, ArrowUp, Check, ChevronRight, Hand, Maximize2, X } from "lucide-react";
import {
  agents,
  connections,
  events,
  groupOf,
  nodeFor,
  nodeStatus,
  pending,
  team,
  type Agent,
  type Decisions,
  type Flow,
  type Node,
  type Person,
  type Selection,
} from "./factory";
import { eventIcons, statusColors } from "./Map";
import { Orb } from "./Orb";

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

export function EventRow({ event, open }: { event: Flow; open: () => void }) {
  const Icon = eventIcons[event.kind];
  return (
    <button className="row" onClick={open}>
      <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/5">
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

export function AgentRow({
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
      <Orb node={node} size={35} />
      <span className="min-w-0 flex-1">
        {agent.name}
        <span className="muted mt-0.5 block text-xs">
          {agent.owner} · {agent.model}
        </span>
      </span>
      {pending(node, decisions, viewer).length > 0 ? (
        <Hand size={15} className="text-amber-300" />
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
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  return (
    <aside
      aria-label={title}
      className="absolute inset-y-0 right-0 z-20 flex w-[min(100%,370px)] shrink-0 flex-col border-l border-white/10 bg-[#111419] shadow-xl xl:relative"
    >
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <button className="tool" aria-label="Close panel" onClick={close}>
          <X />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-5">{children}</div>
    </aside>
  );
}

type ChatMessage = { id: number; author: Person; body: string };
export type Chats = Record<string, ChatMessage[]>;
type InspectorProps = {
  selected: Selection;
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
        <Icon size={20} className="text-[#86efce]" />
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
          <Orb node={nodeFor(name)} size={36} />
          <span className="flex-1">
            <span className="muted block text-xs">{index === 0 ? "Source" : "Destination"}</span>
            {name}
          </span>
          <ChevronRight size={15} />
        </button>
      ))}
      <h3>Communication</h3>
      <p className="rounded-xl border border-white/10 bg-white/5 p-4 leading-relaxed">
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
    <div className="mt-4 rounded-xl border border-[#6a502e] bg-[#2a2218] p-3">
      <div className="flex items-center gap-2 font-medium text-amber-300">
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
  messages,
  viewer,
  send,
}: { agent: Agent; messages: ChatMessage[] } & Pick<InspectorProps, "viewer" | "send">) {
  return (
    <>
      <div className="mt-4 flex-1 space-y-4">
        <p className="muted text-xs">
          {agent.name} · {agent.model}
        </p>
        <p className="leading-relaxed">{agent.task}</p>
        {messages.map((message) => (
          <div className="rounded-xl bg-white/5 p-3" key={message.id}>
            <span className="mb-1 block text-xs text-emerald-200">{message.author}</span>
            <p className="break-words whitespace-pre-wrap">{message.body}</p>
          </div>
        ))}
      </div>
      <form
        className="mt-5 flex items-center gap-2 rounded-xl border border-white/15 bg-[#191c23] p-2 focus-within:border-emerald-200/60"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const body = String(new FormData(form).get("body")).trim();
          if (!body) return;
          send(agent.name, { id: messages.length + 1, body, author: viewer });
          form.reset();
          requestAnimationFrame(() => form.scrollIntoView({ block: "nearest" }));
        }}
      >
        <input
          className="min-w-0 flex-1 px-1.5 outline-none"
          name="body"
          autoComplete="off"
          aria-label="Message"
          placeholder={"Message " + agent.name + "…"}
        />
        <button className="primary" aria-label="Send message">
          <ArrowUp size={15} />
        </button>
      </form>
    </>
  );
}

export function Inspector({
  selected,
  select,
  enter,
  viewer,
  decisions,
  decide,
  chats,
  send,
}: InspectorProps) {
  const [tab, setTab] = useState("Chat");
  const close = () => select(null);
  if ("event" in selected)
    return (
      <Panel title="Event details" close={close}>
        <EventDetails event={selected.event} select={select} />
      </Panel>
    );
  const { node } = selected;
  const cluster = node.members.length > 1;
  const agent = node.members[0]!;
  const parent = groupOf(agent.name);
  const status = nodeStatus(node, decisions);
  const list = connections(node);
  const showAgent = (name: string) => select({ node: nodeFor(name) });
  return (
    <Panel title={cluster ? "Cluster details" : "Agent details"} close={close}>
      <div className="flex items-center gap-4">
        <Orb node={node} size={54} />
        <div>
          <h2 className="text-lg font-semibold tracking-tight">{node.name}</h2>
          <p
            className="mt-1 flex items-center gap-2 text-xs"
            style={{ color: statusColors[status] }}
          >
            <span className="size-1.5 rounded-full bg-current" />
            {status}
          </p>
        </div>
      </div>
      {cluster ? (
        <>
          <button className="primary mt-5" onClick={() => enter(node)}>
            <Maximize2 size={14} /> Explore cluster
          </button>
          <h3>Agents · {node.members.length}</h3>
          {node.members.map((member) => (
            <AgentRow
              key={member.name}
              agent={member}
              open={() => showAgent(member.name)}
              viewer={viewer}
              decisions={decisions}
            />
          ))}
          <h3>Connections · {list.length}</h3>
        </>
      ) : (
        <>
          <div className="mt-5 flex items-center gap-2">
            <span className="muted mr-auto">Owner</span>
            <Avatar person={agent.owner} />
            {team[agent.owner].name}
          </div>
          {parent.members.length > 1 && (
            <button
              className="mt-3 flex items-center gap-2"
              onClick={() => select({ node: parent })}
            >
              <span className="muted mr-auto">Cluster</span>
              {parent.name}
              <ArrowRight size={13} />
            </button>
          )}
          <Decision agent={agent} viewer={viewer} decisions={decisions} decide={decide} />
          <div className="mt-4 flex gap-5 border-b border-white/10">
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
          {tab === "Chat" && (
            <Chat agent={agent} viewer={viewer} messages={chats[agent.name] ?? []} send={send} />
          )}
          {tab === "Tools" && (
            <>
              <h3>Provider</h3>
              {agent.model}
              <h3>Tool permissions</h3>
              {agent.tools.map((tool) => (
                <div key={tool} className="flex justify-between border-b border-white/10 py-3">
                  {tool.split(" · ")[0]}
                  <span className="muted">{tool.split(" · ")[1]}</span>
                </div>
              ))}
            </>
          )}
        </>
      )}
      {(cluster || tab === "Connections") &&
        list.map((event) => (
          <EventRow key={event.from + event.to} event={event} open={() => select({ event })} />
        ))}
    </Panel>
  );
}

export function Directory({
  mode,
  viewer,
  decisions,
  select,
  close,
}: { mode: "Agents" | "Events" | "Search"; close: () => void } & Pick<
  InspectorProps,
  "viewer" | "decisions" | "select"
>) {
  const [query, setQuery] = useState("");
  const matches = (value: string) => value.toLowerCase().includes(query.toLowerCase().trim());
  const results =
    mode === "Events"
      ? []
      : agents.filter((agent) =>
          matches([agent.name, agent.model, agent.owner, groupOf(agent.name).name].join(" ")),
        );
  const flows =
    mode === "Agents" ? [] : events.filter((event) => matches(Object.values(event).join(" ")));
  return (
    <Panel title={mode} close={close}>
      <input
        autoFocus
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="shrink-0 rounded-lg border border-white/15 bg-white/5 px-3 py-2.5"
        aria-label="Search"
        placeholder="Search by name, owner or event…"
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
