import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "../src/hooks/useTheme";
import { applyThemePalette, resolveThemeHalf, type ThemeAppearance } from "../src/themePalette";
import { GTProvider, useGT } from "gt-react";
import { initializeI18n } from "../src/i18n/initializeI18n";
import { resolveWebLocaleSelection } from "../src/i18n/locales";
import { liveUrl, newSessionUrl } from "../src/polifenolSession";
import { isHostedStaticApp } from "../src/hostedPairing";
import { createRoot } from "react-dom/client";
import {
  Workflow,
  ChevronRight,
  Bot,
  Check,
  ChevronDown,
  Hand,
  Network,
  Plus,
  Unplug,
  Sun,
  Moon,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import {
  type Agent,
  type Decisions,
  type Node,
  type Person,
  type PullRequest,
  type Selection,
  eventKinds,
  events,
  factory,
  groupOf,
  nodeFor,
  pending,
  people,
  pullRequests,
  team,
} from "./factory";
import { providerNames, type Access, type Provider, type PermissionId } from "./permissions";
import { Connections } from "./Connections";
import { demoSource, useLiveSource } from "./live";
import { Automations, describeRule, examples, newRule, type Automation } from "./Automations";
import { activityAt, initialTick, stepMs, advance, playbackAt, type Playback } from "./activity";
import { FactoryMap, initialView, type Filters } from "./Map";
import { Identity, IntegrationIcon } from "./Identity";
import { PullRequestGlyph } from "../src/components/pullRequest/pullRequestIcons";
import type { Chats } from "./conversation";
import { Avatar, Directory, Inspector } from "./Inspector";
import { initialViewer, PolifenolData, useOrganization } from "./data";
import "@fontsource-variable/inter";
import "./theme.css";

const desktop = location.protocol === "t3code-dev:" || location.protocol === "t3code:";
const views = { Graph: Network, Agents: Bot, Automations: Workflow };
const defaults: Filters = {
  mine: false,
  kind: null,
  integration: null,
  cursors: false,
  labels: false,
};

function RequestSummary({ agent }: { agent: Agent }) {
  const group = groupOf(agent.name);
  return (
    <>
      <Identity node={group} size={30} />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-sm font-medium leading-5 text-ink">{agent.request?.text}</span>
        <span className="flex flex-wrap items-center gap-x-1 text-xs text-muted">
          {group.name !== agent.name && (
            <>
              <span style={{ color: group.color }}>{group.name}</span>
              <ChevronRight size={12} />
            </>
          )}
          {agent.name}
        </span>
      </span>
      <ChevronRight size={14} className="shrink-0 text-muted" />
    </>
  );
}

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
  directory: "Agents" | "Automations" | "Events" | "Search" | "Open PRs" | null;
  rule?: Automation;
  selected: Selection | null;
  tab: string;
  query: string;
  expanded: boolean;
};
const home: Page = { directory: null, selected: null, tab: "Chat", query: "", expanded: false };

type GraphSnapshot = {
  playback?: Playback;
  tick?: number;
  paused?: boolean;
  rules: Automation[];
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
    if (!saved) return null;
    const snapshot: GraphSnapshot = JSON.parse(saved);
    // Event timestamps and highlighted PRs use the original dataset references.
    for (const page of snapshot.history) {
      if (page.pull)
        page.pull = pullRequests.find((pr) => pr.number === page.pull?.number) ?? page.pull;
      if (page.selected && "event" in page.selected) {
        const { event } = page.selected;
        page.selected.event =
          events.find(
            (item) =>
              item.from === event.from && item.to === event.to && item.trigger === event.trigger,
          ) ?? event;
      }
    }
    return snapshot;
  } catch {
    return null;
  }
}

