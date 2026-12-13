import { useEffect, useRef, useState } from "react";
import { GTProvider, useGT } from "gt-react";
import { initializeI18n } from "../src/i18n/initializeI18n";
import { resolveWebLocaleSelection } from "../src/i18n/locales";
import { newSessionUrl } from "../src/polifenolSession";
import { isHostedStaticApp } from "../src/hostedPairing";
import { createRoot } from "react-dom/client";
import {
  Activity,
  Bot,
  Check,
  ChevronDown,
  Hand,
  Layers,
  Network,
  Plus,
  Unplug,
  Sun,
  Moon,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import {
  type Decisions,
  type Node,
  type Person,
  type PullRequest,
  type Selection,
  eventKinds,
  factory,
  nodeFor,
  pending,
  people,
  pullRequests,
  team,
} from "./factory";
import { providerNames, type Access, type Provider, type PermissionId } from "./permissions";
import { Connections } from "./Connections";
import { demoSource, useLiveSource } from "./live";
import { FactoryMap, initialView, type Filters } from "./Map";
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
  cursors: false,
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
        stroke="var(--color-accent)"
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
  service?: Provider;
  pull?: PullRequest;
  directory: "Agents" | "Events" | "Search" | "Open PRs" | null;
  selected: Selection | null;
  tab: string;
  query: string;
  expanded: boolean;
};
const home: Page = { directory: null, selected: null, tab: "Chat", query: "", expanded: false };

type GraphSnapshot = {
  viewer: Person;
  scope: Node | null;
  filters: Filters;
  camera: typeof initialView;
  layouts: Record<string, Record<string, { x: number; y: number }>>;
  access: Access;
  decisions: Decisions;
  history: Page[];
  chats: Chats;
  drafts: Record<string, string>;
};

