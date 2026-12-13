import { useGT } from "gt-react";
import {
  Activity,
  ArrowRight,
  Check,
  ChevronRight,
  Pause,
  Play,
  Plus,
  Workflow,
} from "lucide-react";
import { agents, events, type Decisions, type Flow, type Person } from "./factory";
import { granted, permissions, type Access } from "./permissions";
import { IntegrationIcon } from "./Identity";
import { Panel } from "./Inspector";

export type Automation = {
  id: string;
  trigger: string;
  agent: string;
  task: string;
  owner: Person;
  enabled: boolean;
};

export function newRule(owner: Person, event: Flow = events[0]!): Automation {
  const target = agents.find((agent) => agent.name === event.to)!;
  return {
    id: "",
    trigger: event.trigger,
    agent: target.name,
    task: target.assignments[0]!.task,
    owner,
    enabled: true,
  };
}

export const examples: Automation[] = [
  "QA suite passed",
  "Export schema changed",
  "Stripe · credit_note.created",
  "Datadog · checkout alert",
  "BigQuery · refresh completed",
].map((trigger) => {
  const event = events.find((item) => item.trigger === trigger)!;
  const target = agents.find((agent) => agent.name === event.to)!;
  return {
    id: trigger,
    trigger,
    agent: target.name,
    task: target.assignments[0]!.task,
    owner: target.owner,
    enabled: true,
  };
});

export function describeRule(rule: Automation, access: Access) {
  const event = events.find((item) => item.trigger === rule.trigger)!;
  const agent = agents.find((item) => item.name === rule.agent)!;
  const task = agent.assignments.find((item) => item.task === rule.task)!;
  const allowed = granted(agent, access);
  const missing = task.needs.filter((id) => !allowed.includes(id));
  const status = !rule.enabled ? "Paused" : missing.length ? "Blocked" : "Active";
  return { event, agent, task, missing, status };
}

type Props = {
  rules: Automation[];
  access: Access;
  viewer: Person;
  draft: Automation | undefined;
  edit: (rule: Automation) => void;
  change: (rule: Automation) => void;
  save: (rule: Automation) => void;
  openEvents: () => void;
  decisions: Decisions;
  review: (name: string) => void;
  tools: (agent: string) => void;
  back: () => void;
  close: () => void;
};