// Demo conversations belong to this tab, including its playback position and decisions.
const conversationKey = "polifenol.conversations.v1";
type Conversations = Pick<GraphSnapshot, "chats" | "drafts" | "decisions" | "playback" | "paused">;
function loadConversations(): Conversations | null {
  try {
    const value = window.sessionStorage.getItem(conversationKey);
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

const themeKey = "polifenol.theme";
function initialTheme(): ThemeAppearance | null {
  try {
    const saved = window.localStorage.getItem(themeKey);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Storage may be disabled for local previews.
  }
  return null;
}

function App({ restored }: { restored: GraphSnapshot | null }) {
  const gt = useGT();
  const organization = useOrganization();
  const newSession = gt`New session`;
  const { theme: palette, themeHalves, resolvedTheme } = useTheme();
  const [appearance, setTheme] = useState(initialTheme);
  const theme = appearance ?? resolvedTheme;
  // Use T3's palette for the graph window without changing other windows' appearance.
  useLayoutEffect(() => {
    const mode = appearance ?? resolvedTheme;
    applyThemePalette(resolveThemeHalf(palette, themeHalves, mode), mode);
    document.documentElement.classList.toggle("dark", mode === "dark");
  }, [palette, themeHalves, appearance, resolvedTheme]);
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
    document.title = "Polifenol · " + organization.name;
  }, [organization.name]);
  const [viewer, setViewer] = useState<Person>(initialViewer(restored?.viewer));
  const [history, setHistory] = useState<Page[]>(restored?.history ?? []);
  const page = history.at(-1) ?? home;
  const { directory, selected, expanded } = page;
  const [saved] = useState(() => restored ?? loadConversations());
  const [playback, setPlayback] = useState(
    () => saved?.playback ?? playbackAt(restored?.tick ?? initialTick, Date.now()),
  );
  const tick = playback.tick;
  const [paused, setPaused] = useState(
    () => saved?.paused ?? window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    if (paused) return;
    const interval = window.setInterval(() => {
      if (document.hidden) return;
      const now = Date.now();
      setPlayback((previous) => advance(previous, now));
    }, stepMs);
    return () => window.clearInterval(interval);
  }, [paused]);
  const activity = useMemo(() => activityAt(tick), [tick]);
  const focusedRun = page.pull && activity.lookup(page.pull.number);
  const focusedPull = focusedRun?.pr ?? page.pull;
  const connectionsPage = history.findLast((entry) => entry.service);
  const [drafts, setDrafts] = useState<Record<string, string>>(saved?.drafts ?? {});
  const draftKey = viewer + "/" + (selected && "node" in selected ? selected.node.name : "");
  const [scope, setScope] = useState<Node | null>(restored?.scope ?? null);
  const [filters, setFilters] = useState(restored?.filters ?? defaults);
  const [popup, setPopup] = useState<"team" | "filters" | "scope" | "offline" | "queue" | null>(
    null,
  );
  const [chats, setChats] = useState<Chats>(saved?.chats ?? {});
  const [access, setAccess] = useState<Access>(restored?.access ?? {});
  const live = useLiveSource();
  const [rules, setRules] = useState(restored?.rules ?? examples);
  const preview = page.rule && describeRule(page.rule, access);
  const [decisions, setDecisions] = useState<Decisions>(saved?.decisions ?? {});
  useEffect(() => {
    try {
      window.sessionStorage.setItem(
        conversationKey,
        JSON.stringify({ chats, drafts, decisions, playback, paused }),
      );
    } catch {
      // Keep the in-memory history if this browser disallows storage.
    }
  }, [chats, drafts, decisions, playback, paused]);
  function send(name: string, body: string) {
    const time = new Date().toISOString();
    setChats((current) => {
      const thread = current[name] ?? [];
      const message = { id: thread.length + 1, author: viewer, time, body };
      return { ...current, [name]: [...thread, message] };
    });
  }
  const camera = useRef(restored?.camera ?? initialView);
  const [startView, setStartView] = useState(restored?.camera ?? initialView);
  const [reset, setReset] = useState(0);
  const [layouts, setLayouts] = useState<GraphSnapshot["layouts"]>(restored?.layouts ?? {});
  const sourceGroup = preview && groupOf(preview.event.from);
  const mapScope = preview
    ? sourceGroup === groupOf(preview.agent.name)
      ? sourceGroup
      : null
    : scope;
  const layoutKey = mapScope?.name ?? "organization";
  const queue = factory.flatMap((node) => pending(node, decisions, viewer));
  const next = queue[0];

  function review(name: string) {
    if (scope && !scope.members.some((member) => member.name === name)) enter(null);
    select({ node: nodeFor(name) }, "Chat");
  }

  async function launchT3(url: typeof liveUrl | typeof newSessionUrl) {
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
        playback,
        paused,
        rules,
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
    location.assign(url);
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
    setStartView(initialView);
    setScope(node);
    setReset((current) => current + 1);
    select(null);
  }
  function editRule(rule: Automation) {
    setStartView(camera.current);
    setHistory((current) => {
      const list: Page = { ...home, directory: "Automations" };
      const pages = directory === "Automations" ? current : [...current, list];
      return [...pages, { ...list, rule }];
    });
    setPopup(null);
  }
  function openPull(pr: PullRequest) {
    if (page.pull?.number === pr.number) return;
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
  const activeFilter =
    filters.mine || filters.integration || filters.kind || filters.cursors || filters.labels;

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
        className="relative z-30 flex h-[56px] shrink-0 items-center justify-between bg-canvas px-4 sm:px-6"
      >
        <div className="flex items-center gap-4">
          <button onClick={() => enter(null)} aria-label="Polifenol home">
            <Brand />
          </button>
          <span className="hidden text-lg text-muted/40 lg:block">/</span>
          <div data-menu className="relative hidden lg:block">
            <button
              aria-expanded={popup === "scope"}
              className="flex items-center gap-2 font-medium text-ink"
              onClick={() => setPopup(popup === "scope" ? null : "scope")}
            >
              {scope ? (
                <Identity node={scope} size={22} />
              ) : (
                organization.logoUrl && (
                  <img src={organization.logoUrl} alt="" className="size-5 rounded object-cover" />
                )
              )}
              {scope?.name ?? organization.name} <ChevronDown size={14} className="muted" />
            </button>
            {popup === "scope" && (
              <div className="menu left-0">
                <button className="row text-accent" onClick={() => void launchT3(liveUrl)}>
                  <Network size={18} className="mx-1" />
                  {gt`T3 Live`}
                </button>
                <button className="row" onClick={() => enter(null)}>
                  <Network size={18} className="mx-1 text-accent" /> Organization
                  {!scope && <Check size={14} className="ml-auto text-accent" />}
                </button>
                {factory
                  .filter((node) => node.members.length > 1)
                  .map((node) => (
                    <button className="row" key={node.name} onClick={() => enter(node)}>
                      <Identity node={node} size={26} />
                      {node.name}
                      {scope?.name === node.name && (
                        <Check size={14} className="ml-auto text-accent" />
                      )}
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
              aria-label={name === "Automations" ? gt`Automations` : name}
              aria-pressed={!page.service && (directory ?? "Graph") === name}
              onClick={() =>
                name === "Graph" ? enter(null) : show(name === "Agents" ? "Agents" : "Automations")
              }
            >
              <Icon size={16} className="min-[720px]:hidden" />
              <span className="hidden min-[720px]:block">
                {name === "Automations" ? gt`Automations` : name}
              </span>
            </button>
          ))}
          <button
            className="tab gap-1.5"
            aria-label="Open pull requests"
            aria-pressed={directory === "Open PRs"}
            onClick={() => show("Open PRs")}
          >
            <PullRequestGlyph.pullRequest
              size={16}
              className="hidden min-[560px]:block min-[720px]:hidden"
            />
            PRs
            <span className="hidden text-xs tabular-nums text-muted min-[360px]:inline">
              {activity.open.length}
            </span>
          </button>
          <button
            className="tab"
            aria-label="Connections"
            aria-pressed={!!page.service}
            onClick={() => (page.service ? back() : openService("GitHub"))}
          >
            <Unplug size={16} className="min-[720px]:hidden" />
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
                <button className="row lg:hidden" onClick={() => void launchT3(liveUrl)}>
                  <Network size={18} />
                  {gt`T3 Live`}
                </button>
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
          <div className="relative z-10 flex shrink-0 items-center gap-1 bg-canvas px-2 py-2.5 text-xs font-medium @[640px]:gap-3 @[640px]:px-5 @[920px]:text-sm">
            {next ? (
              <div data-menu className="relative min-w-0">
                <button
                  className="flex h-8 max-w-full items-center gap-1.5 rounded-md px-2 font-semibold text-warning hover:text-ink aria-expanded:text-ink"
                  aria-expanded={popup === "queue"}
                  onClick={() => setPopup(popup === "queue" ? null : "queue")}
                >
                  <Hand size={15} className="shrink-0" />
                  <span className="truncate">{gt`Pending decisions`}</span>
                  <span className="tabular-nums">{queue.length}</span>
                  <ChevronDown size={13} className="shrink-0 text-muted" />
                </button>
                {popup === "queue" && (
                  <div className="menu left-0 w-[min(372px,90vw)]">
                    {queue.map((agent) => (
                      <button className="row" key={agent.name} onClick={() => review(agent.name)}>
                        <RequestSummary agent={agent} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <span className="flex h-8 items-center gap-1.5 px-2 text-muted">
                <Check size={15} className="text-accent" />
                {gt`All caught up`}
              </span>
            )}
            {filters.integration && (
              <button
                className="chip ml-auto hidden min-w-0 shrink gap-2 py-1.5 @[850px]:flex"
                aria-label="Clear service filter"
                onClick={() => setFilters({ ...filters, integration: null })}
              >
                <IntegrationIcon name={filters.integration} />
                <span className="truncate">{filters.integration}</span> <span aria-hidden>×</span>
              </button>
            )}
            <div
              data-menu
              className={
                filters.integration ? "relative ml-auto @[850px]:ml-0" : "relative ml-auto"
              }
            >
              <button
                className="segment px-2.5"
                aria-label="Filters"
                onClick={() => setPopup(popup === "filters" ? null : "filters")}
              >
                <SlidersHorizontal size={15} />
                <span className="hidden @[900px]:block">Filters</span>
                {activeFilter && <span className="size-1.5 rounded-full bg-emerald-600" />}
              </button>
              {popup === "filters" && (
                <div className="menu right-0">
                  {next && (
                    <label className="row cursor-pointer">
                      <input
                        type="checkbox"
                        checked={filters.mine}
                        onChange={() => setFilters({ ...filters, mine: !filters.mine })}
                      />
                      {gt`Highlight my requests`}
                    </label>
                  )}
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
                className="flex h-8 items-center justify-center gap-1.5 rounded-lg px-2 font-semibold text-ink hover:text-accent @[540px]:px-3"
                aria-label={newSession}
                onClick={() => void launchT3(newSessionUrl)}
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
            key={preview ? "preview:" + layoutKey : reset}
            preview={preview ? { ...preview.event, to: preview.agent.name } : null}
            startView={preview ? initialView : startView}
            onViewChange={(next) => {
              if (!preview) camera.current = next;
            }}
            nextRequest={next?.name}
            focusedPull={focusedPull ?? null}
            activity={activity}
            paused={paused}
            togglePaused={() => setPaused((value) => !value)}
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
            {...{ viewer, decisions, selected, select, scope: mapScope, enter, filters, access }}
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
        {directory === "Automations" ? (
          <Automations
            {...{ rules, access, viewer, back }}
            draft={page.rule}
            close={() => select(null)}
            openEvents={() => show("Events")}
            decisions={decisions}
            review={review}
            edit={editRule}
            change={(rule) => updatePage({ rule })}
            save={(rule) => {
              setRules((current) => [
                rule.id ? rule : { ...rule, id: String(current.length) },
                ...current.filter((item) => item.id !== rule.id),
              ]);
              back();
            }}
            tools={(name) => select({ node: nodeFor(name) })}
          />
        ) : (
          directory && (
            <Directory
              key={page.pull?.number ?? directory}
              pull={focusedPull}
              activity={activity}
              mode={directory}
              back={back}
              query={page.query}
              setQuery={(query) => updatePage({ query })}
              close={() => select(null)}
              {...{ viewer, decisions, select, openPull, access }}
            />
          )
        )}
        {selected && (
          <Inspector
            pulls={activity.open}
            key={"event" in selected ? selected.event.trigger : selected.node.name}
            {...{
              selected,
              theme,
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
            automate={(event) => editRule(newRule(viewer, event))}
            tab={page.tab}
            setTab={(tab) => updatePage({ tab })}
            maximize={() => setHistory((current) => [...current, { ...page, expanded: true }])}
            draft={drafts[draftKey] ?? ""}
            setDraft={(draft) => setDrafts((current) => ({ ...current, [draftKey]: draft }))}
            playback={playback}
            send={send}
            decide={(name, decision) => {
              const next = { ...decisions };
              if (decision) next[name] = decision;
              else delete next[name];
              setDecisions(next);
              const result =
                decision === "Approved"
                  ? gt({ context: "review decision" })`Approved`
                  : decision === "Changes requested"
                    ? gt`Changes requested`
                    : gt`Reopened`;
              send(name, result + " · " + nodeFor(name).members[0]!.request!.text);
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
    <PolifenolData>
      <App restored={takeSnapshot()} />
    </PolifenolData>
  </GTProvider>,
);
