import { EnvironmentId, resolveEnvironmentMachineKind } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  Activity,
  Bot,
  Check,
  ChevronDown,
  Cloud,
  Hand,
  MessagesSquare,
  Network,
  Newspaper,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  TriangleAlert,
  Unplug,
  Users,
  X,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { openCommandPalette } from "../src/commandPaletteBus";
import { useNavigateToMainApp } from "../src/components/sidebar/mainAppLocation";
import { Button } from "../src/components/ui/button";
import { SharedTooltipTrigger } from "../src/components/ui/shared-tooltip";
import { isElectron } from "../src/env";
import { useMediaQuery } from "../src/hooks/useMediaQuery";
import { isMacPlatform } from "../src/lib/utils";
import { liveUrl } from "../src/polifenolSession";
import { useServerConfigs } from "../src/state/entities";
import { useEnvironmentSettings } from "../src/hooks/useSettings";
import { useEnvironments, usePrimaryEnvironmentId } from "../src/state/environments";
import { factoryEnvironment } from "../src/state/factory";
import { useEnvironmentQuery } from "../src/state/query";
import { Connections } from "./Connections";
import { FactoryProvider, useFactory } from "./context";
import { agentNode, type Node, nodeAt, personName, type Selection, waitingOn } from "./factory";
import { ConnectCloud } from "./ConnectCloud";
import { ConnectVercel } from "./ConnectVercel";
import { Feed, useFeed } from "./Feed";
import { EntryForm, type FormTarget, nounOf } from "./Form";
import { Avatar, Identity, IntegrationIcon } from "./Identity";
import { Directory, type DirectoryMode, Inspector, Panel } from "./Inspector";
import { FactoryMap, type Filters, flowKinds } from "./Map";
import { OrchestratorChat } from "./OrchestratorChat";
import { PullDetails, type GraphPull } from "./PullDetails";
import { useSampleActivity } from "./SampleActivity";

const views = { Graph: Network, Feed: Newspaper, Agents: Bot, Flows: Activity };
const defaults: Filters = { mine: false, kind: null, service: null, labels: true };
const addable: FormTarget[] = [
  { kind: "agents", id: null },
  { kind: "teams", id: null },
  { kind: "flows", id: null },
  { kind: "services", id: null },
  { kind: "people", id: null },
  { kind: "environments", id: null, preset: { type: "t3" } },
  { kind: "environments", id: null, preset: { type: "vercel" } },
];
const NO_SERVER = EnvironmentId.make("none");
const connectsVercel = ({ id, preset }: FormTarget) => id === null && preset?.type === "vercel";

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

function SettingsButton({ showLabel = false }: { showLabel?: boolean }) {
  const navigate = useNavigate();
  const gt = useGT();
  const label = gt`Settings`;
  const button = (
    <Button
      type="button"
      variant="ghost-muted"
      size={showLabel ? "sm" : "icon-sm"}
      className="text-muted hover:bg-hover hover:text-ink"
      aria-label={label}
      onClick={() => void navigate({ to: "/settings" })}
    >
      <Settings size={16} />
      {showLabel && label}
    </Button>
  );
  return showLabel ? button : <SharedTooltipTrigger render={button} label={label} side="bottom" />;
}

type Page = {
  /** The connections page, open on this service; empty for the first one. */
  service?: string;
  directory: DirectoryMode | null;
  selected: Selection | null;
  pull?: GraphPull;
  form: FormTarget | null;
  /** Whether the panel that connects this computer to a server is open. */
  cloud: boolean;
  /** The feed, in place of the map. */
  feed: boolean;
  tab: string;
  query: string;
  expanded: boolean;
};
const home: Page = {
  directory: null,
  selected: null,
  form: null,
  cloud: false,
  feed: false,
  tab: "Chats",
  query: "",
  expanded: false,
};

type Server = { id: EnvironmentId; label: string };
/** The server on this computer, and the one whose graph it shows up on. */
type Computer = { id: EnvironmentId; sharedWith: EnvironmentId | null };

