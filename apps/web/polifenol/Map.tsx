import { useGT } from "gt-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  ChevronRight,
  Hand,
  Layers,
  RotateCcw,
  MessageSquare,
  Minus,
  MousePointer2,
  Plus,
  Webhook,
  Workflow,
  Zap,
} from "lucide-react";
import {
  type Decisions,
  type EventKind,
  type Flow,
  type Node,
  type Person,
  type PullRequest,
  type Selection,
  events,
  factory,
  groupOf,
  integrations,
  nodeFor,
  nodeStatus,
  openPulls,
  pending,
  team,
} from "./factory";
import type { Access, Provider } from "./permissions";
import { PullRequestGlyph } from "../src/components/pullRequest/pullRequestIcons";
import { Identity, IntegrationIcon, PullButton } from "./Identity";

export const eventIcons = {
  Webhook,
  Message: MessageSquare,
  Handoff: ArrowLeftRight,
  Trigger: Zap,
  Summon: Workflow,
};
export const statusColors = {
  Running: "light-dark(#099d73,#3dd6a0)",
  Waiting: "light-dark(#e18b12,#ffbd53)",
  Idle: "#9299a5",
};
export type Filters = {
  mine: boolean;
  kind: EventKind | null;
  integration: Provider | null;
  cursors: boolean;
  labels: boolean;
};

type Point = { x: number; y: number };
type Placed = Node & { size: number; visibility: number };
type MapProps = {
  preview: Flow | null;
  nextRequest: string | undefined;
  startView?: typeof initialView;
  onViewChange: (view: typeof initialView) => void;
  access: Access;
  focusedPull: PullRequest | null;
  openPull: (pr: PullRequest) => void;
  offsets: Record<string, Point>;
  move: (name: string, delta: Point) => void;
  resetLayout: () => void;
  scope: Node | null;
  enter: (node: Node | null) => void;
  selected: Selection | null;
  select: (selection: Selection | null, tab?: string) => void;
  viewer: Person;
  decisions: Decisions;
  filters: Filters;
};

export const initialView = { x: 0, y: 0, zoom: 1 };

function expansion(zoom: number) {
  const t = Math.min(1, Math.max(0, (zoom - 1.14) / 0.42));
  return t * t * (3 - 2 * t);
}

function layout(scope: Node | null, width: number, height: number, zoom: number): Placed[] {
  const portrait = width < 950;
  const w = Math.min(portrait ? 620 : 1660, width);
  const h = Math.min(1060, height);
  const spread = Math.max(1, zoom);

  const progress = expansion(zoom);
  const sizeFor = (node: Node) => 42 + 5 * Math.min(openPulls(node).length, 4);
  if (scope) {
    const positions = portrait
      ? ([
          [0, -0.28],
          [0, 0],
          [0, 0.28],
        ] as const)
      : ([
          [-0.28, 0.1],
          [0, -0.21],
          [0.28, 0.1],
        ] as const);
    return scope.members.map((member, i) => {
      const [x, y] = positions[i]!;
      const node = nodeFor(member.name);
      return {
        ...node,
        x: x * w * spread,
        y: y * h * spread,
        size: sizeFor(node),
        visibility: 1,
      };
    });
  }
  // Read across each row on desktops and down two lanes on phones.
  const lanes = [
    ["Support", "Commerce"],
    ["Growth", "Finance"],
    ["Data", "Product"],
    ["Slack Intake", "Orchestrator"],
    ["GitHub Sync", "Engineering"],
    ["Cyber Security", "Infrastructure"],
    ["QA Agent", "Reliability"],
    ["Release Manager"],
  ];
  return factory.flatMap((group) => {
    const cluster = group.members.length > 1;
    const lane = lanes.findIndex((pair) => pair.includes(group.name));
    const x = portrait
      ? (lanes[lane]?.[0] === group.name ? -0.25 : 0.25) * w * (1 + 0.1 * progress)
      : (group.x - 0.5) * w * spread;
    const y =
      (portrait
        ? ((lane + 0.5) / lanes.length - 0.5) * (h - 80) * (1 + 0.34 * progress) - 36
        : (group.y - 0.52) * (h - 70) - 14) * spread;
    const size = sizeFor(group);
    if (!cluster || !progress) return [{ ...group, x, y, size, visibility: 1 }];

    // Each child starts at its parent's position. Event endpoints follow it out.
    const children = group.members.map((agent, index) => {
      const dx = portrait ? (index === 1 ? 9 : -9) : (index - 1) * w * 0.051;
      const dy = portrait
        ? ((index - 1) * (h - 80) * (1 + 0.34 * progress)) / 24
        : (index === 1 ? -1 : 1) * h * 0.06;
      const node = nodeFor(agent.name);
      return {
        ...node,
        x: x + dx * progress * spread,
        y: y + dy * progress * spread,
        size: sizeFor(node),
        visibility: progress,
      };
    });
    if (progress < 1) children.unshift({ ...group, x, y, size, visibility: 1 - progress });
    return children;
  });
}

