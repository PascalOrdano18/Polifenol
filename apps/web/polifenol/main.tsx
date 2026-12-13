import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  Bot,
  Check,
  ChevronDown,
  Hand,
  Layers,
  Network,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import {
  type Decisions,
  type Node,
  type Person,
  type Selection,
  eventKinds,
  factory,
  pending,
  people,
  pullRequests,
  team,
} from "./factory";
import { FactoryMap, type Filters } from "./Map";
import { IntegrationIcon } from "./Identity";
import { PullRequestGlyph } from "../src/components/pullRequest/pullRequestIcons";
import { Avatar, type Chats, Directory, Inspector } from "./Inspector";
import "@fontsource-variable/inter";
import "./theme.css";

const desktop = location.protocol === "t3code-dev:" || location.protocol === "t3code:";
const views = { Graph: Network, Agents: Bot, Events: Activity };
const defaults: Filters = {
  mine: false,
  kind: null,
  integration: null,
  cursors: true,
  labels: true,
};

function Brand() {
  return (
    <span className="flex items-center gap-2 text-[17px] font-semibold tracking-[-.04em]">
      <svg
        width="30"
        height="30"
        viewBox="-16 -16 32 32"
        fill="none"
        stroke="#84f5cf"
        strokeWidth="2.7"
        aria-hidden
      >
        {[0, 60, 120].map((angle) => (
          <ellipse key={angle} rx="6.2" ry="13.6" transform={`rotate(${angle})`} />
        ))}
      </svg>
      <span className="hidden sm:block">Polifenol</span>
    </span>
  );
}

type Page = {
  directory: "Agents" | "Events" | "Search" | "Open PRs" | null;
  selected: Selection | null;
  tab: string;
  query: string;
  expanded: boolean;
};
const home: Page = { directory: null, selected: null, tab: "Chat", query: "", expanded: false };

