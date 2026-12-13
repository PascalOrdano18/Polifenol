import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  ChevronRight,
  Hand,
  Layers,
  Maximize,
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
  type Selection,
  events,
  factory,
  groupOf,
  nodeFor,
  nodeStatus,
  pending,
  team,
} from "./factory";
import { Orb } from "./Orb";

export const eventIcons = {
  Webhook,
  Message: MessageSquare,
  Handoff: ArrowLeftRight,
  Trigger: Zap,
  Summon: Workflow,
};
export const statusColors = { Running: "#61dfb2", Waiting: "#ffc067", Idle: "#9397a3" };
export type Filters = { mine: boolean; kind: EventKind | null; cursors: boolean; labels: boolean };

type Point = { x: number; y: number };
type Placed = Node & { size: number };
type MapProps = {
  scope: Node | null;
  enter: (node: Node | null) => void;
  selected: Selection | null;
  select: (selection: Selection | null) => void;
  viewer: Person;
  decisions: Decisions;
  filters: Filters;
};

const initialView = { x: 0, y: 0, zoom: 1 };

function layout(scope: Node | null, width: number, height: number) {
  const portrait = height > width * 1.15;
  const scale = Math.min(
    1.25,
    Math.max(
      portrait ? 0.46 : 0.64,
      Math.min((portrait ? height : width) / 1280, (portrait ? width : height) / 740),
    ),
  );
  const bounds = { x: Math.min(1660, width), y: Math.min(portrait ? height - 156 : height, 1060) };
  const positions = [
    [0.24, 0.57],
    [0.5, 0.25],
    [0.76, 0.57],
  ] as const;
  const nodes = scope
    ? scope.members.map((member, i) => {
        const [x, y] = positions[i]!;
        return { ...nodeFor(member.name), x, y };
      })
    : factory;
  return nodes.map((node) => {
    const diameter = scope
      ? 137
      : node.name === "Orchestrator"
        ? 168
        : node.members.length > 1
          ? 119
          : 88;
    return {
      ...node,
      size: diameter * scale,
      x: ((portrait ? node.y + 0.04 : node.x) - 0.5) * bounds.x,
      y: ((portrait ? node.x : node.y) - 0.5) * bounds.y - (portrait ? 10 : 0),
    };
  });
}

function linkNodes(nodes: Placed[]) {
  const byMember = new Map(
    nodes.flatMap((node) => node.members.map((agent) => [agent.name, node] as const)),
  );
  return events.flatMap((event) => {
    const a = byMember.get(event.from);
    const b = byMember.get(event.to);
    return a && b && a !== b ? [{ a, b, event }] : [];
  });
}

function route(a: Placed, b: Placed) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const vertical = Math.abs(dx) < Math.abs(dy) * 0.45;
  const bend =
    vertical && a.name !== "Orchestrator" && b.name !== "Orchestrator"
      ? (a.x > 0 ? 1 : -1) * Math.min(85, Math.abs(dy) * 0.29, Math.abs(a.x) * 0.13 + 35)
      : 0;
  const first = { x: a.x + (vertical ? bend : dx * 0.47), y: a.y + (vertical ? dy * 0.3 : 0) };
  const last = { x: b.x + (vertical ? bend : -dx * 0.47), y: b.y - (vertical ? dy * 0.3 : 0) };
  const path = `M ${a.x} ${a.y} C ${first.x} ${first.y}, ${last.x} ${last.y}, ${b.x} ${b.y}`;
  const arrow = (distance: number) => {
    const length = 0.75 * Math.hypot(dx + last.x - first.x, dy + last.y - first.y);
    const t = 0.5 + Math.min(0.32, distance / length);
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
  return { path, arrow, x: (a.x + b.x) / 2 + bend * 0.75, y: (a.y + b.y) / 2 };
}

function Wire({
  a,
  b,
  event,
  active,
  muted,
  label,
  open,
}: {
  a: Placed;
  b: Placed;
  event: Flow;
  active: boolean;
  muted: boolean;
  label: boolean;
  open: () => void;
}) {
  const { path, arrow, x, y } = route(a, b);
  const Icon = eventIcons[event.kind];
  const width = label ? 100 : 30;
  return (
    <g
      className="wire cursor-pointer outline-none"
      data-active={active}
      opacity={muted ? 0.16 : 1}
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
        stroke="#49525e"
        strokeWidth="1.45"
        fill="none"
        strokeDasharray={event.kind === "Message" ? "5 5" : undefined}
      />
      <g transform={arrow(Math.abs(a.x - b.x) < Math.abs(a.y - b.y) * 0.45 ? 32 : width / 2 + 12)}>
        <path
          d="M -4 -3 l 4 3 -4 3"
          stroke="#929caa"
          strokeWidth={1.4}
          fill="none"
          strokeLinecap="round"
        />
      </g>
      <g transform={`translate(${x} ${y})`}>
        <rect
          x={-width / 2}
          y="-13"
          width={width}
          height="26"
          rx="13"
          fill="#14171d"
          stroke="#303640"
        />
        <Icon x={label ? -37 : -6} y={-6} size={12} strokeWidth={1.8} className="text-[#acb6c6]" />
        {label && (
          <text x="8" y="4" textAnchor="middle" fontSize="11" fontWeight="500" fill="#b6bfcc">
            {event.kind}
          </text>
        )}
      </g>
    </g>
  );
}

