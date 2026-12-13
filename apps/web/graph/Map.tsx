import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FactoryFlowType, FactoryPosition } from "@t3tools/contracts";
import {
  ArrowLeft,
  ArrowLeftRight,
  ChevronRight,
  Hand,
  Layers,
  MessageSquare,
  MessagesSquare,
  Minus,
  Plus,
  RotateCcw,
  TriangleAlert,
  Webhook,
  Workflow,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useQuietThreadShells } from "../src/state/entities";
import {
  FileActivity,
  SessionActivity,
  linkedPulls,
  LinkedPullBadge,
  type Sessions,
} from "./NodeActivity";
import { reveal } from "./WorkBranch";
import { agentWarning, useFactory, useProjectTitle } from "./context";
import {
  agentName,
  type Flow,
  type Graph,
  integrations,
  isVercel,
  type Node,
  nodeAt,
  nodeStatus,
  personName,
  type Selection,
  type Status,
  waitingIn,
  waitingOn,
} from "./factory";
import { Identity, IntegrationIcon, serviceMark } from "./Identity";
import type { GraphPull } from "./PullDetails";
import {
  SampleActivity,
  SampleControls,
  type useSampleActivity,
  type SampleRun,
} from "./SampleActivity";

/** Every kind of arrow has to say here what it does. */
export const flowKinds: Record<
  FactoryFlowType,
  { label: string; icon: LucideIcon; meaning: string }
> = {
  handoff: {
    label: "Handoff",
    icon: ArrowLeftRight,
    meaning: "When the first agent finishes, the second starts with its result.",
  },
  trigger: {
    label: "Trigger",
    icon: Zap,
    meaning: "When the first agent finishes, the second starts with the message below.",
  },
  summon: {
    label: "Summon",
    icon: Workflow,
    meaning: "The first agent starts the second and waits for its answer.",
  },
  message: {
    label: "Message",
    icon: MessageSquare,
    meaning: "The first agent sends the second a note without starting it.",
  },
  webhook: {
    label: "Webhook",
    icon: Webhook,
    meaning: "An outside event starts the second agent.",
  },
};
export const statusColors: Record<Status, string> = {
  Running: "light-dark(#099d73,#3dd6a0)",
  Waiting: "light-dark(#e18b12,#ffbd53)",
  Failed: "light-dark(#ba303b,#ff8b94)",
  Idle: "#9299a5",
};
export type Filters = {
  mine: boolean;
  kind: FactoryFlowType | null;
  service: string | null;
  labels: boolean;
};

type Point = { x: number; y: number };
type Placed = Node & {
  x: number;
  y: number;
  size: number;
  working: number;
  visibility: number;
  /** Where it sits in what holds it, and how far it moves on the map for all of that. */
  position: FactoryPosition;
  area: Point | null;
};
type Positions = Readonly<Record<string, FactoryPosition>>;
type MapProps = {
  place: (node: Node, position: FactoryPosition) => void;
  scope: Node | null;
  enter: (node: Node | null) => void;
  selected: Selection | null;
  select: (selection: Selection | null) => void;
  openPull: (pull: GraphPull) => void;
  activity: ReturnType<typeof useSampleActivity>;
  filters: Filters;
};

const initialView = { x: 0, y: 0, zoom: 1 };

function expansion(zoom: number) {
  return reveal(zoom, 1.14, 1.56);
}

const clamp = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;

/** Spots for teams nobody has placed, from the middle out. A team keeps its spot as others move. */
function mapSpots(keys: readonly string[], saved: Positions): Positions {
  const columns = Math.max(5, Math.ceil(Math.sqrt(keys.length * 2.4)));
  const rows = Math.max(4, Math.ceil((keys.length * 2) / columns));
  const spots = Array.from({ length: columns * rows }, (_, index) => ({
    x: clamp((((index % columns) + 0.5) / columns - 0.5) * 0.96 + 0.5),
    y: clamp(((Math.floor(index / columns) + 0.5) / rows - 0.5) * 0.9 + 0.5),
  })).sort((a, b) => Math.hypot(a.x - 0.5, a.y - 0.5) - Math.hypot(b.x - 0.5, b.y - 0.5));
  // An agent's position is inside its team, so only these keys share the map's scale.
  const taken = keys.flatMap((key) => saved[key] ?? []);
  const free = (spot: FactoryPosition) =>
    taken.every(
      ({ x, y }) => Math.abs(x - spot.x) > 0.7 / columns || Math.abs(y - spot.y) > 0.7 / rows,
    );
  const spare = spots.slice(keys.length).filter(free);
  return Object.fromEntries(
    keys.map((key, index) => {
      const own = spots[index]!;
      return [key, saved[key] ?? (free(own) ? own : (spare.shift() ?? own))];
    }),
  );
}