function Graph({
  servers,
  server,
  computer,
  openServer,
}: {
  servers: Server[];
  server: Server;
  computer: Computer | null;
  openServer: (id: EnvironmentId) => void;
}) {
  const { graph, problems, directory: folder, canEdit, members, viewer, quickSave } = useFactory();
  const openChats = useNavigateToMainApp();
  const gt = useGT();
  const [history, setHistory] = useState<Page[]>([]);
  const page = history.at(-1) ?? home;
  const { directory, selected, expanded, form } = page;
  const docked = useMediaQuery("lg");
  const [chatOpen, setChatOpen] = useState<boolean | null>(null);
  const showingChat = history.length === 0 && (chatOpen ?? docked);
  const [scopeKey, setScope] = useState<string | null>(null);
  const opened = nodeAt(graph, scopeKey);
  const scope = opened !== null && opened.inside.length > 0 ? opened : null;
  const [filters, setFilters] = useState(defaults);
  const activity = useSampleActivity(scope, filters.mine);
  const [popup, setPopup] = useState<"filters" | "scope" | "add" | null>(null);
  const [reset, setReset] = useState(0);
  const count = graph.nodes.flatMap((node) => waitingOn(node, viewer)).length;
  const feed = useFeed();

  const push = (change: Partial<Page>) => {
    setHistory((current) => [...current, { ...home, ...change }]);
    setPopup(null);
  };
  const back = () => setHistory((current) => current.slice(0, -1));
  const updatePage = (change: Partial<Page>) =>
    setHistory((current) => [...current.slice(0, -1), { ...page, ...change }]);
  function select(value: Selection | null) {
    if (value) push({ selected: value });
    else setHistory([]);
    setPopup(null);
  }
  function enter(node: Node | null) {
    setScope(node?.key ?? null);
    setReset((current) => current + 1);
    select(null);
  }
  function show(next: DirectoryMode) {
    if (next === directory) back();
    else push({ directory: next });
  }
  const openForm = (target: FormTarget) => push({ form: target });
  function saved(target: FormTarget, entry: string) {
    const { kind, id } = target;
    const selection: Selection | null =
      kind === "agents"
        ? { node: "agent." + entry }
        : kind === "teams"
          ? { node: "team." + entry }
          : kind === "flows"
            ? { flow: entry }
            : connectsVercel(target)
              ? { node: "environment." + entry }
              : null;
    setHistory((current) => {
      const before = current.slice(0, -1);
      if (id !== null) return before;
      if (selection) return [...before, { ...home, selected: selection }];
      return kind === "services" ? [{ ...home, service: entry }] : before;
    });
  }
  // What was deleted can also be open further back.
  const removed = () =>
    setHistory((current) => current.filter((item) => item.service !== undefined));

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if ((event.target as Element).closest?.("[role=dialog]")) return;
      if (popup) setPopup(null);
      else if (history.length) back();
      else if (showingChat && !docked) setChatOpen(false);
      else if (scope) enter(null);
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });
  const activeFilter = filters.service || filters.kind || !filters.labels;
  const connectionsPage = history.findLast((entry) => entry.service !== undefined);
  const onConnections = page.service !== undefined;
  const organization = members?.organization?.name ?? server.label;
  const focusedFlow =
    selected && "flow" in selected ? graph.flows.find(({ id }) => id === selected.flow) : undefined;

  return (
    <div
      className="factory-graph relative flex h-dvh w-full flex-col overflow-hidden bg-canvas text-ink"
      onPointerDown={(event) => {
        if (!(event.target as Element).closest("[data-menu]")) setPopup(null);
      }}
    >
      <header
        data-platform={
          isElectron ? (isMacPlatform(navigator.platform) ? "mac" : "desktop") : undefined
        }
        className="@container relative z-30 flex h-[56px] shrink-0 items-center justify-between border-b border-line bg-panel px-4 sm:px-6 data-platform:h-(--workspace-topbar-height) data-[platform=mac]:pl-(--workspace-controls-left) wco:pr-(--workspace-native-controls-inset)"
      >
        <div className="flex min-w-0 items-center gap-4">
          <button onClick={() => enter(null)} aria-label="Polifenol home">
            <Brand />
          </button>
          <span className="hidden text-lg text-muted/40 lg:block">/</span>
          <div data-menu className="relative hidden min-w-0 lg:block">
            <button
              className="flex w-full max-w-52 items-center gap-2 font-medium text-ink"
              aria-expanded={popup === "scope"}
              onClick={() => setPopup(popup === "scope" ? null : "scope")}
            >
              <span className="truncate">{scope?.name ?? organization}</span>
              <ChevronDown size={14} className="muted shrink-0" />
            </button>
            {popup === "scope" && (
              <div className="menu left-0">
                <button className="row" onClick={() => enter(null)}>
                  <Network size={15} className="shrink-0" />
                  <span className="truncate">{organization}</span>
                </button>
                {graph.nodes
                  .filter((node) => node.inside.length > 0)
                  .map((node) => (
                    <button className="row" key={node.key} onClick={() => enter(node)}>
                      <Identity node={node} size={26} tile />
                      <span className="truncate">{node.name}</span>
                    </button>
                  ))}
                <button className="row" onClick={() => show("People and places")}>
                  <Users size={15} /> People and places
                </button>
                <a className="row" href={liveUrl}>
                  <Activity size={15} /> {gt`T3 Live`}
                </a>
                {servers.length > 1 && (
                  <>
                    <h3>Server</h3>
                    {servers.map(({ id, label }) => (
                      <button className="row" key={id} onClick={() => openServer(id)}>
                        {label}
                        {id === server.id && <Check size={15} className="ml-auto text-accent" />}
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
        <nav className="flex h-full shrink-0 gap-0.5 sm:gap-2 xl:gap-5 @max-[280px]:[&_button]:px-0.5">
          {Object.entries(views).map(([name, Icon]) => (
            <button
              key={name}
              className="tab"
              aria-label={name}
              aria-pressed={
                !onConnections &&
                (name === "Feed" ? page.feed : !page.feed && (directory ?? "Graph") === name)
              }
              onClick={() => {
                if (name === "Graph") enter(null);
                else if (name !== "Feed") show(name === "Agents" ? "Agents" : "Flows");
                else if (page.feed) back();
                else push({ feed: true });
              }}
            >
              <Icon size={16} />
              <span className="hidden @[672px]:block">{name}</span>
              {name === "Feed" && feed.needsReader > 0 && (
                <span className="rounded-full bg-notice px-1.5 text-[11px] leading-[18px] font-semibold tabular-nums text-warning">
                  {feed.needsReader}
                </span>
              )}
            </button>
          ))}
          <button
            className="tab"
            aria-label="Connections"
            aria-pressed={onConnections}
            onClick={() => (onConnections ? back() : push({ service: "" }))}
          >
            <Unplug size={16} />
            <span className="hidden @[672px]:block">Connections</span>
          </button>
        </nav>
        <div className="flex shrink-0 items-center gap-2 md:gap-4 @max-[280px]:gap-0">
          <button
            className="tool text-muted hover:text-ink"
            aria-label="Search agents and flows"
            onClick={() => show("Search")}
          >
            <Search />
          </button>
          <button
            className="flex items-center gap-2 text-muted hover:text-ink"
            aria-label="Open chats"
            onClick={() => void openChats()}
          >
            <MessagesSquare size={16} />
            <span className="hidden xl:block">Chats</span>
          </button>
          <SettingsButton />
          {viewer && (
            <button
              aria-label={"You are " + personName(graph, viewer)}
              onClick={() => openForm({ kind: "people", id: viewer })}
            >
              <Avatar person={viewer} />
            </button>
          )}
        </div>
      </header>
      {problems.length > 0 && (
        <div
          role="alert"
          className="z-20 flex max-h-40 shrink-0 gap-3 overflow-y-auto border-b border-deletion/40 bg-panel px-4 py-3 text-xs leading-5 sm:px-6"
        >
          <TriangleAlert size={15} className="mt-0.5 shrink-0 text-deletion" />
          <div className="min-w-0">
            <p className="font-semibold wrap-anywhere">
              The files in {folder} have errors. This is the last version that worked, and nothing
              can be saved until they're fixed.
            </p>
            {problems.map(({ file, line, message }) => (
              <p key={file + line + message} className="break-words">
                <span className="font-mono text-deletion">{line ? file + ":" + line : file}</span>{" "}
                {message}
              </p>
            ))}
          </div>
        </div>
      )}
      <main className="relative flex min-h-0 flex-1">
        <section
          inert={expanded || onConnections || page.feed || (showingChat && !docked)}
          className="@container relative flex min-w-0 flex-1 flex-col"
          aria-label="Agent graph"
        >
          <div className="relative z-10 flex h-[50px] shrink-0 items-center justify-between gap-1 border-b border-line bg-panel px-2 text-xs font-medium @[640px]:px-5">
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
                <span
                  className={`rounded px-1.5 text-[11px] leading-[18px] ${count ? "bg-notice text-warning" : "bg-hover"}`}
                >
                  {count}
                </span>
              </button>
            </div>
            {filters.service && (
              <button
                className="chip ml-auto min-w-0 shrink gap-2 py-1.5"
                aria-label="Clear service filter"
                onClick={() => setFilters({ ...filters, service: null })}
              >
                <IntegrationIcon
                  name={graph.definitions.services[filters.service]?.name ?? filters.service}
                />
                <span className="truncate">
                  {graph.definitions.services[filters.service]?.name ?? filters.service}
                </span>{" "}
                <span aria-hidden>×</span>
              </button>
            )}
            <div data-menu className={filters.service ? "relative" : "relative ml-auto"}>
              <button
                className="segment px-2"
                aria-label="Filters"
                aria-expanded={popup === "filters"}
                onClick={() => setPopup(popup === "filters" ? null : "filters")}
              >
                <SlidersHorizontal size={15} />
                <span className="hidden @[640px]:block">Filters</span>
                {activeFilter && <span className="size-1.5 rounded-full bg-accent" />}
              </button>
              {popup === "filters" && (
                <div className="menu right-0">
                  <h3>Highlight services</h3>
                  <div className="max-h-52 overflow-y-auto">
                    {[null, ...graph.services].map((service) => (
                      <button
                        key={service?.id ?? ""}
                        className="row"
                        onClick={() => setFilters({ ...filters, service: service?.id ?? null })}
                      >
                        {service && <IntegrationIcon name={service.name} />}
                        {service?.name ?? "All services"}
                        {filters.service === (service?.id ?? null) && (
                          <Check size={14} className="ml-auto" />
                        )}
                      </button>
                    ))}
                  </div>
                  <h3>Highlight flows</h3>
                  {[null, ...(Object.keys(flowKinds) as (keyof typeof flowKinds)[])].map((kind) => (
                    <button
                      className="row"
                      key={kind ?? "all"}
                      onClick={() => setFilters({ ...filters, kind })}
                    >
                      {kind ? flowKinds[kind].label : "All flows"}
                      {kind === filters.kind && <Check size={14} className="ml-auto" />}
                    </button>
                  ))}
                  <h3>Display</h3>
                  <label className="row cursor-pointer">
                    <input
                      type="checkbox"
                      checked={filters.labels}
                      onChange={() => setFilters({ ...filters, labels: !filters.labels })}
                    />
                    Flow labels
                  </label>
                </div>
              )}
            </div>
            {computer && (
              <button
                className="segment px-2"
                aria-pressed={page.cloud}
                onClick={() => (page.cloud ? back() : push({ cloud: true }))}
              >
                <Cloud size={15} className={computer.sharedWith ? "text-accent" : undefined} />
                <span className="hidden @[640px]:inline">
                  {computer.sharedWith ? "Connected" : "Connect to cloud"}
                </span>
              </button>
            )}
            <button
              className="segment px-2"
              onClick={() => openCommandPalette({ open: "new-thread-in" })}
            >
              <span className="hidden @[540px]:inline">New session</span>
              <MessagesSquare size={15} className="@[540px]:hidden" aria-label="New session" />
            </button>
            {canEdit && (
              <div data-menu className="relative ml-1 shrink-0 @[540px]:ml-2">
                <button
                  className="flex h-8 items-center justify-center gap-1.5 rounded-lg bg-accent px-2 font-semibold text-panel hover:brightness-110 @[540px]:px-3"
                  aria-label="Add"
                  aria-expanded={popup === "add"}
                  onClick={() => setPopup(popup === "add" ? null : "add")}
                >
                  <Plus size={16} strokeWidth={2.4} />
                  <span className="hidden @[540px]:inline">Add</span>
                </button>
                {popup === "add" && (
                  <div className="menu right-0 w-44">
                    {addable.map((target) => {
                      const noun = nounOf(graph.definitions, target);
                      return (
                        <button
                          className="row disabled:opacity-50"
                          key={noun}
                          disabled={target.kind === "flows" && graph.agents.size < 2}
                          onClick={() =>
                            openForm(
                              target.kind === "agents" && scope?.kind === "team"
                                ? { ...target, preset: { team: scope.id } }
                                : target,
                            )
                          }
                        >
                          {noun[0]!.toUpperCase() + noun.slice(1)}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
          {graph.nodes.length === 0 ? (
            <div className="map grid flex-1 place-items-center p-6">
              <div className="floating max-w-sm p-6 text-center">
                <h2 className="text-base font-semibold">No agents yet</h2>
                <p className="mt-2 leading-6 wrap-anywhere text-muted">
                  Add your first one here, or write it in {folder}/agents.yaml. Either way it shows
                  up on this graph.
                </p>
                {canEdit && (
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <button
                      className="primary"
                      onClick={() => openForm({ kind: "agents", id: null })}
                    >
                      <Plus size={14} /> Add agent
                    </button>
                    <button
                      className="chip"
                      onClick={() =>
                        openForm({ kind: "environments", id: null, preset: { type: "vercel" } })
                      }
                    >
                      Connect Vercel project
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <FactoryMap
              key={reset}
              place={(node, position) =>
                quickSave([{ kind: "layout", id: node.key, after: position }], "Move " + node.name)
              }
              {...{ selected, select, scope, enter, filters, activity }}
              openPull={(pull) => {
                if (page.pull) updatePage({ pull });
                else push({ pull });
              }}
            />
          )}
          {focusedFlow && (
            <div className="absolute top-[64px] left-1/2 z-10 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-line bg-panel py-1.5 pr-1.5 pl-3.5 text-xs shadow-[0_2px_8px_#1b23310f]">
              <span className="truncate">
                <span className="text-muted">Showing </span>
                <span className="font-medium">
                  {focusedFlow.when ?? flowKinds[focusedFlow.type].label}
                </span>
              </span>
              <button
                className="flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-muted hover:bg-hover hover:text-ink"
                onClick={back}
              >
                Show all <X size={12} />
              </button>
            </div>
          )}
        </section>
        <OrchestratorChat
          visible={showingChat}
          launcher={history.length === 0 && !showingChat}
          setOpen={setChatOpen}
          add={() => openForm({ kind: "agents", id: null, preset: { name: "Orchestrator" } })}
        />
        {page.feed && <Feed feed={feed} />}
        {connectionsPage?.service !== undefined && (
          <div hidden={!onConnections} className="absolute inset-0 z-10">
            <Connections
              key={history.indexOf(connectionsPage) + connectionsPage.service}
              initialService={connectionsPage.service}
              back={back}
              openForm={openForm}
              highlight={(service) => {
                setFilters({ ...defaults, service });
                enter(null);
              }}
              inspect={(agent) => select({ node: agentNode(agent).key })}
            />
          </div>
        )}
        {directory && (
          <Directory
            key={directory}
            mode={directory}
            kind={filters.kind}
            back={back}
            query={page.query}
            setQuery={(query) => updatePage({ query })}
            close={() => select(null)}
            {...{ select, openForm }}
          />
        )}
        {form && (
          <Panel
            key={form.kind + (form.id ?? "")}
            title={
              (connectsVercel(form) ? "Connect " : form.id === null ? "Add " : "Edit ") +
              nounOf(graph.definitions, form)
            }
            back={back}
            close={() => select(null)}
          >
            {connectsVercel(form) ? (
              <ConnectVercel done={(id) => saved(form, id)} />
            ) : (
              <EntryForm target={form} done={(id) => saved(form, id)} removed={removed} />
            )}
          </Panel>
        )}
        {page.cloud && computer && (
          <Panel title="Connect to cloud" back={back} close={() => select(null)}>
            <ConnectCloud
              computer={computer.id}
              servers={servers.filter(({ id }) => id !== computer.id)}
              done={(id) => {
                setHistory([]);
                openServer(id);
              }}
            />
          </Panel>
        )}
        {page.pull && (
          <Panel title={gt`Pull request`} back={back} close={() => select(null)}>
            <PullDetails
              pull={page.pull}
              tick={activity.tick}
              select={(pull) => updatePage({ pull })}
            />
          </Panel>
        )}
        {selected && (
          <Inspector
            key={"flow" in selected ? selected.flow : selected.node}
            {...{ selected, select, enter, back, expanded, openForm }}
            openService={(service) => push({ service })}
            openTools={(node) => push({ selected: { node }, tab: "Tools" })}
            tab={page.tab}
            setTab={(tab) => updatePage({ tab })}
            maximize={() => setHistory((current) => [...current, { ...page, expanded: true }])}
          />
        )}
      </main>
    </div>
  );
}

function Message({ children }: { children: ReactNode }) {
  const openChats = useNavigateToMainApp();
  return (
    <div className="factory-graph grid h-dvh w-full place-items-center bg-canvas p-6 text-ink">
      <div className="max-w-sm text-center leading-6">
        {children}
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <button className="chip" onClick={() => void openChats()}>
            <MessagesSquare size={14} /> Open chats
          </button>
          <SettingsButton showLabel />
        </div>
      </div>
    </div>
  );
}

function LiveGraph({
  servers,
  server,
  computer,
  openServer,
}: {
  servers: Server[];
  server: Server;
  computer: Computer | null;
  openServer: (id: EnvironmentId) => void;
}) {
  const live = useEnvironmentQuery(
    factoryEnvironment.live({ environmentId: server.id, input: {} }),
  );
  if (live.data === null)
    return <Message>{live.error ?? "Reading the graph from " + server.label + "…"}</Message>;
  return (
    <FactoryProvider environmentId={server.id} label={server.label} snapshot={live.data}>
      <Graph {...{ servers, server, computer, openServer }} />
    </FactoryProvider>
  );
}

/** This computer's server, unless it is the cloud one that others connect to. */
function useComputer(): Computer | null {
  const primary = usePrimaryEnvironmentId();
  const config = useServerConfigs().get(primary ?? NO_SERVER) ?? null;
  const sharedWith = useEnvironmentSettings(
    primary ?? NO_SERVER,
    ({ factoryReportsTo }) => factoryReportsTo,
  );
  return primary === null ||
    (sharedWith === null && resolveEnvironmentMachineKind(config) === "cloud")
    ? null
    : { id: primary, sharedWith };
}

export function GraphPage() {
  const { environments, isReady } = useEnvironments();
  const configs = useServerConfigs();
  const primary = usePrimaryEnvironmentId();
  const computer = useComputer();
  const [chosen, choose] = useState<EnvironmentId | null>(null);
  const servers = environments
    .filter(
      ({ environmentId }) => configs.get(environmentId)?.environment.capabilities.factory === true,
    )
    .map(({ environmentId: id, label }) => ({ id, label }));
  const server =
    servers.find(({ id }) => id === chosen) ??
    servers.find(({ id }) => id === computer?.sharedWith) ??
    servers.find(({ id }) => id === primary) ??
    servers[0];
  if (server)
    return <LiveGraph key={server.id} {...{ servers, server, computer }} openServer={choose} />;
  const connecting =
    !isReady || environments.some(({ environmentId }) => !configs.has(environmentId));
  return (
    <Message>
      {connecting
        ? "Connecting to your server…"
        : environments.length === 0
          ? "You're not connected to a server yet."
          : "Your server doesn't keep a graph yet. Update it to the latest version."}
    </Message>
  );
}