// The T3 shell is a separate document. Restore this tab's graph only on the trip back.
const snapshotKey = "polifenol.graph.v1";
function takeSnapshot(): GraphSnapshot | null {
  try {
    const saved = window.sessionStorage.getItem(snapshotKey);
    window.sessionStorage.removeItem(snapshotKey);
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}

const themeKey = "polifenol.theme";
function initialTheme() {
  try {
    const saved = window.localStorage.getItem(themeKey);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Storage may be disabled for local previews.
  }
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function App({ restored }: { restored: GraphSnapshot | null }) {
  const gt = useGT();
  const newSession = gt`New session`;
  const [theme, setTheme] = useState<"light" | "dark">(initialTheme);
  const nextTheme = theme === "light" ? "dark" : "light";
  function toggleTheme() {
    setTheme(nextTheme);
    try {
      window.localStorage.setItem(themeKey, nextTheme);
    } catch {
      // Keep the choice for the current window.
    }
  }
  useEffect(() => {
    document.title = "Polifenol · Flode Labs";
  }, []);
  const [viewer, setViewer] = useState<Person>(restored?.viewer ?? "Pascal");
  const [history, setHistory] = useState<Page[]>(restored?.history ?? []);
  const page = history.at(-1) ?? home;
  const { directory, selected, expanded } = page;
  const connectionsPage = history.findLast((entry) => entry.service);
  const [drafts, setDrafts] = useState<Record<string, string>>(restored?.drafts ?? {});
  const draftKey = viewer + "/" + (selected && "node" in selected ? selected.node.name : "");
  const [scope, setScope] = useState<Node | null>(restored?.scope ?? null);
  const [filters, setFilters] = useState(restored?.filters ?? defaults);
  const [popup, setPopup] = useState<"team" | "filters" | "scope" | "offline" | null>(null);
  const [chats, setChats] = useState<Chats>(restored?.chats ?? {});
  const [access, setAccess] = useState<Access>(restored?.access ?? {});
  const live = useLiveSource();
  const [decisions, setDecisions] = useState<Decisions>(restored?.decisions ?? {});
  const camera = useRef(restored?.camera ?? initialView);
  const [reset, setReset] = useState(0);
  const [layouts, setLayouts] = useState<GraphSnapshot["layouts"]>(restored?.layouts ?? {});
  const layoutKey = scope?.name ?? "organization";
  const count = factory.flatMap((node) => pending(node, decisions, viewer)).length;

  async function launchSession() {
    // The standalone graph preview can run on Vite without T3's API proxy.
    if (!desktop && !isHostedStaticApp()) {
      const response = await fetch("/api/auth/session", {
        signal: AbortSignal.timeout(5000),
      }).catch(() => null);
      if (!response?.headers.get("content-type")?.includes("application/json")) {
        setPopup("offline");
        return;
      }
    }
    try {
      const snapshot: GraphSnapshot = {
        viewer,
        scope,
        filters,
        camera: camera.current,
        layouts,
        access,
        decisions,
        history,
        chats,
        drafts,
      };
      window.sessionStorage.setItem(snapshotKey, JSON.stringify(snapshot));
    } catch {
      // A full or disabled session store shouldn't block launching T3.
    }
    location.assign(newSessionUrl);
  }
  function changeAccess(agent: string, ids: PermissionId[]) {
    setAccess((current) => ({ ...current, [agent]: ids }));
  }
  function openService(service: Provider) {
    setHistory((current) => [...current, { ...home, service }]);
    setPopup(null);
  }
  function back() {
    setHistory((current) => current.slice(0, -1));
  }
  function updatePage(change: Partial<Page>) {
    setHistory((current) => [...current.slice(0, -1), { ...page, ...change }]);
  }
  function select(value: Selection | null, tab = "Tools") {
    setHistory((current) => (value ? [...current, { ...home, selected: value, tab }] : []));
    setPopup(null);
  }
  function enter(node: Node | null) {
    camera.current = initialView;
    setScope(node);
    setReset((current) => current + 1);
    select(null);
  }
  function openPull(pr: PullRequest) {
    if (page.pull === pr) return;
    setHistory((current) => [...current, { ...home, directory: "Open PRs", pull: pr }]);
    setPopup(null);
  }
  function show(next: typeof directory) {
    const previous = history.at(-2);
    if (next === "Open PRs" && page.pull) {
      if (previous?.directory === next && !previous.pull) back();
      else setHistory((current) => [...current.slice(0, -1), { ...home, directory: next }]);
    } else if (next === directory) back();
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
        else if (selected || directory || page.service) back();
        else enter(null);
      }
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });
  const activeFilter = filters.integration || filters.kind || filters.cursors || !filters.labels;

  return (
    <div
      data-theme={theme}
      style={{ colorScheme: theme }}
      className="flex h-dvh flex-col overflow-hidden bg-canvas text-ink"
      onPointerDown={(e) => {
        if (!(e.target as Element).closest("[data-menu]")) setPopup(null);
      }}
    >
      <header
        data-platform={
          desktop ? (navigator.platform.startsWith("Mac") ? "mac" : "desktop") : undefined
        }
        className="relative z-30 flex h-[56px] shrink-0 items-center justify-between border-b border-line bg-panel px-4 sm:px-6"
      >
        <div className="flex items-center gap-4">
          <button onClick={() => enter(null)} aria-label="Polifenol home">
            <Brand />
          </button>
          <span className="hidden text-lg text-muted/40 lg:block">/</span>
          <div data-menu className="relative hidden lg:block">
            <button
              className="flex items-center gap-2 font-medium text-ink"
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
                      <Layers size={15} />
                      {node.name}
                    </button>
                  ))}
              </div>
            )}
          </div>
        </div>
        <nav className="flex h-full gap-0.5 sm:gap-2 xl:gap-5">
          {Object.entries(views).map(([name, Icon]) => (
            <button
              key={name}
              className="tab"
              aria-label={name}
              aria-pressed={!page.service && (directory ?? "Graph") === name}
              onClick={() =>
                name === "Graph" ? enter(null) : show(name === "Agents" ? "Agents" : "Events")
              }
            >
              <Icon size={16} />
              <span className="hidden min-[720px]:block">{name}</span>
            </button>
          ))}
          <button
            className="tab gap-1.5"
            aria-label="Open pull requests"
            aria-pressed={directory === "Open PRs"}
            onClick={() => show("Open PRs")}
          >
            <PullRequestGlyph.pullRequest size={16} className="hidden min-[560px]:block" />
            PRs
            <span className="hidden rounded-full bg-hover px-1.5 text-[11px] leading-[18px] min-[360px]:inline">
              {pullRequests.length}
            </span>
          </button>
          <button
            className="tab"
            aria-label="Connections"
            aria-pressed={!!page.service}
            onClick={() => (page.service ? back() : openService("GitHub"))}
          >
            <Unplug size={16} />
            <span className="hidden min-[720px]:block">Connections</span>
          </button>
        </nav>
        <div className="flex items-center gap-2 md:gap-4">
          <button
            className="tool text-muted hover:text-ink"
            aria-label={"Switch to " + nextTheme + " theme"}
            onClick={toggleTheme}
          >
            {theme === "dark" ? <Sun /> : <Moon />}
          </button>
          <button
            className="flex items-center gap-2 text-muted hover:text-ink"
            aria-label="Search agents and events"
            onClick={() => show("Search")}
          >
            <Search size={17} />
            <kbd className="hidden rounded border border-line px-1.5 py-0.5 font-sans text-[11px] xl:block">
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
                    <span className="rounded-full ring-2 ring-panel" key={person}>
                      <Avatar person={person} />
                    </span>
                  ))}
              </span>
              <span className="hidden h-5 w-px bg-line md:block" />
              <span className="relative">
                <Avatar person={viewer} />
                <i className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-panel bg-emerald-600" />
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
                    {viewer === person && <Check size={15} className="ml-auto text-accent" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>
      <main className="relative flex min-h-0 flex-1">
        <section
          inert={expanded || !!page.service}
          className="@container relative flex min-w-0 flex-1 flex-col"
          aria-label="Agent graph"
        >
          <div className="relative z-10 flex h-[50px] shrink-0 items-center justify-between gap-1 border-b border-line bg-panel px-2 text-xs font-medium @[640px]:px-5">
            {!scope && (
              <div className="flex items-center gap-0.5 [&_button]:px-1.5 @[640px]:[&_button]:px-3">
                <button
                  className="segment"
                  aria-pressed={!filters.mine}
                  onClick={() => setFilters({ ...filters, mine: false })}
                >
                  <span className="hidden @[520px]:inline">Everyone</span>
                  <span className="@[520px]:hidden">All</span>
                </button>
                <button
                  className="segment"
                  aria-label="Needs you"
                  aria-pressed={filters.mine}
                  onClick={() => setFilters({ ...filters, mine: true })}
                >
                  <Hand size={14} />
                  <span className="hidden @[520px]:inline">Needs you</span>
                  <span className="rounded bg-notice px-1.5 text-[11px] leading-[18px] text-warning">
                    {count}
                  </span>
                </button>
              </div>
            )}
            {filters.integration && (
              <button
                className="chip ml-auto min-w-0 shrink gap-2 py-1.5"
                aria-label="Clear service filter"
                onClick={() => setFilters({ ...filters, integration: null })}
              >
                <IntegrationIcon name={filters.integration} />
                <span className="truncate">{filters.integration}</span> <span aria-hidden>×</span>
              </button>
            )}
            <div data-menu className={filters.integration ? "relative" : "relative ml-auto"}>
              <button
                className="segment px-2"
                aria-label="Filters"
                onClick={() => setPopup(popup === "filters" ? null : "filters")}
              >
                <SlidersHorizontal size={15} />
                <span className="hidden @[640px]:block">Filters</span>
                {activeFilter && <span className="size-1.5 rounded-full bg-emerald-600" />}
              </button>
              {popup === "filters" && (
                <div className="menu right-0">
                  <h3>Highlight integrations</h3>
                  <div className="max-h-52 overflow-y-auto">
                    {[null, ...providerNames].map((integration) => (
                      <button
                        key={integration ?? "all"}
                        className="row"
                        onClick={() => setFilters({ ...filters, integration })}
                      >
                        {integration && <IntegrationIcon name={integration} />}
                        {integration ?? "All integrations"}
                        {filters.integration === integration && (
                          <Check size={14} className="ml-auto" />
                        )}
                      </button>
                    ))}
                  </div>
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
            <div data-menu className="relative ml-1 shrink-0 @[540px]:ml-2">
              <button
                className="flex h-8 items-center justify-center gap-1.5 rounded-lg bg-accent px-2 font-semibold text-panel hover:brightness-110 @[540px]:px-3"
                aria-label={newSession}
                onClick={() => void launchSession()}
              >
                <Plus size={16} strokeWidth={2.4} />
                <span className="hidden @[540px]:inline">{newSession}</span>
              </button>
              {popup === "offline" && (
                <div className="menu right-0 w-60 p-3" role="status">
                  {gt`You're not connected to a server yet.`}
                </div>
              )}
            </div>
          </div>
          <FactoryMap
            key={reset}
            startView={reset === 0 && restored ? restored.camera : initialView}
            onViewChange={(next) => {
              camera.current = next;
            }}
            focusedPull={page.pull ?? null}
            openPull={openPull}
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
            {...{ viewer, decisions, selected, select, scope, enter, filters, access }}
          />
        </section>
        {connectionsPage?.service && (
          <div hidden={!page.service} className="absolute inset-0 z-10">
            <Connections
              // Remounted when live data arrives, so it opens on a service that exists there.
              key={history.indexOf(connectionsPage) + ":" + (live.source ? "live" : "demo")}
              initialService={connectionsPage.service}
              source={
                live.source ??
                demoSource(access, (name, ids) => changeAccess(name, ids as PermissionId[]))
              }
              settingsUrl={live.settingsUrl}
              {...{ back }}
              highlight={(service) => {
                setFilters({ ...defaults, integration: service as Provider });
                enter(null);
              }}
              inspect={(agent) => select({ node: nodeFor(agent.name) })}
            />
          </div>
        )}
        {directory && (
          <Directory
            key={page.pull?.number ?? directory}
            pull={page.pull}
            mode={directory}
            back={back}
            query={page.query}
            setQuery={(query) => updatePage({ query })}
            close={() => select(null)}
            {...{ viewer, decisions, select, openPull, access }}
          />
        )}
        {selected && (
          <Inspector
            key={"event" in selected ? selected.event.trigger : selected.node.name}
            {...{
              selected,
              select,
              openPull,
              viewer,
              decisions,
              enter,
              chats,
              back,
              expanded,
              access,
            }}
            changeAccess={changeAccess}
            openService={openService}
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

initializeI18n();
const { catalogLocale } = resolveWebLocaleSelection(
  "system",
  navigator.languages,
  window.desktopBridge?.getPreferredSystemLanguages(),
);
createRoot(document.getElementById("root")!).render(
  <GTProvider locale={catalogLocale}>
    <App restored={takeSnapshot()} />
  </GTProvider>,
);