function linkNodes(nodes: Placed[], flows: Flow[]) {
  const byMember = new Map(
    nodes.flatMap((node) => node.members.map((agent) => [agent.name, node] as const)),
  );
  return flows.flatMap((event) => {
    const a = byMember.get(event.from);
    const b = byMember.get(event.to);
    return a && b && a !== b ? [{ a, b, event }] : [];
  });
}

function route(a: Placed, b: Placed) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  // Blend the two curve orientations as the endpoints move apart.
  const ratio = Math.abs(dx) / Math.max(1, Math.abs(dy));
  const vertical = Math.max(0, Math.min(1, (0.6 - ratio) / 0.3));
  const bend =
    a.name === "Orchestrator" || b.name === "Orchestrator"
      ? 0
      : vertical *
        Math.max(-1, Math.min(1, a.x / 80)) *
        Math.min(85, Math.abs(dy) * 0.29, Math.abs(a.x) * 0.13 + 35);
  const handleX = dx * 0.47 * (1 - vertical);
  const handleY = dy * 0.3 * vertical;
  // Long links cross a lane of nodes. Ease them around its labels as the graph spreads.
  const longLink = Math.max(0, Math.min(1, (Math.abs(dx) - 360) / 115));
  const rising = Math.min(1, Math.max(0, (-dy - 75) / 80));
  const lift = longLink * (rising * 194 - 108);
  const shift = longLink * (1 - 2 * rising) * 114;
  const first = { x: a.x + bend + shift + handleX, y: a.y + handleY + lift };
  const last = { x: b.x + bend + shift - handleX, y: b.y - handleY + lift };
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
    x: (a.x + b.x) / 2 + (bend + shift) * 0.75,
    y: (a.y + b.y) / 2 + lift * 0.75,
  };
}

// Reserve room for node badges and earlier labels before placing each wire caption.
function placeWires(nodes: Placed[], links: ReturnType<typeof linkNodes>, labels: boolean) {
  const reserved = nodes.map((node) => ({ x: node.x, y: node.y, halfWidth: 98, halfHeight: 50 }));
  return links.map((link) => {
    const { a, b } = link;
    const curve = route(a, b);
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
  event,
  active,
  muted,
  curve,
  width,
  open,
}: {
  a: Placed;
  b: Placed;
  event: Flow;
  active: boolean;
  muted: boolean;
  curve: ReturnType<typeof route>;
  width: number;
  open: () => void;
}) {
  const { path, arrow, x, y } = curve;
  const Icon = eventIcons[event.kind];
  const label = width === 84;
  const space = Math.max(Math.abs(a.x - b.x) - 195, Math.abs(a.y - b.y) - 100);
  return (
    <g
      className="wire cursor-pointer outline-none"
      data-active={active}
      opacity={
        (muted ? 0.12 : 0.65) * (groupOf(event.from) === groupOf(event.to) ? a.visibility : 1)
      }
      onClick={open}
      role="button"
      tabIndex={0}
      aria-label={event.kind + " · " + event.from + " → " + event.to}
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
        strokeWidth="1.45"
        fill="none"
        strokeDasharray={event.kind === "Message" ? "5 5" : undefined}
      />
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
              {event.kind}
            </text>
          )}
        </g>
      )}
    </g>
  );
}

