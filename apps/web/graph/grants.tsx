// What the two views of Connections share: searching, and granting a permission with an Undo.
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { useFactory } from "./context";
import { type Agent, withTools } from "./factory";

export const matches = (text: string, query: string) =>
  text.toLowerCase().includes(query.toLowerCase().trim());

export function SearchBox({
  label,
  value,
  change,
}: {
  label: string;
  value: string;
  change: (value: string) => void;
}) {
  return (
    <label className="flex items-center gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-muted focus-within:border-accent">
      <Search size={15} className="shrink-0" />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => change(e.target.value)}
        className="w-full min-w-0 text-[13px] text-ink outline-none placeholder:text-muted"
      />
    </label>
  );
}

type Notice = { agent: string; id: string; enable: boolean };

/** Gives or takes one permission and remembers it for a few seconds, so it can be undone. */
export function useGrants() {
  const { graph, canEdit, quickSave } = useFactory();
  const [notice, setNotice] = useState<Notice | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  /** False when there was nothing to change. */
  function change(agent: Agent, id: string, enable: boolean) {
    const { allowed } = agent;
    if (!canEdit || allowed.includes(id) === enable) return false;
    quickSave(
      [withTools(agent, enable ? [...allowed, id] : allowed.filter((item) => item !== id))],
      `${enable ? "Give" : "Take from"} ${agent.name}: ${graph.permissions.get(id)!.action}`,
    );
    setNotice({ agent: agent.id, id, enable });
    return true;
  }
  return { notice, change, dismiss: () => setNotice(null) };
}

export function GrantNotice({
  notice,
  change,
  dismiss,
}: {
  notice: Notice | null;
  change: (agent: Agent, id: string, enable: boolean) => void;
  dismiss: () => void;
}) {
  const { graph } = useFactory();
  const { permissions } = graph;
  const told = notice && graph.agents.get(notice.agent);
  if (!notice || !told || !permissions.has(notice.id)) return null;
  return (
    <div
      role="status"
      className="absolute bottom-4 left-1/2 flex w-max max-w-[95%] -translate-x-1/2 items-center gap-4 rounded-xl border border-line bg-ink px-4 py-3 text-xs text-panel shadow-lg"
    >
      <span>
        {told.name} · {permissions.get(notice.id)!.action} {notice.enable ? "granted" : "removed"}
        {notice.enable && !told.required.includes(notice.id) && " · Extra access"}
        {!notice.enable && told.required.includes(notice.id) && " · Required by a task"}
      </span>
      <button
        className="font-semibold underline underline-offset-2"
        onClick={() => {
          change(told, notice.id, !notice.enable);
          dismiss();
        }}
      >
        Undo
      </button>
    </div>
  );
}