function GraphNode({
  node,
  open,
  expand,
  selected,
  muted,
  decisions,
  viewer,
  zoom,
  small,
}: {
  node: Placed;
  open: () => void;
  expand: () => void;
  selected: boolean;
  muted: boolean;
  decisions: Decisions;
  viewer: Person;
  zoom: number;
  small: boolean;
}) {
  const { size, color, members } = node;
  const cluster = members.length > 1;
  const mine = pending(node, decisions, viewer).length > 0;
  const status = nodeStatus(node, decisions);
  const compact = zoom < 0.8;
  const ring = size * (cluster ? 1.17 : 1.04);
  return (
    <div
      className="absolute -translate-x-1/2 -translate-y-1/2 transition-opacity hover:z-10 focus-within:z-10"
      style={{ left: node.x, top: node.y, opacity: muted ? 0.24 : 1 }}
    >
      <button
        type="button"
        className="group relative grid place-items-center rounded-full outline-none"
        style={{ width: ring, height: ring, color }}
        aria-label={
          node.name + (mine ? ", needs you" : "") + (cluster ? ", open cluster details" : "")
        }
        onClick={open}
        onDoubleClick={expand}
      >
        <span
          className="absolute inset-0 rounded-full bg-[#0b0e13] group-hover:brightness-125"
          style={{
            background: `radial-gradient(circle,${color}18, #0c0f14 73%)`,
            boxShadow: `0 0 ${size * 0.48}px ${color}12`,
          }}
        />
        {cluster && (
          <span className="absolute inset-0 rounded-full border border-dashed border-current/45">
            <i className="absolute top-[14%] left-[14%] size-1.5 rounded-full bg-current" />
            <i className="absolute bottom-[14%] right-[14%] size-1.5 rounded-full bg-current" />
          </span>
        )}
        <span
          className="absolute inset-0 rounded-full border border-current opacity-0 group-hover:opacity-60 group-focus-visible:opacity-100"
          style={selected ? { opacity: 1, boxShadow: `0 0 18px ${color}33` } : undefined}
        />
        <span className="grid place-items-center transition-transform group-hover:scale-105">
          <Orb size={size} node={node} />
        </span>
        {mine && (
          <span
            className="absolute -top-1 left-[72%] flex items-center gap-1 rounded-full border border-[#795732] bg-[#352716] px-2 py-1 text-[11px] font-semibold whitespace-nowrap text-[#ffcb81] shadow-md"
            style={node.x > 0 && !cluster ? { left: "auto", right: 0, top: -16 } : undefined}
          >
            <Hand size={12} />
            {!small && !compact && "Needs you"}
          </span>
        )}
        <span className="absolute top-full mt-1.5 flex flex-col items-center gap-1 rounded-md bg-[#0b0e13]/95 px-1.5 py-0.5 whitespace-nowrap">
          <span
            className="flex items-center gap-1.5 font-semibold tracking-[-0.02em] text-[#edf0f5]"
            style={{ fontSize: small ? 11 : compact ? 16 : node.name === "Orchestrator" ? 18 : 14 }}
          >
            <span
              className="size-1.5 shrink-0 rounded-full"
              style={{ background: statusColors[status] }}
            />
            {node.name}
          </span>
          {!compact && !small && (
            <span className="flex items-center gap-1 text-[11px] font-medium text-[#98a1b0]">
              {cluster ? (
                <>
                  <Layers size={12} />
                  {members.length} agents <ChevronRight size={10} />
                </>
              ) : (
                members[0]!.model
              )}
            </span>
          )}
          {zoom >= 1.25 && (
            <span className="text-[10px] text-slate-400">
              {status} · {[...new Set(members.map((agent) => agent.owner))].join(", ")}
            </span>
          )}
        </span>
      </button>
    </div>
  );
}