/** Spots inside a team: three in a triangle, more in staggered rows. */
function teamSpot(index: number, count: number): FactoryPosition {
  if (count <= 3) {
    const step = count === 2 ? 0.4 : 0.28;
    return {
      x: 0.5 + (index - (count - 1) / 2) * step,
      y: count < 3 ? 0.445 : index === 1 ? 0.29 : 0.6,
    };
  }
  const columns = Math.max(2, Math.ceil(count / 5));
  const rows = Math.ceil(count / columns);
  const row = Math.floor(index / columns);
  const inRow = row === rows - 1 ? count - row * columns : columns;
  return {
    x: 0.5 + ((index % columns) - (inRow - 1) / 2) * Math.min(0.56, 0.8 / (columns - 1)),
    // Between the team's name above the map and the controls below it.
    y: 0.485 + (row - (rows - 1) / 2) * Math.min(0.31, 0.66 / (rows - 1)),
  };
}

/** How many of a place's chats are drawn when it is opened. Its panel lists all. */
const CHATS_IN_PLACE = 30;
/** What a tile shows once it is opened. Chats keep their order as they start and stop. */
const shownIn = ({ kind, inside }: Node) =>
  kind === "place"
    ? inside.slice(0, CHATS_IN_PLACE).sort((a, b) => a.key.localeCompare(b.key))
    : inside;
/** What comes out of it when zooming in. Nobody lays out the map for a computer's many chats. */
const spreadOf = ({ kind, inside }: Node) => (kind === "place" ? [] : inside);

function nodeSize(node: Node) {
  const working = node.runs.filter(
    (run) => run.state === "running" || run.state === "starting",
  ).length;
  return { working, size: 40 + 4 * Math.min(working, 4) };
}

function layout(
  nodes: readonly Node[],
  scope: Node | null,
  saved: Positions,
  width: number,
  height: number,
  zoom: number,
): Placed[] {
  const portrait = width < 950;
  const w = Math.min(portrait ? 620 : 1660, width);
  const detail = reveal(zoom, 1.39, 2);
  const h = Math.min(1060, Math.max(height, 705 + 335 * detail));
  const spread = Math.max(1, zoom);
  const progress = expansion(zoom);
  // A chat is gone once it is settled, so it has no place of its own to be dragged to.
  const areaOf = (node: Node, area: Point) => (portrait || node.kind === "chat" ? null : area);
  if (scope) {
    const shown = shownIn(scope);
    const count = shown.length;
    return shown.map((node, index) => {
      const position = saved[node.key] ?? teamSpot(index, count);
      const step = Math.max(0.1, Math.min(0.28, 0.9 / count));
      return {
        ...node,
        position,
        area: areaOf(node, { x: w * spread, y: h * spread }),
        x: portrait ? 0 : (position.x - 0.5) * w * spread,
        y: portrait
          ? (index - (count - 1) / 2) * step * h * spread
          : (position.y - 0.5) * h * spread,
        ...nodeSize(node),
        visibility: 1,
      };
    });
  }

  const spots = mapSpots(
    nodes.map((node) => node.key),
    saved,
  );
  // Phones have no room for the map's own arrangement, so they read it in two lanes.
  const order = [...nodes].sort(
    (a, b) => spots[a.key]!.y - spots[b.key]!.y || spots[a.key]!.x - spots[b.key]!.x,
  );
  const lanes: { nodes: Node[]; top: number; height: number }[] = [];
  let total = 0;
  for (let index = 0; index < order.length; index += 2) {
    const pair = order.slice(index, index + 2);
    const rows = Math.max(3, ...pair.map((node) => spreadOf(node).length));
    lanes.push({ nodes: pair, top: total, height: rows });
    total += rows;
  }
  const unit =
    ((h - 80) / Math.min(24, Math.max(12, total))) * (1 + 0.34 * progress + 1.55 * detail);

  return nodes.flatMap((group): Placed[] => {
    const position = spots[group.key]!;
    const area = areaOf(group, { x: w * spread, y: (h - 70) * spread });
    let x = (position.x - 0.5) * w * spread;
    let y = ((position.y - 0.52) * (h - 70) - 14) * spread;
    if (portrait) {
      const lane = lanes.find((item) => item.nodes.includes(group))!;
      const side = lane.nodes.length === 1 ? 0 : lane.nodes[0] === group ? -0.25 : 0.25;
      x = side * w * (1 + 0.1 * progress) * spread;
      y = ((lane.top + lane.height / 2 - total / 2) * unit - 36) * spread;
    }
    const shown = spreadOf(group);
    const count = shown.length;
    if (!progress || !count)
      return [{ ...group, position, area, x, y, ...nodeSize(group), visibility: 1 }];

    // Each child starts at its parent's position. Flows follow it out.
    const room = { x: w * 0.182 * progress * spread, y: h * 0.387 * progress * spread };
    const children = shown.map((node, index): Placed => {
      const position = saved[node.key] ?? teamSpot(index, count);
      const dx = portrait ? (index % 2 ? 9 : -9) * progress * spread : (position.x - 0.5) * room.x;
      const dy = portrait
        ? (index - (count - 1) / 2) * unit * progress * spread
        : (position.y - 0.445) * room.y;
      return {
        ...node,
        position,
        area: areaOf(node, room),
        x: x + dx,
        y: y + dy,
        ...nodeSize(node),
        visibility: progress,
      };
    });
    if (progress < 1)
      children.unshift({
        ...group,
        position,
        area,
        x,
        y,
        ...nodeSize(group),
        visibility: 1 - progress,
      });
    return children;
  });
}