function App() {
  useEffect(() => {
    document.title = "Polifenol · Flode Labs";
  }, []);
  const [viewer, setViewer] = useState<Person>("Pascal");
  const [history, setHistory] = useState<Page[]>([]);
  const page = history.at(-1) ?? home;
  const { directory, selected, expanded } = page;
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draftKey = viewer + "/" + (selected && "node" in selected ? selected.node.name : "");
  const [scope, setScope] = useState<Node | null>(null);
  const [filters, setFilters] = useState(defaults);
  const [popup, setPopup] = useState<"team" | "filters" | "scope" | null>(null);
  const [chats, setChats] = useState<Chats>({});
  const [decisions, setDecisions] = useState<Decisions>({});
  const [reset, setReset] = useState(0);
  const [layouts, setLayouts] = useState<Record<string, Record<string, { x: number; y: number }>>>(
    {},
  );
  const layoutKey = scope?.name ?? "organization";
  const count = factory.flatMap((node) => pending(node, decisions, viewer)).length;

  function back() {
    setHistory((current) => current.slice(0, -1));
  }
  function updatePage(change: Partial<Page>) {
    setHistory((current) => [...current.slice(0, -1), { ...page, ...change }]);
  }
  function select(value: Selection | null) {
    setHistory((current) => (value ? [...current, { ...home, selected: value }] : []));
    setPopup(null);
  }
  function enter(node: Node | null) {
    setScope(node);
    setReset((current) => current + 1);
    select(null);
  }
  function show(next: typeof directory) {
    if (next === directory) back();
    else setHistory((current) => [...current, { ...home, directory: next }]);
    setPopup(null);
  }
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        show("Search");
      }
      if (e.key === "Escape") {
        if (popup) setPopup(null);
        else if (selected || directory) back();
        else enter(null);
      }
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });
  const activeFilter = filters.integration || filters.kind || !filters.cursors || !filters.labels;

  return (
    <div
      className="flex h-dvh flex-col overflow-hidden"
      onPointerDown={(e) => {
        if (!(e.target as Element).closest("[data-menu]")) setPopup(null);
      }}
    >
      <header
        data-platform={
          desktop ? (navigator.platform.startsWith("Mac") ? "mac" : "desktop") : undefined
        }
        className="relative z-30 flex h-[62px] shrink-0 items-center justify-between border-b border-[#26292f] bg-[#101217] px-4 sm:px-6"
      >
        <div className="flex items-center gap-4">
          <button onClick={() => enter(null)} aria-label="Polifenol home">
            <Brand />
          </button>
          <span className="hidden text-lg text-white/20 lg:block">/</span>
          <div data-menu className="relative hidden lg:block">
            <button
              className="flex items-center gap-2 font-medium text-[#d3d8e1]"
              onClick={() => setPopup(popup === "scope" ? null : "scope")}
            >
              Flode Labs <ChevronDown size={14} className="muted" />
            </button>
            {popup === "scope" && (
              <div className="menu left-0">
                <button className="row" onClick={() => enter(null)}>
                  <Network size={15} /> Organization
                </button>
                {factory
                  .filter((node) => node.members.length > 1)
                  .map((node) => (
                    <button className="row" key={node.name} onClick={() => enter(node)}>
                      <Layers size={15} style={{ color: node.color }} />
                      {node.name}
                    </button>
                  ))}
              </div>
            )}
          </div>
        </div>
        <nav className="flex h-full gap-2 sm:absolute sm:left-1/2 sm:-translate-x-1/2 sm:gap-7">
          {Object.entries(views).map(([name, Icon]) => (
            <button
              key={name}
              className="tab"
              aria-label={name}
              aria-pressed={(directory ?? "Graph") === name}
              onClick={() =>
                name === "Graph" ? enter(null) : show(name === "Agents" ? "Agents" : "Events")
              }
            >
              <Icon size={16} />
              <span className="hidden min-[460px]:block">{name}</span>
            </button>
          ))}
        </nav>
        <div className="flex items-center gap-3 md:gap-5">
          <button
            className="flex items-center gap-2 text-[#b4bac6] hover:text-white"
            aria-label="Search agents and events"
            onClick={() => show("Search")}
          >
            <Search size={17} />
            <kbd className="hidden rounded border border-white/10 px-1.5 py-0.5 font-sans text-[11px] xl:block">
              ⌘ K
            </kbd>
          </button>
          <div data-menu className="relative">
            <button
              className="flex items-center gap-3"
              aria-label="Switch perspective"
              onClick={() => setPopup(popup === "team" ? null : "team")}
            >
              <span className="hidden -space-x-1.5 md:flex">
                {people
                  .filter((person) => person !== viewer)
                  .map((person) => (
                    <span className="rounded-full ring-2 ring-[#101217]" key={person}>
                      <Avatar person={person} />
                    </span>
                  ))}
              </span>
              <span className="hidden h-5 w-px bg-white/10 md:block" />
              <span className="relative">
                <Avatar person={viewer} />
                <i className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-[#101217] bg-emerald-300" />
              </span>
              <ChevronDown size={13} className="muted hidden md:block" />
            </button>
            {popup === "team" && (
              <div className="menu right-0">
                <h3>View as · Demo</h3>
                {people.map((person) => (
                  <button
                    key={person}
                    className="row"
                    onClick={() => {
                      setViewer(person);
                      setPopup(null);
                      setFilters({ ...filters, mine: false });
                    }}
                  >
                    <Avatar person={person} />
                    {team[person].name}
                    {viewer === person && <Check size={15} className="ml-auto text-emerald-300" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>
      <main className="relative flex min-h-0 flex-1">
        <section inert={expanded} className="relative flex min-w-0 flex-1" aria-label="Agent graph">
          <FactoryMap
            key={reset}
            offsets={layouts[layoutKey] ?? {}}
            move={(name, delta) =>
              setLayouts((current) => {
                const offsets = current[layoutKey];
                const point = offsets?.[name] ?? { x: 0, y: 0 };
                return {
                  ...current,
                  [layoutKey]: {
                    ...current[layoutKey],
                    [name]: { x: point.x + delta.x, y: point.y + delta.y },
                  },
                };
              })
            }
            resetLayout={() => setLayouts((current) => ({ ...current, [layoutKey]: {} }))}
            {...{ viewer, decisions, selected, select, scope, enter, filters }}
          />
          {!scope && (
            <div className="floating absolute top-5 left-2 flex items-center gap-0.5 p-1 text-xs font-medium sm:left-5">
              <button
                className="segment"
                aria-pressed={!filters.mine}
                onClick={() => setFilters({ ...filters, mine: false })}
              >
                Everyone
              </button>
              <button
                className="segment"
                aria-pressed={filters.mine}
                onClick={() => setFilters({ ...filters, mine: true })}
              >
                <Hand size={14} /> Needs you{" "}
                <span className="rounded bg-[#4b351e] px-1.5 text-[11px] leading-[18px] text-[#ffbf65]">
                  {count}
                </span>
              </button>
            </div>
          )}
          <div data-menu className="absolute top-5 right-2 flex gap-1 sm:right-5 sm:gap-2">
            {!scope && (
              <button
                aria-label="Open pull requests"
                className="floating flex h-10 items-center gap-2 px-2.5 text-xs font-medium hover:brightness-125"
                onClick={() => show("Open PRs")}
              >
                <PullRequestGlyph.pullRequest size={15} className="text-[#68d7ac]" />
                {pullRequests.length}
                <span className="hidden sm:inline">open PRs</span>
              </button>
            )}
            <button
              className="floating flex h-10 items-center gap-2 px-3 text-xs font-medium"
              aria-label="Filters"
              onClick={() => setPopup(popup === "filters" ? null : "filters")}
            >
              <SlidersHorizontal size={15} />
              <span className="hidden sm:block">Filters</span>
              {activeFilter && <span className="size-1.5 rounded-full bg-emerald-300" />}
            </button>
            {popup === "filters" && (
              <div className="menu right-0">
                <h3>Highlight integrations</h3>
                {([null, "Slack", "GitHub"] as const).map((integration) => (
                  <button
                    key={integration ?? "all"}
                    className="row"
                    onClick={() => setFilters({ ...filters, integration })}
                  >
                    {integration && <IntegrationIcon name={integration} />}
                    {integration ?? "All integrations"}
                    {filters.integration === integration && <Check size={14} className="ml-auto" />}
                  </button>
                ))}
                <h3>Highlight events</h3>
                {[null, ...eventKinds].map((kind) => (
                  <button
                    className="row"
                    key={kind ?? "All"}
                    onClick={() => setFilters({ ...filters, kind })}
                  >
                    {kind ?? "All events"}
                    {kind === filters.kind && <Check size={14} className="ml-auto" />}
                  </button>
                ))}
                <h3>Display</h3>
                {(["cursors", "labels"] as const).map((key) => (
                  <label className="row cursor-pointer" key={key}>
                    <input
                      type="checkbox"
                      checked={filters[key]}
                      onChange={() => setFilters({ ...filters, [key]: !filters[key] })}
                    />
                    {key === "cursors" ? "Team cursors" : "Event labels"}
                  </label>
                ))}
              </div>
            )}
          </div>
        </section>
        {directory && (
          <Directory
            key={directory}
            mode={directory}
            back={back}
            query={page.query}
            setQuery={(query) => updatePage({ query })}
            close={() => select(null)}
            {...{ viewer, decisions, select }}
          />
        )}
        {selected && (
          <Inspector
            key={"event" in selected ? selected.event.trigger : selected.node.name}
            {...{ selected, select, viewer, decisions, enter, chats, back, expanded }}
            tab={page.tab}
            setTab={(tab) => updatePage({ tab })}
            maximize={() => setHistory((current) => [...current, { ...page, expanded: true }])}
            draft={drafts[draftKey] ?? ""}
            setDraft={(draft) => setDrafts((current) => ({ ...current, [draftKey]: draft }))}
            send={(name, message) =>
              setChats((current) => ({ ...current, [name]: [...(current[name] ?? []), message] }))
            }
            decide={(name, decision) => {
              const next = { ...decisions };
              if (decision) next[name] = decision;
              else delete next[name];
              setDecisions(next);
              if (!factory.some((node) => pending(node, next, viewer).length))
                setFilters({ ...filters, mine: false });
            }}
          />
        )}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