function Cursor({ person, node }: { person: Person; node: Placed }) {
  return (
    <div
      className="pointer-events-none absolute"
      style={{
        left: node.x + node.size * 0.52,
        top: node.y + node.size * 0.28,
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
  const [bounds, setBounds] = useState({ width: 1200, height: 760 });
  const [view, setView] = useState(initialView);
  const { width, height } = bounds;
  const nodes = layout(scope, width, height);
  const links = linkNodes(nodes);
  const small = width < 820 || height < 560;
  const pendingClick = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(pendingClick.current), []);
  const { zoom } = view;
  const selectedGroup = selected && "node" in selected ? selected.node : null;
  const active = (node: Node) =>
    selectedGroup?.name === node.name ||
    (!scope &&
      selectedGroup?.members.length === 1 &&
      groupOf(selectedGroup.name).name === node.name);
  const mine = (node: Node) => pending(node, decisions, viewer).length > 0;
  const relevant = (node: Placed) =>
    !filters.kind ||
    links.some((link) => link.event.kind === filters.kind && (link.a === node || link.b === node));

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setBounds({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(canvas.current!);
    return () => observer.disconnect();
  }, []);

  function zoomAt(factor: number, x = 0, y = 0) {
    const next = zoom * factor;
    if (next < 0.68 && scope) {
      enter(null);
      return;
    }
    if (next >= 1.42 && !scope && factor > 1) {
      const cluster = nodes.find(
        (node) =>
          node.members.length > 1 &&
          Math.hypot(node.x * zoom + view.x - x, node.y * zoom + view.y - y) < node.size * zoom,
      );
      if (cluster) {
        enter(cluster);
        return;
      }
    }
    const scale = Math.max(0.56, Math.min(next, 2.4));
    setView({
      zoom: scale,
      x: x - ((x - view.x) * scale) / zoom,
      y: y - ((y - view.y) * scale) / zoom,
    });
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
        style={{
          backgroundPosition: `calc(50% + ${view.x}px) calc(50% + ${view.y}px)`,
          backgroundSize: `${23 * zoom}px ${23 * zoom}px`,
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          if (!pointers.current.size) moved.current = false;
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }}
        onPointerMove={(e) => {
          const previous = pointers.current.get(e.pointerId);
          if (!previous) return;
          const dx = e.clientX - previous.x,
            dy = e.clientY - previous.y;
          if (!moved.current && Math.hypot(dx, dy) < 4) return;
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
            setView((old) => ({ ...old, x: old.x + dx, y: old.y + dy }));
          }
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }}
        onPointerUp={(e) => pointers.current.delete(e.pointerId)}
        onPointerCancel={(e) => pointers.current.delete(e.pointerId)}
        onPointerLeave={(e) => pointers.current.delete(e.pointerId)}
        onClickCapture={(e) => {
          if (moved.current && e.detail) e.stopPropagation();
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) select(null);
        }}
      >
        <div
          className="absolute top-1/2 left-1/2"
          style={{ transform: `translate(${view.x}px,${view.y}px) scale(${zoom})` }}
        >
          <svg className="pointer-events-none absolute overflow-visible" width="1" height="1">
            <g className="pointer-events-auto">
              {links.map(({ a, b, event }) => (
                <Wire
                  key={event.from + event.to}
                  a={a}
                  b={b}
                  event={event}
                  active={
                    !!selected &&
                    ("event" in selected ? selected.event === event : active(a) || active(b))
                  }
                  muted={
                    !!(
                      (filters.mine && !mine(a) && !mine(b)) ||
                      (filters.kind && filters.kind !== event.kind)
                    )
                  }
                  label={
                    zoom >= 0.82 &&
                    filters.labels &&
                    !small &&
                    (width >= 1150 || scope !== null || Math.abs(a.x - b.x) > width * 0.3)
                  }
                  open={() => select({ event })}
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
              small={small}
              selected={active(node)}
              muted={(filters.mine && !mine(node)) || !relevant(node)}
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
            !small &&
            !scope &&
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
      {scope && (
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
          onClick={() => setView(initialView)}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button className="tool" aria-label="Zoom in" onClick={() => zoomAt(1.2)}>
          <Plus />
        </button>
        <span className="mx-1 h-4 w-px bg-white/15" />
        <button className="tool" aria-label="Fit graph" onClick={() => setView(initialView)}>
          <Maximize />
        </button>
      </div>
      <div className="pointer-events-none absolute bottom-8 left-1/2 hidden -translate-x-1/2 gap-5 text-xs text-[#a4adbc] md:flex">
        {Object.entries(statusColors).map(([status, color]) => (
          <span className="flex items-center gap-2" key={status}>
            <span className="size-1.5 rounded-full" style={{ background: color }} />
            {status}
          </span>
        ))}
      </div>
      {!small && (
        <button
          className="floating absolute right-5 bottom-5 overflow-hidden"
          aria-label="Recenter map"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            setView({
              zoom,
              x: zoom * width * (0.5 - (e.clientX - rect.left) / rect.width),
              y: zoom * height * (0.5 - (e.clientY - rect.top) / rect.height),
            });
          }}
        >
          <svg
            width="132"
            height="76"
            viewBox={[-width / 2, -height / 2, width, height].join(" ")}
            preserveAspectRatio="none"
          >
            {links.map(({ a, b, event }) => (
              <path
                key={event.from + event.to}
                d={route(a, b).path}
                fill="none"
                stroke="#60656f"
                strokeWidth={7}
              />
            ))}
            {nodes.map((node) => (
              <circle
                key={node.name}
                cx={node.x}
                cy={node.y}
                r={node.size * 0.24}
                fill={node.color}
              />
            ))}
            <rect
              x={(-width / 2 - view.x) / zoom}
              y={(-height / 2 - view.y) / zoom}
              width={width / zoom}
              height={height / zoom}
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