function linkNodes(graph: Graph, nodes: Placed[]) {
  const byMember = new Map(
    nodes.flatMap((node) => node.members.map((agent) => [agent.id, node] as const)),
  );
  const between = new Map<string, number>();
  return graph.flows.flatMap((flow) => {
    const a = byMember.get(flow.from);
    const b = byMember.get(flow.to);
    if (!a || !b || a === b) return [];
    // Flows between the same two nodes fan out, or they would hide each other.
    const pair = [a.key, b.key].sort().join(" ");
    const count = between.get(pair) ?? 0;
    between.set(pair, count + 1);
    const fan = Math.ceil(count / 2) * (count % 2 ? 1 : -1) * (a.key < b.key ? 1 : -1);
    return [{ a, b, flow, fan }];
  });
}

function route(a: Placed, b: Placed, fan: number, inTeam: boolean) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  // Blend the two curve orientations as the endpoints move apart.
  const ratio = Math.abs(dx) / Math.max(1, Math.abs(dy));
  const vertical = Math.max(0, Math.min(1, (0.6 - ratio) / 0.3));
  const bend =
    Math.min(Math.abs(a.x), Math.abs(b.x)) < 40
      ? 0
      : vertical *
        Math.max(-1, Math.min(1, a.x / 80)) *
        Math.min(85, Math.abs(dy) * 0.29, Math.abs(a.x) * 0.13 + 35);
  const handleX = dx * 0.47 * (1 - vertical);
  const handleY = dy * 0.3 * vertical;
  // Long links cross a lane of nodes. Ease them around its labels as the graph spreads.
  const longLink = Math.max(0, Math.min(1, (Math.abs(dx) - 360) / 115));
  const rising = Math.min(1, Math.max(0, (-dy - 75) / 80));
  // A team's top row has only the edge of the map above it, so its links hang down instead.
  const level = inTeam && a.y + b.y < 0 ? 108 : -108;
  const lift = longLink * (rising * (86 - level) + level);
  const shift = longLink * (1 - 2 * rising) * 114;
  const length = Math.max(1, Math.hypot(dx, dy));
  const sideX = ((-dy / length) * fan * 44) / 0.75;
  const sideY = ((dx / length) * fan * 44) / 0.75;
  const first = { x: a.x + bend + shift + handleX + sideX, y: a.y + handleY + lift + sideY };
  const last = { x: b.x + bend + shift - handleX + sideX, y: b.y - handleY + lift + sideY };
  const path = `M ${a.x} ${a.y} C ${first.x} ${first.y}, ${last.x} ${last.y}, ${b.x} ${b.y}`;
  const arrow = (distance: number) => {
    const length = 0.75 * Math.hypot(dx + last.x - first.x, dy + last.y - first.y);
    const t = 0.5 + Math.min(0.32, distance / Math.max(1, length));
    const s = 1 - t;
    function point(start: number, c1: number, c2: number, end: number) {
      return start * s ** 3 + 3 * c1 * s * s * t + 3 * c2 * s * t * t + end * t ** 3;
    }
    function tangent(start: number, c1: number, c2: number, end: number) {
      return s * s * (c1 - start) + 2 * s * t * (c2 - c1) + t * t * (end - c2);
    }
    const angle =
      (Math.atan2(tangent(a.y, first.y, last.y, b.y), tangent(a.x, first.x, last.x, b.x)) * 180) /
      Math.PI;
    return `translate(${point(a.x, first.x, last.x, b.x)} ${point(a.y, first.y, last.y, b.y)}) rotate(${angle})`;
  };
  return {
    path,
    arrow,
    x: (a.x + b.x) / 2 + (bend + shift + sideX) * 0.75,
    y: (a.y + b.y) / 2 + (lift + sideY) * 0.75,
  };
}

// Reserve room for node badges and earlier labels before placing each wire caption.
function placeWires(
  nodes: Placed[],
  links: ReturnType<typeof linkNodes>,
  labels: boolean,
  inTeam: boolean,
) {
  const reserved = nodes.map((node) => ({ x: node.x, y: node.y, halfWidth: 98, halfHeight: 50 }));
  return links.map((link) => {
    const { a, b, fan } = link;
    const curve = route(a, b, fan, inTeam);
    const fits = (width: number) =>
      reserved.every(
        (rect) =>
          Math.abs(rect.y - curve.y) > rect.halfHeight + 15 ||
          Math.abs(rect.x - curve.x) > rect.halfWidth + width / 2 + 4,
      );
    const width = labels && fits(84) ? 84 : fits(22) ? 22 : 0;
    if (width) reserved.push({ x: curve.x, y: curve.y, halfWidth: width / 2, halfHeight: 14 });
    return { ...link, curve, width };
  });
}