function GraphNode({
  access,
  node,
  open,
  expand,
  selected,
  muted,
  decisions,
  viewer,
  zoom,
  compact,
  nextRequest,
  focusedPull,
  openPull,
  select,
}: {
  node: Placed;
  open: () => void;
  expand: () => void;
  selected: boolean;
  muted: boolean;
  decisions: Decisions;
  viewer: Person;
  zoom: number;
  compact: boolean;
  nextRequest: MapProps["nextRequest"];
  select: MapProps["select"];
  access: Access;
  focusedPull: PullRequest | null;
  openPull: (pr: PullRequest) => void;
}) {
  const gt = useGT();
  const { size, members } = node;
  const cluster = members.length > 1;
  const mine = pending(node, decisions, viewer)[0];
  const isNext = mine && mine.name === nextRequest;
  const status = nodeStatus(node, decisions);
  const logos = integrations(node, access).filter(
    (tool) =>
      tool !== "OpenAI" &&
      tool !== "Anthropic" &&
      tool !== "Agents" &&
      !(node.name === "Slack Intake" && tool === "Slack") &&
      !(node.name === "GitHub Sync" && tool === "GitHub"),
  );
  const prs = openPulls(node);
  const working = members.find((member) => member.name === focusedPull?.activeAgent);
  const disabled = node.visibility < 0.5;
  return (
    <div
      className="graph-node group absolute -translate-x-1/2 -translate-y-1/2 hover:z-10 focus-within:z-10"
      style={{
        left: node.x,
        top: node.y,
        width: 138 + size,
        height: size + 20,
        color: node.color,
        opacity: (muted ? 0.23 : 1) * node.visibility,
        scale: (0.4 + 0.6 * node.visibility) * (compact ? 1 - 0.26 * expansion(zoom) : 1),
      }}
      inert={disabled}
    >
      <button
        type="button"
        data-node={node.name}
        className={`node-tile relative flex size-full cursor-grab items-center gap-2.5 px-2 text-left active:cursor-grabbing ${cluster ? "cluster" : ""}`}
        aria-label={
          node.name +
          ", " +
          prs.length +
          " open PRs" +
          (mine ? ", needs you" : "") +
          (cluster ? ", open cluster details" : "")
        }
        style={{
          color: node.color,
          outlineColor: focusedPull && prs.includes(focusedPull) ? focusedPull.color : undefined,
        }}
        aria-pressed={selected}
        onClick={open}
        onDoubleClick={expand}
      >
        <span
          className="node-mark relative grid shrink-0 place-items-center"
          style={{ width: size, height: size, background: node.color }}
        >
          <Identity node={node} size={size} tile />
          <span
            className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-panel"
            style={{ background: statusColors[status] }}
            aria-label={status}
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold leading-5 tracking-tight whitespace-nowrap text-ink">
            {node.name}
          </span>
          <span className="mt-1 flex h-4 items-center gap-1.5">
            {cluster && (
              <span className="mr-0.5 flex items-center gap-1 border-r border-line pr-1.5 text-[11px] font-medium text-muted">
                <Layers size={12} />
                {members.length}
              </span>
            )}
            {logos.slice(0, 2).map((tool) => (
              <IntegrationIcon key={tool} name={tool} size={14} />
            ))}
          </span>
        </span>
      </button>
      {mine && (
        <button
          aria-current={isNext}
          className="absolute -top-3 right-1 flex items-center gap-1 rounded-md border border-warning/30 bg-notice px-2 py-1 text-[10px] font-semibold text-warning hover:brightness-95 aria-[current=true]:border-warning aria-[current=true]:bg-warning aria-[current=true]:text-panel"
          aria-label={gt`Review request from ${{ agent: mine.name }}`}
          onClick={() => select({ node: nodeFor(mine.name) }, "Chat")}
        >
          <Hand size={11} /> {cluster && isNext ? mine.name : "You"}
        </button>
      )}
      {working && (
        <button
          className="absolute -top-8 left-1/3 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-md border border-accent/50 bg-panel px-2 py-1 text-[11px] font-semibold whitespace-nowrap text-accent hover:bg-hover"
          aria-label={"Open chat with " + working.name}
          onClick={() => select({ node: nodeFor(working.name) }, "Chat")}
        >
          <MessageSquare size={12} />
          {cluster ? working.name : "Open chat"}
        </button>
      )}
      {prs.length > 0 && (
        <div className="absolute -bottom-3 right-2 flex w-max items-center gap-1">
          <button
            className="flex items-center gap-1 rounded-md border border-line bg-panel px-1.5 py-0.5 text-[11px] font-semibold text-muted hover:text-ink"
            aria-label={gt`Open PRs for ${{ node: node.name }}`}
            onClick={() => (prs.length === 1 ? openPull(prs[0]!) : select({ node }, "Connections"))}
          >
            <PullRequestGlyph.pullRequest size={12} />
            {prs.length}
          </button>
          <div
            className={
              zoom > 1.25 || focusedPull
                ? "flex gap-1"
                : "hidden gap-1 group-hover:flex group-focus-within:flex"
            }
          >
            {prs.map((pr) => (
              <PullButton
                key={pr.number}
                pr={pr}
                active={pr === focusedPull}
                open={() => openPull(pr)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Cursor({ person, node }: { person: Person; node: Placed }) {
  return (
    <div
      className="pointer-events-none absolute"
      style={{
        left: node.x + node.size * 0.56,
        top: node.y - node.size * 0.29,
        opacity: node.visibility,
        color: team[person].color,
      }}
    >
      <MousePointer2 size={19} fill="currentColor" stroke="#0d0f13" strokeWidth={1.3} />
      <span
        className="ml-4 block rounded-[5px] rounded-tl-none px-2 py-0.5 text-[11px] font-semibold text-[#15141f]"
        style={{ background: team[person].color }}
      >
        {person}
      </span>
    </div>
  );
}

export function FactoryMap({
  preview,
  nextRequest,
  startView = initialView,
  onViewChange,
  access,
  offsets,
  focusedPull,
  openPull,
  move,
  resetLayout,
  scope,
  enter,
  selected,
  select,
  viewer,
  decisions,
  filters,
}: MapProps) {
  const canvas = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const moved = useRef(false);
  const dragging = useRef<string | null>(null);
  const [bounds, setBounds] = useState({ width: 1200, height: 760 });
  const [view, setView] = useState(startView);
  const target = useRef(startView);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  function moveCamera(next: typeof initialView, animate = false) {
    target.current = next;
    onViewChange(next);
    if (!animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      setView(next);
      return;
    }
    // Track the latest wheel or pinch target with one animation loop.
    if (frame.current) return;
    let current = view;
    let last = performance.now();
    function tick(now: number) {
      const goal = target.current;
      const amount = 1 - Math.exp(-Math.max(0, now - last) / 52);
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
  const landscape = width >= 840 || (width >= 700 && height <= 500);
  const fit = Math.max(
    0.1,
    landscape ? Math.min(1, width / 1220, height / 705) : Math.min(1, width / 462, height / 940),
  );
  const nodes = layout(
    scope,
    landscape ? width / fit : Math.min(820, width / fit),
    height / fit,
    view.zoom,
  ).map((node) => {
    const parent = !scope && node.members.length === 1 ? groupOf(node.name).name : null;
    const groupOffset = parent && parent !== node.name ? offsets[parent] : undefined;
    const offset = offsets[node.name];
    const spread = Math.max(1, view.zoom);
    const weight = parent && parent !== node.name ? node.visibility : 1;
    return {
      ...node,
      x: node.x + spread * ((offset?.x ?? 0) * weight + (groupOffset?.x ?? 0)),
      y: node.y + spread * ((offset?.y ?? 0) * weight + (groupOffset?.y ?? 0)),
    };
  });
  const links = linkNodes(nodes, preview ? [preview] : events);
  const [hover, setHover] = useState<string | null>(null);
  const small = width < 960 || height < 560;
  const pendingClick = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(pendingClick.current), []);
  const { zoom } = view;
  const scale = Math.min(zoom, 1) * fit;
  const wires = placeWires(nodes, links, zoom >= 0.95 && !small);
  const expanded = !scope && expansion(zoom) === 1;
  const selectedGroup = selected && "node" in selected ? selected.node : null;
  const active = (node: Node) =>
    selectedGroup?.name === node.name ||
    selectedGroup?.members.some((member) => member.name === node.name) ||
    (!scope &&
      selectedGroup?.members.length === 1 &&
      groupOf(selectedGroup.name).name === node.name);
  const mine = (node: Node) => pending(node, decisions, viewer).length > 0;
  const inPreview = (node: Node) =>
    node.members.some((member) => member.name === preview?.from || member.name === preview?.to);
  const matchesPull = (node: Node) => !focusedPull || openPulls(node).includes(focusedPull);
  const involved = (node: Placed) =>
    !filters.integration || integrations(node, access).includes(filters.integration);
  const relevant = (node: Placed) =>
    matchesPull(node) &&
    involved(node) &&
    (!filters.kind ||
      links.some(
        (link) => link.event.kind === filters.kind && (link.a === node || link.b === node),
      ));

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setBounds({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(canvas.current!);
    return () => observer.disconnect();
  }, []);

  function zoomAt(factor: number, x = 0, y = 0) {
    const previous = target.current;
    const next = previous.zoom * factor;
    if (next < 0.68 && scope && !preview) {
      enter(null);
      return;
    }
    const scale = Math.max(0.56, Math.min(next, 2.4));
    if (scale === previous.zoom) return;
    moveCamera(
      {
        zoom: scale,
        x: x - ((x - previous.x) * scale) / previous.zoom,
        y: y - ((y - previous.y) * scale) / previous.zoom,
      },
      true,
    );
  }

  useEffect(() => {
    const element = canvas.current!;
    function wheel(event: WheelEvent) {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      zoomAt(
        Math.exp(-event.deltaY * (event.ctrlKey ? 0.012 : 0.002)),
        event.clientX - rect.left - width / 2,
        event.clientY - rect.top - height / 2,
      );
    }
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  });

  return (
    <div className="relative h-full min-w-0 flex-1 overflow-hidden">
      <div
        ref={canvas}
        className="map absolute inset-0 touch-none select-none active:cursor-grabbing"
        data-labels={filters.labels || !!filters.kind}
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
            if (dragging.current) {
              const node = nodes.find((item) => item.name === dragging.current);
              const weight = node && node.members.length === 1 ? node.visibility : 1;
              const dragScale = zoom * fit * weight;
              move(dragging.current, { x: dx / dragScale, y: dy / dragScale });
            } else moveCamera({ ...view, x: target.current.x + dx, y: target.current.y + dy });
          }
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }}
        onPointerUp={(e) => pointers.current.delete(e.pointerId)}
        onPointerCancel={(e) => pointers.current.delete(e.pointerId)}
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
              {wires.map(({ a, b, event, curve, width }) => (
                <Wire
                  key={event.from + event.to}
                  a={a}
                  b={b}
                  event={event}
                  active={
                    !!preview ||
                    (hover
                      ? a.name === hover || b.name === hover
                      : !!selected &&
                        ("event" in selected ? selected.event === event : active(a) || active(b)))
                  }
                  muted={
                    !!(
                      !matchesPull(a) ||
                      !matchesPull(b) ||
                      (!involved(a) && !involved(b)) ||
                      (filters.mine && !mine(a) && !mine(b)) ||
                      (filters.kind && filters.kind !== event.kind)
                    )
                  }
                  curve={curve}
                  width={width}
                  open={() => (preview ? select({ node: nodeFor(preview.to) }) : select({ event }))}
                />
              ))}
            </g>
          </svg>
          {nodes.map((node) => (
            <GraphNode
              key={node.name}
              node={node}
              decisions={decisions}
              viewer={viewer}
              zoom={zoom}
              compact={!landscape && !scope}
              nextRequest={nextRequest}
              focusedPull={focusedPull}
              openPull={openPull}
              select={select}
              access={access}
              selected={
                preview ? inPreview(node) : active(node) || (!!focusedPull && matchesPull(node))
              }
              muted={preview ? !inPreview(node) : (filters.mine && !mine(node)) || !relevant(node)}
              open={() => {
                window.clearTimeout(pendingClick.current);
                if (node.members.length === 1) select({ node });
                else pendingClick.current = window.setTimeout(() => select({ node }), 320);
              }}
              expand={() => {
                window.clearTimeout(pendingClick.current);
                if (node.members.length > 1) enter(node);
              }}
            />
          ))}
          {filters.cursors &&
            !preview &&
            !small &&
            !scope &&
            height >= 650 &&
            !expanded &&
            zoom >= 0.8 &&
            (["Julia", "Mateo"] as const)
              .filter((name) => name !== viewer)
              .map((name) => (
                <Cursor
                  key={name}
                  person={name}
                  node={nodes.find(
                    (node) => node.name === (name === "Julia" ? "Product" : "Infrastructure"),
                  )!}
                />
              ))}
        </div>
      </div>
      {scope && !preview && (
        <button
          className="floating absolute top-4 left-4 flex items-center gap-2 px-3 py-2"
          onClick={() => enter(null)}
        >
          <ArrowLeft size={15} /> Flode Labs <ChevronRight size={13} />
          {scope.name}
        </button>
      )}
      <div className="floating absolute bottom-5 left-5 flex items-center p-1">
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
        <button className="tool" aria-label="Zoom in" onClick={() => zoomAt(1.2)}>
          <Plus />
        </button>
        <span className="mx-1 h-4 w-px bg-line" />
        <button
          className="segment"
          aria-label="Reset layout"
          onClick={() => {
            resetLayout();
            moveCamera(initialView, true);
          }}
        >
          <RotateCcw size={14} /> Reset
        </button>
      </div>
      <div className="pointer-events-none absolute bottom-8 left-1/2 hidden -translate-x-1/2 gap-5 text-xs text-muted md:flex">
        {Object.entries(statusColors).map(([status, color]) => (
          <span className="flex items-center gap-2" key={status}>
            <span className="size-1.5 rounded-full" style={{ background: color }} />
            {status}
          </span>
        ))}
      </div>
      {!small && !preview && (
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
            {wires.map(({ curve, event }) => (
              <path
                key={event.from + event.to}
                d={curve.path}
                fill="none"
                stroke="var(--color-wire)"
                strokeWidth={7}
              />
            ))}
            {nodes.map((node) => (
              <circle
                key={node.name}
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
