import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, ChevronDown, ChevronRight, Search, X } from "lucide-react";
import { useFactory } from "./context";
import type { Agent } from "./factory";
import { IntegrationIcon } from "./Identity";

const filters = ["All", "Allowed", "Missing", "Extra"] as const;
type Filter = (typeof filters)[number];

function PermissionDetail({ agent, id, enabled }: { agent: Agent; id: string; enabled: boolean }) {
  const { tool, action, resource, purpose } = useFactory().graph.permissions.get(id)!;
  const tasks = agent.tasks.filter(({ needs }) => needs.includes(id));
  return (
    <div className="space-y-2.5 text-xs leading-5">
      <div className="flex items-center gap-2 font-medium">
        <IntegrationIcon name={tool} />
        {tool}
        <span className="ml-auto text-muted">{enabled ? "Allowed" : "Off"}</span>
      </div>
      <p className="text-sm font-semibold">{action}</p>
      <p className="break-words font-mono text-muted">{resource}</p>
      {purpose && <p>{purpose}</p>}
      {tasks.length ? (
        <>
          <p className="font-medium">{enabled ? "Removing access blocks" : "Access needed for"}</p>
          <ul className="list-disc space-y-1 pl-4 text-muted">
            {tasks.map(({ name }) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className={enabled ? "text-warning" : "text-muted"}>
          No assigned task needs this permission.
        </p>
      )}
    </div>
  );
}

function PermissionRow({
  agent,
  id,
  enabled,
  inspected,
  open,
  select,
  toggle,
}: {
  agent: Agent;
  id: string;
  enabled: boolean;
  inspected: boolean;
  open: boolean;
  select: () => void;
  toggle: () => void;
}) {
  const { graph, canEdit } = useFactory();
  const { tool, action, resource } = graph.permissions.get(id)!;
  const tasks = agent.tasks.filter(({ needs }) => needs.includes(id));
  const needed = tasks.length > 0;
  const issue = enabled !== needed;

  return (
    <div>
      <div
        className={`flex items-center gap-2 px-3 hover:bg-hover ${inspected ? "bg-accent/5" : ""}`}
      >
        <button
          className="flex min-w-0 flex-1 items-center gap-1 py-2.5 text-left"
          onClick={select}
          aria-pressed={inspected || open}
        >
          <span className="grid min-w-0 flex-1 gap-1 @[840px]:grid-cols-2 @[840px]:items-center">
            <span className="text-sm font-medium">{action}</span>
            <span className="text-xs break-words text-muted @[840px]:row-span-2">{resource}</span>
            <span className={`text-xs ${issue ? "font-medium text-warning" : "text-muted"}`}>
              {issue && !enabled && "Missing · "}
              {tasks.length > 1
                ? "Used by " + tasks.length + " tasks"
                : (tasks[0]?.name ?? (enabled ? "Extra access" : "Not required"))}
            </span>
          </span>
          <ChevronRight
            size={14}
            className={`shrink-0 text-muted ${open ? "rotate-90 @[840px]:rotate-0" : ""}`}
          />
        </button>
        <button
          role="switch"
          aria-checked={enabled}
          aria-label={tool + " · " + action + " · " + resource}
          className="group grid h-11 w-10 shrink-0 place-items-center rounded disabled:cursor-default disabled:opacity-50"
          disabled={!canEdit}
          onClick={toggle}
        >
          <span className="flex h-5 w-9 items-center rounded-full bg-muted/60 p-[3px] group-aria-checked:bg-accent">
            <span className="size-3.5 rounded-full bg-panel shadow-xs transition-transform group-aria-checked:translate-x-4 motion-reduce:transition-none" />
          </span>
        </button>
      </div>
      {open && (
        <div className="border-t border-line bg-canvas p-3 @[840px]:hidden">
          <PermissionDetail agent={agent} id={id} enabled={enabled} />
        </div>
      )}
    </div>
  );
}

export function ToolAccess({
  agent,
  change,
  expanded,
}: {
  agent: Agent;
  change: (ids: readonly string[]) => void;
  expanded: boolean;
}) {
  const { graph, canEdit } = useFactory();
  const { permissions } = graph;
  const permissionIds = [...permissions.keys()];
  const { required, allowed } = agent;
  const missing = required.filter((id) => !allowed.includes(id));
  const extra = allowed.filter((id) => !required.includes(id));
  const blocked = agent.tasks.filter(({ needs }) => needs.some((id) => missing.includes(id)));
  const [selected, setSelected] = useState<string | undefined>();
  const [showMore, setShowMore] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("All");
  const [taskFilter, setTaskFilter] = useState<string | null>(null);
  const [lastChange, setLastChange] = useState<{
    before: readonly string[];
    message: string;
  } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!lastChange) return;
    const timer = window.setTimeout(() => setLastChange(null), 6000);
    return () => window.clearTimeout(timer);
  }, [lastChange]);

  function apply(next: readonly string[], message: string) {
    setLastChange({ before: allowed, message });
    change(next);
  }
  function toggle(id: string) {
    if (allowed.includes(id))
      apply(
        allowed.filter((item) => item !== id),
        "Access removed",
      );
    else apply([...allowed, id], "Access granted");
  }
  function focusFilter(next: Filter, task: string | null = null, search = "") {
    setFilter(next);
    setTaskFilter(task);
    setQuery(search);
    if (list.current) list.current.scrollTop = 0;
  }

  function showExceptions(next: "Missing" | "Extra") {
    if (!expanded) setShowMore(true);
    focusFilter(next);
  }

  const showCatalog = expanded || showMore;
  const subsets = { All: permissionIds, Allowed: allowed, Missing: missing, Extra: extra };
  const assigned = agent.tasks.find(({ name }) => name === taskFilter);
  const catalog = [...required, ...permissionIds.filter((id) => !required.includes(id))];
  const visible = catalog.filter((id) => {
    if (!showCatalog) return required.includes(id) || allowed.includes(id);
    if (!subsets[filter].includes(id) || (expanded && assigned && !assigned.needs.includes(id)))
      return false;
    const { tool, action, resource } = permissions.get(id)!;
    return [tool, action, resource].join(" ").toLowerCase().includes(query.trim().toLowerCase());
  });
  const tools = [...new Set(visible.map((id) => permissions.get(id)!.tool))];
  const inspected = selected && visible.includes(selected) ? selected : visible[0];
  const hasIssues = !!(extra.length || missing.length);
  const coverage = blocked.length
    ? blocked.length + (blocked.length === 1 ? " task blocked" : " tasks blocked")
    : "All tasks covered";
  return (
    <div className="permission-editor @container flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-1 pt-4">
        <h2 className="text-base font-semibold tracking-tight">Tools &amp; permissions</h2>
        <span className="text-xs font-medium text-muted">{allowed.length} allowed</span>
      </div>
      <div className="mt-1.5 mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        {hasIssues ? (
          <AlertCircle size={14} className="text-warning" />
        ) : (
          <Check size={15} className="text-accent" />
        )}
        <span aria-live="polite" className={hasIssues ? "text-warning" : "text-accent"}>
          {agent.tasks.length ? coverage : "No tasks defined"}
          {" · "}
          {!hasIssues && "No extra access"}
          {missing.length > 0 && (
            <button
              className="underline underline-offset-2"
              onClick={() => showExceptions("Missing")}
            >
              {missing.length} missing
            </button>
          )}
          {extra.length > 0 && (
            <>
              {missing.length > 0 && " · "}
              <button
                className="underline underline-offset-2"
                onClick={() => showExceptions("Extra")}
              >
                {extra.length} extra
              </button>
            </>
          )}
        </span>
        {hasIssues && canEdit && (
          <button
            className="ml-auto font-medium text-ink underline underline-offset-4"
            onClick={() => {
              apply(required, "Minimum restored");
              focusFilter("All");
            }}
          >
            Restore minimum
          </button>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pb-4 @[840px]:flex-row @[840px]:overflow-hidden">
        <div className="flex min-w-0 flex-col gap-3 @[840px]:min-h-0 @[840px]:flex-1">
          {!expanded && (
            <button
              className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-left text-xs text-muted hover:bg-hover"
              aria-expanded={showMore}
              onClick={() => {
                setShowMore(!showMore);
                focusFilter("All");
              }}
            >
              {showMore ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              Other permissions
              <span className="ml-auto tabular-nums">
                {permissionIds.length - required.length - extra.length} off
              </span>
            </button>
          )}
          {showCatalog && (
            <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 bg-panel pb-1">
              <label className="flex min-w-36 flex-1 items-center gap-2 rounded-lg border border-line bg-canvas px-2.5 py-2 focus-within:border-accent">
                <Search size={14} className="shrink-0 text-muted" />
                <input
                  type="search"
                  value={query}
                  aria-label="Search permissions"
                  placeholder="Search tools, actions or resources"
                  className="w-full min-w-0 text-xs outline-none"
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <div className="flex gap-0.5 text-xs font-medium">
                {filters.map((item) => (
                  <button
                    key={item}
                    aria-pressed={item === filter}
                    className="segment px-2"
                    onClick={() => focusFilter(item, null, query)}
                  >
                    {item}
                  </button>
                ))}
              </div>
              {expanded && assigned && (
                <button className="chip text-xs" onClick={() => focusFilter("All")}>
                  {assigned.name}
                  <X size={13} />
                </button>
              )}
            </div>
          )}
          <div
            ref={list}
            className="permission-list space-y-3 @[840px]:min-h-0 @[840px]:overflow-y-auto @[840px]:pr-2"
          >
            {tools.map((tool) => {
              const ids = visible.filter((id) => permissions.get(id)!.tool === tool);
              return (
                <section key={tool} className="divide-y divide-line rounded-lg border border-line">
                  <div className="flex items-center gap-2 rounded-t-lg bg-canvas px-3 py-2.5 font-semibold">
                    <IntegrationIcon name={tool} size={16} />
                    {tool}
                    <span className="ml-auto text-xs font-normal text-muted">
                      {ids.filter((id) => allowed.includes(id)).length} allowed
                    </span>
                  </div>
                  {ids.map((id) => {
                    return (
                      <PermissionRow
                        key={id}
                        id={id}
                        agent={agent}
                        enabled={allowed.includes(id)}
                        inspected={expanded && inspected === id}
                        open={selected === id}
                        select={() => setSelected(selected === id ? undefined : id)}
                        toggle={() => toggle(id)}
                      />
                    );
                  })}
                </section>
              );
            })}
            {!visible.length && (
              <p className="rounded-lg border border-line p-4 text-center text-muted">
                {!permissionIds.length
                  ? "Add a service with permissions first, in Connections."
                  : showCatalog
                    ? "No matching permissions"
                    : "Nothing allowed yet. Open Other permissions to allow some."}
              </p>
            )}
          </div>
        </div>
        {expanded && (
          <div className="order-first shrink-0 border-line @[840px]:order-last @[840px]:w-[300px] @[840px]:overflow-y-auto @[840px]:border-l @[840px]:pl-5">
            <h3 className="mt-0">
              Task coverage · {agent.tasks.length - blocked.length}/{agent.tasks.length}
            </h3>
            {agent.tasks.map((item) => (
              <button
                key={item.name}
                className="row gap-2 py-2 aria-pressed:bg-hover"
                aria-pressed={item === assigned}
                onClick={() => focusFilter("All", item === assigned ? null : item.name)}
              >
                {blocked.includes(item) ? (
                  <AlertCircle size={15} className="text-warning" />
                ) : (
                  <Check size={15} className="text-accent" />
                )}
                {item.name}
                <ChevronRight className="ml-auto text-muted" size={14} />
              </button>
            ))}
            {inspected && (
              <div className="hidden @[840px]:block">
                <h3 className="border-t border-line pt-5">Selected permission</h3>
                <PermissionDetail
                  agent={agent}
                  id={inspected}
                  enabled={allowed.includes(inspected)}
                />
              </div>
            )}
          </div>
        )}
      </div>
      <div
        className="relative z-20 flex min-h-11 shrink-0 items-center justify-between gap-2 border-t border-line text-xs text-muted"
        role="status"
      >
        {lastChange ? (
          <>
            <span className="text-ink">{lastChange.message}</span>
            <button
              className="font-semibold text-accent"
              onClick={() => {
                change(lastChange.before);
                setLastChange(null);
              }}
            >
              Undo
            </button>
          </>
        ) : (
          <>
            <span>Saved for this agent</span>
            <span>Not enforced yet</span>
          </>
        )}
      </div>
    </div>
  );
}