function Wire({
  a,
  b,
  flow,
  label: name,
  pulse,
  active,
  muted,
  curve,
  width,
  open,
}: {
  a: Placed;
  b: Placed;
  flow: Flow;
  label: string;
  pulse: string | undefined;
  active: boolean;
  muted: boolean;
  curve: ReturnType<typeof route>;
  width: number;
  open: () => void;
}) {
  const { path, arrow, x, y } = curve;
  const { icon: Icon, label: kind } = flowKinds[flow.type];
  const label = width === 84;
  const space = Math.max(Math.abs(a.x - b.x) - 195, Math.abs(a.y - b.y) - 100);
  return (
    <g
      className="wire cursor-pointer outline-none"
      data-active={active}
      opacity={(muted ? 0.08 : pulse ? 1 : 0.55) * Math.min(a.visibility, b.visibility)}
      onClick={open}
      role="button"
      tabIndex={0}
      aria-label={kind + " · " + name}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      }}
    >
      <path d={path} fill="none" stroke="transparent" strokeWidth="24" />
      <path
        className="trace"
        d={path}
        stroke="var(--color-wire)"
        strokeWidth="1.25"
        fill="none"
        strokeDasharray={flow.type === "message" ? "5 5" : undefined}
      />
      {!muted && pulse && (
        <path
          key={pulse}
          className="graph-signal pointer-events-none"
          d={path}
          pathLength={100}
          fill="none"
          stroke="var(--color-accent)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray="8 100"
        />
      )}
      {space > width + 35 && (
        <g
          transform={arrow(Math.abs(a.x - b.x) < Math.abs(a.y - b.y) * 0.45 ? 32 : width / 2 + 12)}
        >
          <path
            d="M -4 -3 l 4 3 -4 3"
            stroke="var(--color-muted)"
            strokeWidth={1.4}
            fill="none"
            strokeLinecap="round"
          />
        </g>
      )}
      {width > 0 && (
        <g className="wire-label" transform={`translate(${x} ${y})`}>
          <rect
            x={-width / 2}
            y="-13"
            width={width}
            height="26"
            rx="13"
            fill="var(--color-canvas)"
            stroke="var(--color-line)"
          />
          <Icon x={label ? -34 : -6} y={-6} size={12} strokeWidth={1.8} className="text-muted" />
          {label && (
            <text
              x="8"
              y="4"
              textAnchor="middle"
              fontSize="11"
              fontWeight="500"
              fill="var(--color-muted)"
            >
              {kind}
            </text>
          )}
        </g>
      )}
    </g>
  );
}