export function Automations({
  rules,
  access,
  viewer,
  draft,
  edit,
  change,
  save,
  openEvents,
  decisions,
  review,
  tools,
  back,
  close,
}: Props) {
  const gt = useGT();
  if (!draft) {
    const available = events.find((event) => !rules.some((rule) => rule.trigger === event.trigger));
    return (
      <Panel title={gt`Automations`} {...{ back, close }}>
        <div className="flex items-center justify-between gap-2">
          <button className="primary" onClick={() => edit(newRule(viewer, available))}>
            <Plus size={15} /> {gt`New automation`}
          </button>
          <button className="chip" onClick={openEvents}>
            <Activity size={14} /> {gt`Events`}
          </button>
        </div>
        <div className="mt-4 divide-y divide-line">
          {rules.map((rule) => {
            const { status, event, agent } = describeRule(rule, access);
            const waiting = status === "Active" && !decisions[agent.name] && agent.request?.person;
            return (
              <div key={rule.id}>
                <button
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-4 text-left transition-colors hover:bg-hover/55"
                  onClick={() => edit(rule)}
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-xs text-muted">
                      <span
                        className={
                          status === "Blocked"
                            ? "text-warning"
                            : status === "Active"
                              ? "text-accent"
                              : ""
                        }
                      >
                        {status === "Active"
                          ? gt`Active`
                          : status === "Paused"
                            ? gt`Paused`
                            : gt`Blocked`}
                      </span>
                      · {rule.owner}
                    </span>
                    <span className="mt-1.5 block font-semibold">{rule.task}</span>
                    <span className="mt-1 block text-xs text-muted">{event.trigger}</span>
                    <span className="mt-1.5 flex items-center gap-1.5 text-xs">
                      {event.from} <ArrowRight size={12} /> {rule.agent}
                    </span>
                  </span>
                  <ChevronRight className="muted" size={15} />
                </button>
                {waiting && (
                  <button
                    className="mb-3 flex items-center gap-2 rounded-md bg-notice px-2 py-1.5 text-xs font-medium text-warning"
                    onClick={() => review(agent.name)}
                  >
                    {waiting === viewer
                      ? gt`Review request`
                      : gt`Waiting for ${{ viewer: waiting }}`}{" "}
                    <ArrowRight size={12} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </Panel>
    );
  }

  const { event, agent, task, missing } = describeRule(draft, access);
  const saved = rules.find((rule) => rule.id === draft.id);
  const duplicate = rules.some(
    (item) =>
      item.id !== draft.id &&
      item.trigger === draft.trigger &&
      item.agent === draft.agent &&
      item.task === draft.task,
  );
  const field =
    "mt-2 block w-full truncate rounded-lg border border-line bg-canvas p-2.5 text-sm font-normal text-ink";
  return (
    <Panel title={saved ? gt`Edit automation` : gt`New automation`} {...{ back, close }}>
      <div className="flex items-center gap-2 text-xs text-muted">
        <Workflow size={15} /> {gt`Owned by ${{ owner: draft.owner }}`}
        {saved &&
          saved.agent === draft.agent &&
          saved.task === draft.task &&
          saved.trigger === draft.trigger && (
            <button
              className="chip ml-auto text-ink"
              disabled={!saved.enabled && missing.length > 0}
              onClick={() => save({ ...saved, enabled: !saved.enabled })}
            >
              {saved.enabled ? <Pause size={12} /> : <Play size={12} />}
              {saved.enabled ? gt`Pause` : gt`Resume`}
            </button>
          )}
      </div>
      <label className="mt-5 font-semibold">
        {gt`When`}
        <select
          className={field}
          value={event.trigger}
          onChange={(e) => {
            const selected = events.find((item) => item.trigger === e.target.value)!;
            const target = agents.find((item) => item.name === selected.to)!;
            change({
              ...draft,
              trigger: selected.trigger,
              agent: selected.to,
              task: target.assignments[0]!.task,
            });
          }}
        >
          {events.map((item) => (
            <option key={item.trigger} value={item.trigger}>
              {item.trigger}
            </option>
          ))}
        </select>
      </label>
      <div className="mt-1.5 text-xs text-muted">
        {gt`${{ kind: event.kind }} from ${{ source: event.from }}`}
      </div>
      <label className="mt-5 font-semibold">
        {gt`Run agent`}
        <select
          className={field}
          value={agent.name}
          onChange={(e) => {
            const target = agents.find((item) => item.name === e.target.value)!;
            change({ ...draft, agent: target.name, task: target.assignments[0]!.task });
          }}
        >
          {agents
            .filter((item) => item.name !== event.from)
            .map((item) => (
              <option key={item.name}>{item.name}</option>
            ))}
        </select>
      </label>
      <label className="mt-5 font-semibold">
        {gt`Task`}
        <select
          className={field}
          value={task.task}
          onChange={(e) => change({ ...draft, task: e.target.value })}
        >
          {agent.assignments.map((item) => (
            <option key={item.task}>{item.task}</option>
          ))}
        </select>
      </label>
      <h3>{gt`Required access`}</h3>
      {task.needs.map((id) => {
        const permission = permissions[id];
        return (
          <div className="flex items-center gap-2 py-1.5 text-xs" key={id}>
            <IntegrationIcon name={permission.tool} />
            <span className="flex-1">
              {permission.action} · {permission.resource}
            </span>
            {missing.includes(id) ? (
              <span className="text-warning">{gt`Missing`}</span>
            ) : (
              <Check size={13} className="text-accent" />
            )}
          </div>
        );
      })}
      <div className="mt-auto pt-6">
        <p className="mb-3 text-xs text-muted" role="status">
          {duplicate
            ? gt`This automation already exists.`
            : missing.length
              ? gt`Review missing access before saving.`
              : gt`Demo · Rules are local to this graph.`}
        </p>
        {missing.length ? (
          <button className="primary w-full" onClick={() => tools(agent.name)}>
            {gt`Review access`} <ArrowRight size={14} />
          </button>
        ) : (
          <button
            className="primary w-full disabled:opacity-50"
            disabled={duplicate}
            onClick={() => save(draft)}
          >
            {saved ? gt`Save changes` : gt`Create automation`}
          </button>
        )}
      </div>
    </Panel>
  );
}