function GraphNode({
  node,
  open,
  expand,
  selected,
  muted,
  zoom,
  compact,
  movable,
  showActivity,
  sample,
  playing,
  openPull,
  sessions,
  role,
}: {
  node: Placed;
  open: () => void;
  expand: () => void;
  selected: boolean;
  muted: boolean;
  zoom: number;
  compact: boolean;
  movable: boolean;
  showActivity: boolean;
  sample: SampleRun | undefined;
  playing: boolean;
  openPull: MapProps["openPull"];
  sessions: Sessions;
  /** Its part in the flow open in the panel. */
  role: "When" | "Runs" | "Then" | undefined;
}) {
  const factory = useFactory();
  const { graph, viewer } = factory;
  const { size, members } = node;
  const cluster = node.kind === "team" || node.kind === "place";
  const offline = node.kind === "place" && graph.places.get(node.id)?.status?.online === false;
  const vercel = node.kind === "place" && isVercel(graph.definitions, node.id);
  const project = useProjectTitle();
  const waiting = waitingIn(node);
  const mine = waitingOn(node, viewer).length > 0;
  const status = sample && !sample.merged ? "Running" : nodeStatus(node);
  const owner = members.find((agent) => agent.id === waiting[0]?.agent)?.owner;
  const working = node.kind === "chat" ? 0 : node.working;
  const warning = members.map((agent) => agentWarning(agent, factory)).find(Boolean);
  const pulls = muted ? [] : linkedPulls(node, factory.server, sessions);
  // Subscribe to thread detail only on visible, expanded leaves.
  const thread =
    showActivity && !cluster && !muted
      ? node.runs.find(
          (run) => run.environment === factory.server && run.thread && sessions.has(run.thread),
        )?.thread
      : undefined;
  const session = thread && sessions.get(thread);
  const mark = serviceMark(node);
  const logos = integrations(graph, node)
    .map((id) => graph.definitions.services[id]!.name)
    .filter(
      (tool) => tool !== "OpenAI" && tool !== "Anthropic" && tool !== "Agents" && tool !== mark,
    );
  return (
    <div
      className="graph-node group/node absolute -translate-x-1/2 -translate-y-1/2 hover:z-10 focus-within:z-10"
      style={{
        left: node.x,
        top: node.y,
        width: (node.kind === "chat" ? 168 : 138) + size,
        height: size + 20,
        color: node.color,
        opacity: (muted ? 0.23 : 1) * node.visibility,
        scale:
          (0.4 + 0.6 * node.visibility) *
          (compact ? 1 - 0.26 * expansion(zoom) + 0.34 * Math.min(1, Math.max(0, zoom - 2)) : 1),
      }}
      inert={node.visibility < 0.5}
    >
      <button
        type="button"
        data-node={node.key}
        data-running={status === "Running"}
        className={`node-tile relative flex size-full items-center gap-3 px-2 text-left ${movable ? "cursor-grab active:cursor-grabbing" : ""}`}
        aria-label={
          node.name +
          ", " +
          (offline ? "offline" : status.toLowerCase()) +
          (mine ? ", needs you" : "") +
          (warning ? ", " + warning : "") +
          (cluster ? `, open ${node.kind} details` : "")
        }
        style={{ "--node-color": node.color } as React.CSSProperties}
        aria-pressed={selected}
        onClick={open}
        onDoubleClick={expand}
      >
        <span className="relative shrink-0">
          <Identity node={node} size={size} tile />
          <span
            className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-canvas"
            style={{ background: statusColors[status] }}
          />
        </span>
        <span className="min-w-0 flex-1">
          <span
            className={`node-name font-semibold tracking-tight ${node.kind === "chat" ? "line-clamp-2 text-xs leading-4 wrap-anywhere" : "block truncate text-sm leading-5"}`}
          >
            {node.name}
          </span>
          <span
            className={`flex h-4 items-center gap-2 ${node.kind === "chat" ? "mt-0.5" : "mt-1"}`}
          >
            {vercel ? (
              <span className="truncate text-xs font-medium text-muted">
                {offline ? "Offline" : "Vercel project"}
              </span>
            ) : cluster ? (
              <span className="flex items-center gap-1 text-xs font-medium text-muted">
                {node.kind === "place" ? <MessagesSquare size={12} /> : <Layers size={12} />}
                {offline ? "Offline" : node.inside.length}
              </span>
            ) : null}
            {node.kind === "chat" && (
              <span className="truncate text-[11px] text-muted">{project(node.runs[0]!)}</span>
            )}
            {logos.slice(0, 2).map((tool) => (
              <IntegrationIcon key={tool} name={tool} size={14} />
            ))}
            {logos.length > 2 && (
              <span className="text-[10px] text-muted">+{logos.length - 2}</span>
            )}
          </span>
        </span>
        {waiting.length > 0 && (
          <span
            className={`absolute -top-4 left-2 flex h-6 max-w-full items-center gap-1.5 rounded-full px-2 text-[11px] font-semibold whitespace-nowrap ${mine ? "bg-notice text-warning" : "bg-canvas text-muted"}`}
          >
            <Hand size={13} />
            <span className="truncate">
              {mine ? "You" : owner ? personName(graph, owner).split(" ")[0] : "Waiting"}
            </span>
          </span>
        )}
        {role && waiting.length === 0 && (
          <span className="absolute -top-4 left-2 text-[10.5px] font-semibold tracking-[.08em] text-muted uppercase">
            {role}
          </span>
        )}
        {(working > 0 || warning) && (
          <span className="absolute right-1.5 -bottom-2.5 flex items-center gap-1 rounded-md bg-canvas px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-ink">
            {warning && <TriangleAlert size={12} className="text-warning" />}
            {working > 0 && working + " running"}
          </span>
        )}
      </button>
      <div
        className={`absolute top-full left-2 flex w-[calc(100%-1rem)] flex-col items-start gap-0.5 text-ink ${working > 0 ? "mt-3" : ""}`}
      >
        {sample && !muted && (
          <SampleActivity
            key={sample.number}
            run={sample}
            playing={playing}
            zoom={zoom}
            open={() => openPull({ sample })}
          />
        )}
        {pulls.length > 0 && (
          <LinkedPullBadge
            pulls={pulls}
            expanded={!!session && zoom > 1.5}
            open={() => openPull({ pulls, current: pulls[0]! })}
          />
        )}
        {session && zoom > 1.5 ? (
          <SessionActivity session={session} pulls={pulls} zoom={zoom} />
        ) : (
          session && <FileActivity session={session} />
        )}
      </div>
    </div>
  );
}

export function FactoryMap({
  place,
  scope,
  enter,
  selected,
  select,
  filters,
  openPull,
  activity,
}: MapProps) {
  const { graph, viewer, canEdit, environmentId, server } = useFactory();
  const samples = new Map<string, SampleRun>(activity.runs.map((run) => [run.agent, run]));
  const shells = useQuietThreadShells();
  const sessions = new Map(
    shells
      .filter((session) => session.environmentId === environmentId)
      .map((session) => [session.id, session]),
  );
  const canvas = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const moved = useRef(false);
  const dragging = useRef<string | null>(null);
  const [drag, setDrag] = useState<{ key: string; position: FactoryPosition } | null>(null);
  const [bounds, setBounds] = useState({ width: 1200, height: 760 });
  const [view, setView] = useState(initialView);
  const target = useRef(initialView);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  function moveCamera(next: typeof initialView, animate = false) {
    target.current = next;
    if (!animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      setView(next);
      return;
    }
    // Track the latest wheel or pinch target with one animation loop.
    if (frame.current) return;
    let current = view;
    let last: number | undefined;
    function tick(now: number) {
      const goal = target.current;
      const amount = 1 - Math.exp(-(last === undefined ? 16 : Math.max(0, now - last)) / 52);
      last = now;
      current = {
        zoom: current.zoom + (goal.zoom - current.zoom) * amount,
        x: current.x + (goal.x - current.x) * amount,
        y: current.y + (goal.y - current.y) * amount,
      };
      if (
        Math.abs(current.zoom - goal.zoom) < 0.001 &&
        Math.hypot(current.x - goal.x, current.y - goal.y) < 0.25
      ) {
        setView(goal);
        frame.current = 0;
        return;
      }
      setView(current);
      frame.current = requestAnimationFrame(tick);
    }
    frame.current = requestAnimationFrame(tick);
  }
  const { width, height } = bounds;
  // A laptop with the chat docked still has room for the saved layout and drag handles.
  const landscape = width >= 700;
  const fit = Math.max(
    0.1,
    landscape ? Math.min(1, width / 1220, height / 705) : Math.min(1, width / 462, height / 940),
  );
  const saved = graph.definitions.layout;
  const layoutAt = (zoom: number) =>
    layout(
      graph.nodes,
      scope,
      drag ? { ...saved, [drag.key]: drag.position } : saved,
      landscape ? width / fit : Math.min(820, width / fit),
      height / fit,
      zoom,
    );
  const nodes = layoutAt(view.zoom);
  function center(node: Placed, zoom: number) {
    const offset = 80 * reveal(zoom, 1.5, 2.3) + 35 * reveal(zoom, 2.3, 4.3);
    moveCamera({ zoom, x: -node.x * fit, y: -(node.y + offset) * fit }, true);
  }
  function pulse(flow: Flow) {
    if (activity.playing) {
      const outgoing = samples.get(flow.from);
      const incoming = samples.get(flow.to);
      if (incoming?.age === 0) return "start-" + incoming.number;
      if (outgoing && [5, 12, 15].includes(outgoing.age))
        return outgoing.number + "-" + outgoing.age;
    }
    if (flow.type !== "summon") return;
    const parents = graph.agents.get(flow.from)?.runs;
    for (const run of graph.agents.get(flow.to)?.runs ?? []) {
      if (run.environment !== server || !run.thread || run.state !== "running") continue;
      const session = sessions.get(run.thread);
      const parent = session?.delegatedFrom;
      if (
        parent?.environmentId === environmentId &&
        parents?.some((item) => item.environment === server && item.thread === parent.threadId)
      )
        return run.id;
    }
  }
  const links = linkNodes(graph, nodes);
  const [hover, setHover] = useState<string | null>(null);
  const small = width < 960 || height < 560;
  const pendingClick = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(pendingClick.current), []);
  const { zoom } = view;
  const scale = Math.min(zoom, 1) * fit;
  const wires = placeWires(nodes, links, zoom >= 0.95 && !small, scope !== null);
  const selectedNode = selected && "node" in selected ? nodeAt(graph, selected.node) : null;
  const active = (node: Node) =>
    selectedNode !== null &&
    (selectedNode.key === node.key ||
      selectedNode.key === node.within ||
      selectedNode.within === node.key);
  // A chosen flow keeps its agents and the steps after it in view and dims the rest.
  const chosen =
    selected && "flow" in selected ? graph.flows.find(({ id }) => id === selected.flow) : undefined;
  const following = chosen
    ? graph.flows.filter((flow) => flow.from === chosen.to && flow.id !== chosen.id)
    : [];
  const inSlice = new Set([chosen?.id, ...following.map(({ id }) => id)]);
  const roleOf = (node: Node) => {
    if (!chosen) return undefined;
    const ids = node.members.map(({ id }) => id);
    if (ids.includes(chosen.to)) return "Runs";
    if (ids.includes(chosen.from)) return "When";
    if (following.some(({ to }) => ids.includes(to))) return "Then";
    return undefined;
  };
  const mine = (node: Node) => waitingOn(node, viewer).length > 0;
  const involved = (node: Node) =>
    !filters.service || integrations(graph, node).includes(filters.service);
  const relevant = (node: Placed) =>
    involved(node) &&
    (!filters.kind ||
      links.some(
        (link) => link.flow.type === filters.kind && (link.a === node || link.b === node),
      ));

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setBounds({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(canvas.current!);
    return () => observer.disconnect();
  }, []);

  function zoomIn(factor: number, x = 0, y = 0) {
    const previous = target.current;
    const zoom = Math.min(4.5, previous.zoom * factor);
    if (zoom <= 1.5) {
      zoomAt(factor, x, y);
      return;
    }
    const distance = (node: Placed) =>
      Math.hypot(
        previous.x + (node.x * fit * previous.zoom) / zoom,
        previous.y + (node.y * fit * previous.zoom) / zoom,
      );
    const nearest = layoutAt(zoom)
      .filter(
        (node) =>
          (node.kind === "agent" || node.kind === "chat") &&
          involved(node) &&
          (!filters.mine || mine(node)) &&
          (!filters.kind ||
            graph.flows.some(
              (flow) =>
                flow.type === filters.kind && (flow.from === node.id || flow.to === node.id),
            )) &&
          (node.runs.length > 0 || samples.has(node.id)),
      )
      .sort((a, b) => distance(a) - distance(b))[0];
    if (nearest && distance(nearest) < Math.max(width, height) / 2) center(nearest, zoom);
    else zoomAt(factor, x, y);
  }

  function zoomAt(factor: number, x = 0, y = 0) {
    const previous = target.current;
    const next = previous.zoom * factor;
    if (next < 0.68 && scope) {
      enter(null);
      return;
    }
    const scale = Math.max(0.56, Math.min(next, 4.5));
    if (scale === previous.zoom) return;
    const ratio = scale / previous.zoom;
    const nextView = {
      zoom: scale,
      x: x - (x - previous.x) * ratio,
      y: y - (y - previous.y) * ratio,
    };
    // Vertical spacing grows to fit worker nodes. Keep the agent under the pointer anchored.
    if (Math.max(previous.zoom, scale) > 1.39 && Math.min(previous.zoom, scale) < 2) {
      const distance = (node: Placed) =>
        Math.hypot(previous.x + node.x * fit - x, previous.y + node.y * fit - y);
      const anchor = layoutAt(previous.zoom).sort((a, b) => distance(a) - distance(b))[0];
      const match = anchor && layoutAt(scale).find((node) => node.key === anchor.key);
      if (anchor && match) {
        nextView.x += (anchor.x * ratio - match.x) * fit;
        nextView.y += (anchor.y * ratio - match.y) * fit;
      }
    }
    moveCamera(nextView, true);
  }

  useEffect(() => {
    const element = canvas.current!;
    function wheel(event: WheelEvent) {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const factor = Math.exp(-event.deltaY * (event.ctrlKey ? 0.012 : 0.002));
      const x = event.clientX - rect.left - width / 2;
      const y = event.clientY - rect.top - height / 2;
      if (factor > 1 && Math.hypot(x, y) < 60) zoomIn(factor, x, y);
      else zoomAt(factor, x, y);
    }
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  });

  return (
    <div className="factory-map relative h-full min-w-0 flex-1 overflow-hidden bg-canvas">
      <div
        ref={canvas}
        className="map absolute inset-0 touch-none select-none active:cursor-grabbing"
        data-labels={filters.labels}
        style={{
          backgroundPosition: `calc(50% + ${view.x}px) calc(50% + ${view.y}px)`,
          backgroundSize: `${23 * zoom}px ${23 * zoom}px`,
        }}
        onPointerOver={(e) =>
          setHover((e.target as Element).closest<HTMLElement>("[data-node]")?.dataset.node ?? null)
        }
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          if (!pointers.current.size) {
            moved.current = false;
            moveCamera(view);
          }
          dragging.current = pointers.current.size
            ? null
            : ((e.target as Element).closest<HTMLElement>("[data-node]")?.dataset.node ?? null);
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }}
        onPointerMove={(e) => {
          const previous = pointers.current.get(e.pointerId);
          if (!previous) return;
          const dx = e.clientX - previous.x,
            dy = e.clientY - previous.y;
          if (!moved.current && Math.hypot(dx, dy) < 4) return;
          window.clearTimeout(pendingClick.current);
          moved.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)?.[1];
          if (other) {
            const rect = e.currentTarget.getBoundingClientRect();
            zoomAt(
              Math.hypot(e.clientX - other.x, e.clientY - other.y) /
                Math.max(1, Math.hypot(previous.x - other.x, previous.y - other.y)),
              (other.x + e.clientX) / 2 - rect.left - width / 2,
              (other.y + e.clientY) / 2 - rect.top - height / 2,
            );
          } else {
            const node = canEdit && nodes.find((item) => item.key === dragging.current);
            if (node && node.area) {
              setDrag({
                key: node.key,
                position: {
                  x: Math.min(1, Math.max(0, node.position.x + dx / scale / node.area.x)),
                  y: Math.min(1, Math.max(0, node.position.y + dy / scale / node.area.y)),
                },
              });
            } else moveCamera({ ...view, x: target.current.x + dx, y: target.current.y + dy });
          }
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }}
        onPointerUp={(e) => {
          pointers.current.delete(e.pointerId);
          const node = drag && nodeAt(graph, drag.key);
          if (node) place(node, { x: clamp(drag.position.x), y: clamp(drag.position.y) });
          setDrag(null);
        }}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          setDrag(null);
        }}
        onPointerLeave={(e) => {
          setHover(null);
          pointers.current.delete(e.pointerId);
        }}
        onClickCapture={(e) => {
          if (moved.current && e.detail) e.stopPropagation();
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) select(null);
        }}
      >
        <div
          className="absolute top-1/2 left-1/2"
          style={{ transform: `translate(${view.x}px,${view.y}px) scale(${scale})` }}
        >
          <svg className="pointer-events-none absolute overflow-visible" width="1" height="1">
            <g className="pointer-events-auto">
              {wires.map(({ a, b, flow, curve, width }) => (
                <Wire
                  key={flow.id}
                  a={a}
                  b={b}
                  flow={flow}
                  pulse={pulse(flow)}
                  label={agentName(graph, flow.from) + " → " + agentName(graph, flow.to)}
                  active={
                    hover
                      ? a.key === hover || b.key === hover
                      : !!selected &&
                        ("flow" in selected ? inSlice.has(flow.id) : active(a) || active(b))
                  }
                  muted={
                    !!(
                      (chosen && !inSlice.has(flow.id)) ||
                      (!involved(a) && !involved(b)) ||
                      (filters.mine && !mine(a) && !mine(b)) ||
                      (filters.kind && filters.kind !== flow.type)
                    )
                  }
                  curve={curve}
                  width={width}
                  open={() => select({ flow: flow.id })}
                />
              ))}
            </g>
          </svg>
          {nodes.map((node) => (
            <GraphNode
              key={node.key}
              node={node}
              sessions={sessions}
              sample={node.members.map((member) => samples.get(member.id)).find(Boolean)}
              playing={activity.playing}
              openPull={(pull) => {
                window.clearTimeout(pendingClick.current);
                openPull(pull);
              }}
              zoom={zoom}
              compact={!landscape && !scope}
              movable={canEdit && node.area !== null}
              showActivity={
                (zoom > 1.5 || hover === node.key) &&
                Math.abs(view.x + node.x * scale) < width / 2 + 160 * scale &&
                Math.abs(view.y + (node.y + 115) * scale) < height / 2 + 155 * scale
              }
              selected={active(node) || roleOf(node) === "Runs"}
              role={roleOf(node)}
              muted={
                (filters.mine && !mine(node)) || !relevant(node) || (!!chosen && !roleOf(node))
              }
              open={() => {
                window.clearTimeout(pendingClick.current);
                if (node.inside.length === 0) select({ node: node.key });
                else
                  pendingClick.current = window.setTimeout(() => select({ node: node.key }), 320);
              }}
              expand={() => {
                window.clearTimeout(pendingClick.current);
                if (node.inside.length > 0) enter(node);
              }}
            />
          ))}
        </div>
      </div>
      {scope && (
        <button
          className="floating absolute top-4 left-4 flex items-center gap-2 px-3 py-2"
          onClick={() => enter(null)}
        >
          <ArrowLeft size={15} /> Organization <ChevronRight size={13} />
          {scope.name}
          {scope.kind === "place" && scope.inside.length > CHATS_IN_PLACE && (
            <span className="text-muted">
              · {CHATS_IN_PLACE} of {scope.inside.length} chats
            </span>
          )}
        </button>
      )}
      <div className={`absolute left-4 ${scope ? "top-16" : "top-4"}`}>
        <SampleControls activity={activity} />
      </div>
      <div className="absolute bottom-4 left-4 flex items-center rounded-lg bg-canvas p-1">
        <button className="tool" aria-label="Zoom out" onClick={() => zoomAt(1 / 1.2)}>
          <Minus />
        </button>
        <button
          className="w-14 text-xs font-medium tabular-nums"
          aria-label="Reset zoom"
          onClick={() => moveCamera(initialView, true)}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button className="tool" aria-label="Zoom in" onClick={() => zoomIn(1.2)}>
          <Plus />
        </button>
        <span className="mx-1 h-4 w-px bg-line" />
        <button className="segment" onClick={() => moveCamera(initialView, true)}>
          <RotateCcw size={14} /> Reset
        </button>
      </div>
      <div className="pointer-events-none absolute bottom-8 left-1/2 hidden -translate-x-1/2 gap-5 text-xs text-muted @[840px]:flex">
        {Object.entries(statusColors).map(([status, color]) => (
          <span className="flex items-center gap-2" key={status}>
            <span className="size-1.5 rounded-full" style={{ background: color }} />
            {status}
          </span>
        ))}
      </div>
      {!small && (zoom !== 1 || view.x !== 0 || view.y !== 0) && (
        <button
          className="floating absolute right-5 bottom-5 overflow-hidden"
          aria-label="Recenter map"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            moveCamera({
              zoom,
              x: zoom * width * (0.5 - (e.clientX - rect.left) / rect.width),
              y: zoom * height * (0.5 - (e.clientY - rect.top) / rect.height),
            });
          }}
        >
          <svg
            width="132"
            height="76"
            viewBox={[-width / 2, -height / 2, width, height]
              .map((n) => (n * zoom) / scale)
              .join(" ")}
            preserveAspectRatio="none"
          >
            {wires.map(({ curve, flow }) => (
              <path
                key={flow.id}
                d={curve.path}
                fill="none"
                stroke="var(--color-wire)"
                strokeWidth={7}
              />
            ))}
            {nodes.map((node) => (
              <circle
                key={node.key}
                cx={node.x}
                cy={node.y}
                opacity={node.visibility}
                r={node.size * 0.21}
                fill={node.color}
              />
            ))}
            <rect
              x={(-width / 2 - view.x) / scale}
              y={(-height / 2 - view.y) / scale}
              width={width / scale}
              height={height / scale}
              stroke="#858d9a"
              strokeWidth={10}
              fill="#a4d6ff09"
            />
          </svg>
        </button>
      )}
    </div>
  );
}
