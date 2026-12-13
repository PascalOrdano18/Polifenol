import type { FactoryKind, FactoryReference, RuntimeMode } from "@t3tools/contracts";
import * as Equal from "effect/Equal";
import { ChevronRight, Plus, Trash2, TriangleAlert, X } from "lucide-react";
import { useMessages } from "gt-react";
import { useState, type ReactNode } from "react";

import { runtimeModeConfig } from "../src/components/chat/runtimeModeConfig";
import { useFactory } from "./context";
import { type Change, colorNames, colorOf, entryAt, newId, personName, removal } from "./factory";
import { entryFields, type Field, tidy } from "./fields";
import { Avatar, IntegrationIcon } from "./Identity";
import { flowKinds } from "./Map";

type Draft = Record<string, unknown>;
export type EntryKind = Exclude<FactoryKind, "layout">;
export type FormTarget = { kind: EntryKind; id: string | null; preset?: Draft };

export const nouns: Record<EntryKind, string> = {
  agents: "agent",
  teams: "team",
  flows: "flow",
  services: "service",
  people: "person",
  environments: "place",
};
const placeTypes: Record<string, string> = { t3: "T3 server", vercel: "Vercel Workflows" };
const control =
  "w-full min-w-0 rounded-lg border border-line bg-canvas px-3 py-2 text-ink outline-none placeholder:text-muted focus:border-accent disabled:opacity-60";

export function Note({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg border border-line bg-canvas px-3 py-2 text-xs leading-5 text-muted">
      {children}
    </p>
  );
}

export function Failure({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="flex gap-2 rounded-lg border border-deletion/40 bg-deletion/5 px-3 py-2 text-xs leading-5 whitespace-pre-line text-deletion"
    >
      <TriangleAlert size={14} className="mt-0.5 shrink-0" />
      <div className="min-w-0 break-words">{children}</div>
    </div>
  );
}

function useOptions(to: FactoryReference): { value: string; label: string }[] {
  const { graph, server } = useFactory();
  const { definitions } = graph;
  if (to === "permissions")
    return [...graph.permissions.values()].map((item) => ({
      value: item.id,
      label: item.action + " · " + item.resource,
    }));
  if (to === "environments") {
    const ids = Object.keys(definitions.environments);
    return [...new Set([server, ...ids])].map((id) => ({
      value: id,
      label: id === server ? id + " (this server)" : id,
    }));
  }
  return Object.entries(definitions[to]).map(([value, { name }]) => ({ value, label: name }));
}

function Reference({
  to,
  value,
  optional,
  change,
  label,
}: {
  to: FactoryReference;
  value: string;
  optional: boolean;
  change: (value: string) => void;
  label: string;
}) {
  const options = useOptions(to);
  return (
    <select
      className={control}
      aria-label={label}
      value={value}
      required={!optional}
      onChange={(event) => change(event.target.value)}
    >
      <option value="">{optional ? "None" : "Choose…"}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function PermissionList({
  value,
  change,
}: {
  value: readonly string[];
  change: (value: string[]) => void;
}) {
  const { graph } = useFactory();
  return (
    <div className="space-y-1.5">
      {value.map((id) => {
        const item = graph.permissions.get(id);
        return (
          <div key={id} className="flex items-center gap-2 text-xs">
            <IntegrationIcon name={item?.tool ?? id} />
            <span className="min-w-0 flex-1 truncate">
              {item ? item.action + " · " + item.resource : id}
            </span>
            <button
              type="button"
              className="tool size-6 text-muted hover:text-deletion"
              aria-label={"Remove " + (item?.action ?? id)}
              onClick={() => change(value.filter((other) => other !== id))}
            >
              <X />
            </button>
          </div>
        );
      })}
      {graph.permissions.size > value.length && (
        <select
          className={control + " py-1.5 text-xs"}
          aria-label="Add a permission it needs"
          value=""
          onChange={(event) => change([...value, event.target.value])}
        >
          <option value="">Add a permission it needs…</option>
          {graph.services.map((service) => (
            <optgroup key={service.id} label={service.name}>
              {service.permissions
                .filter((item) => !value.includes(item.id))
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.action} · {item.resource}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      )}
    </div>
  );
}

function Colors({ value, change }: { value: string; change: (value: string) => void }) {
  const custom = value && !(colorNames as string[]).includes(value) ? [value] : [];
  return (
    <div className="flex flex-wrap gap-1.5">
      {["", ...colorNames, ...custom].map((name) => (
        <button
          key={name}
          type="button"
          className="grid h-7 min-w-7 place-items-center rounded-full border-2 border-transparent text-xs text-muted aria-pressed:border-ink"
          aria-label={name || "Automatic"}
          aria-pressed={value === name}
          onClick={() => change(name)}
        >
          {name ? (
            <span className="size-5 rounded-full" style={{ background: colorOf(name, "") }} />
          ) : (
            <span className="px-2">Auto</span>
          )}
        </button>
      ))}
    </div>
  );
}

function ProviderFields({ draft, set }: { draft: Draft; set: (change: Draft) => void }) {
  const { providers, server } = useFactory();
  const provider = String(draft.provider ?? "");
  const model = String(draft.model ?? "");
  const usable = providers.filter((item) => item.enabled && item.installed);
  // Only the connected server says what it has.
  if (draft.runs_on !== server || usable.length === 0) {
    return (
      <>
        <Labeled label="Provider" hint="Provider on that machine, such as codex or claudeAgent.">
          <input
            className={control}
            required
            value={provider}
            onChange={(event) => set({ provider: event.target.value })}
          />
        </Labeled>
        <Labeled label="Model" hint="Model it starts with.">
          <input
            className={control}
            required
            value={model}
            onChange={(event) => set({ model: event.target.value })}
          />
        </Labeled>
      </>
    );
  }
  const models = usable.find((item) => item.instanceId === provider)?.models ?? [];
  return (
    <>
      <Labeled label="Provider">
        <select
          className={control}
          required
          value={provider}
          onChange={(event) => set(firstModel(usable, event.target.value))}
        >
          <option value="">Choose…</option>
          {usable.map((item) => (
            <option key={item.instanceId} value={item.instanceId}>
              {item.displayName ?? item.instanceId}
            </option>
          ))}
          {provider && !usable.some((item) => item.instanceId === provider) && (
            <option value={provider}>{provider} (not on this server)</option>
          )}
        </select>
      </Labeled>
      <Labeled label="Model">
        <select
          className={control}
          required
          value={model}
          onChange={(event) => set({ model: event.target.value })}
        >
          <option value="">Choose…</option>
          {models.map((item) => (
            <option key={item.slug} value={item.slug}>
              {item.name}
            </option>
          ))}
          {model && !models.some((item) => item.slug === model) && (
            <option value={model}>{model} (not listed by the provider)</option>
          )}
        </select>
      </Labeled>
    </>
  );
}

type Providers = ReturnType<typeof useFactory>["providers"];
function firstModel(providers: Providers, instanceId?: string): Draft {
  const usable = providers.filter((item) => item.enabled && item.installed);
  const provider =
    instanceId === undefined ? usable[0] : usable.find((item) => item.instanceId === instanceId);
  const models = provider?.models ?? [];
  return {
    provider: provider?.instanceId ?? instanceId ?? "",
    model: (models.find((item) => item.isDefault) ?? models[0])?.slug ?? "",
  };
}

function Labeled({
  label,
  hint,
  optional = false,
  group = false,
  children,
}: {
  label: string;
  hint?: string | undefined;
  optional?: boolean;
  /** Holds several controls, so clicking its name must not press the first one. */
  group?: boolean;
  children: ReactNode;
}) {
  const Tag = group ? "div" : "label";
  return (
    <Tag className="block" {...(group ? { role: "group", "aria-label": label } : {})}>
      <span className="mb-1.5 flex items-baseline gap-2 font-medium">
        {label}
        {optional && <span className="text-xs font-normal text-muted">Optional</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs leading-4 text-muted">{hint}</span>}
    </Tag>
  );
}

const NEW_KEY = "new:";
/** Rows added to a map get their id from what was typed, once it is final. */
function withIds(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  const named: Draft = {};
  for (const [key, item] of Object.entries(value)) if (!key.startsWith(NEW_KEY)) named[key] = item;
  for (const [key, item] of Object.entries(value))
    if (key.startsWith(NEW_KEY)) named[newId(String((item as Draft).action ?? ""), named)] = item;
  return named;
}

function Rows({
  field,
  value,
  change,
}: {
  field: Field & { type: "list" | "map" };
  value: unknown;
  change: (value: unknown) => void;
}) {
  const list = field.type === "list";
  const rows = Object.entries((value ?? {}) as Record<string, Draft>);
  const keep = (next: (readonly [string, Draft])[]) =>
    change(list ? next.map(([, row]) => row) : Object.fromEntries(next));
  const noun = field.label.toLowerCase().replace(/s$/, "");
  return (
    <div className="space-y-2">
      {rows.map(([key, row], index) => (
        <div key={key} className="flex items-start gap-2 rounded-xl border border-line p-3">
          <div className="min-w-0 flex-1 space-y-2">
            {field.fields.map((item) => (
              <div key={item.key}>
                {item.type === "references" ? (
                  <PermissionList
                    value={(row[item.key] ?? []) as string[]}
                    change={(ids) =>
                      keep(
                        rows.map((other, at) =>
                          at === index ? [key, { ...row, [item.key]: ids }] : other,
                        ),
                      )
                    }
                  />
                ) : (
                  <input
                    className={control}
                    aria-label={item.label}
                    placeholder={
                      item.hint.replace(/\.$/, "") + (item.optional ? " (optional)" : "")
                    }
                    required={!item.optional}
                    value={String(row[item.key] ?? "")}
                    onChange={(event) =>
                      keep(
                        rows.map((other, at) =>
                          at === index ? [key, { ...row, [item.key]: event.target.value }] : other,
                        ),
                      )
                    }
                  />
                )}
              </div>
            ))}
          </div>
          <button
            type="button"
            className="tool text-muted hover:text-deletion"
            aria-label={"Remove this " + noun}
            onClick={() => keep(rows.filter((_, at) => at !== index))}
          >
            <X />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="chip text-xs"
        onClick={() => {
          const last = Math.max(0, ...rows.map(([key]) => Number(key.slice(NEW_KEY.length)) || 0));
          keep([...rows, [NEW_KEY + (last + 1), {}]]);
        }}
      >
        <Plus size={14} /> Add {noun}
      </button>
    </div>
  );
}

function FieldControl({
  kind,
  field,
  value,
  change,
}: {
  kind: EntryKind;
  field: Field;
  value: unknown;
  change: (value: unknown) => void;
}) {
  const m = useMessages();
  const hint = field.hint;
  const { label, optional } = field;
  if (field.type === "list" || field.type === "map")
    return (
      <Labeled {...{ label, optional }} group>
        <Rows field={field} value={value} change={change} />
      </Labeled>
    );
  if (field.type === "references")
    return (
      <Labeled {...{ label, optional, hint }} group>
        <PermissionList value={(value ?? []) as string[]} change={change} />
      </Labeled>
    );
  if (field.type === "reference")
    return (
      <Labeled {...{ label, optional }}>
        <Reference to={field.to} value={String(value ?? "")} {...{ optional, change, label }} />
      </Labeled>
    );
  if (field.type === "boolean")
    return (
      <label className="flex items-center gap-2 font-medium">
        <input
          type="checkbox"
          checked={value === true}
          onChange={(event) => change(event.target.checked)}
        />
        {label}
        <span className="text-xs font-normal text-muted">{hint}</span>
      </label>
    );
  if (field.type === "choice") {
    const name = (option: string) => {
      if (kind === "flows") return flowKinds[option as keyof typeof flowKinds].label;
      if (kind === "agents") return m(runtimeModeConfig[option as RuntimeMode].label);
      return placeTypes[option] ?? option;
    };
    const meaning =
      kind === "flows" && value
        ? flowKinds[value as keyof typeof flowKinds].meaning
        : kind === "agents" && value
          ? m(runtimeModeConfig[value as RuntimeMode].description)
          : undefined;
    return (
      <Labeled {...{ label, optional }} hint={meaning}>
        <select
          className={control}
          required={!optional}
          value={String(value ?? "")}
          onChange={(event) => change(event.target.value)}
        >
          <option value="">Choose…</option>
          {field.options.map((option) => (
            <option key={option} value={option}>
              {name(option)}
            </option>
          ))}
        </select>
      </Labeled>
    );
  }
  if (field.key === "color")
    return (
      <Labeled {...{ label, hint }} group>
        <Colors value={String(value ?? "")} change={change} />
      </Labeled>
    );
  const Tag = field.key === "message" ? "textarea" : "input";
  return (
    <Labeled {...{ label, optional, hint }}>
      <Tag
        className={control + " [field-sizing:content] min-h-9"}
        required={!optional}
        value={String(value ?? "")}
        onChange={(event) => change(event.target.value)}
      />
    </Labeled>
  );
}

const notes: Partial<Record<EntryKind, string>> = {
  flows: "Flows are saved and shown on the graph. They don't start agents yet.",
  services: "Permissions are saved here and not enforced yet.",
  environments:
    "Only agents on this server can be started for now. Other computers and Vercel are saved, not connected yet.",
};

export function EntryForm({
  target: { kind, id, preset = {} },
  done,
  removed,
}: {
  target: FormTarget;
  done: (id: string) => void;
  removed: () => void;
}) {
  const factory = useFactory();
  const { graph, save, canEdit, viewer, server, providers } = factory;
  const { definitions } = graph;
  const current = id === null ? null : entryAt(definitions, kind, id);
  const [before, setBefore] = useState(current);
  const [typed, setDraft] = useState<Draft>(() => {
    if (before !== null) return before as Draft;
    if (kind !== "agents") return preset;
    return {
      runs_on: server,
      permissions: "approval-required",
      ...firstModel(providers),
      ...preset,
    };
  });
  // They may say who they are only once the form is open.
  const draft: Draft = id === null && kind === "agents" ? { owner: viewer ?? "", ...typed } : typed;
  const [typedId, setTypedId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const set = (change: Draft) => setDraft((now) => ({ ...now, ...change }));

  const noun = nouns[kind];
  const name = String(draft.name ?? "") || id || "";
  const moved = id !== null && !busy && !Equal.equals(current, before);
  const fields = entryFields[kind].filter(
    ({ key }) =>
      // Tools have their own editor, and the team's color wins over the agent's.
      !(kind === "agents" && (key === "tools" || (key === "color" && draft.team))),
  );
  const asksId = id === null && !entryFields[kind].some(({ key }) => key === "name");

  async function run(changes: Change[], summary: string, then: () => void) {
    setBusy(true);
    setError(null);
    const failure = await save(changes, summary);
    setBusy(false);
    if (failure === null) then();
    else setError(failure);
  }

  function submit() {
    // In the order the schema lists them, which is how a new entry reads in its file.
    const after = Object.fromEntries(
      entryFields[kind].flatMap(({ key }) => {
        const entered =
          kind === "services" && key === "permissions" ? withIds(draft[key]) : draft[key];
        // Tools have their own editor, where none allowed is not the same as none listed.
        const value = key === "tools" ? entered : tidy(entered);
        return value === undefined ? [] : [[key, value]];
      }),
    ) as Draft;
    const flow = kind === "flows" ? `${String(draft.from)}-${String(draft.to)}` : null;
    const entryId = id ?? (newId(flow ?? (asksId ? typedId : name), definitions[kind]) as string);
    const changes: Change[] = [{ kind, id: entryId, before, after }];
    const place = "agent." + entryId;
    // A position is inside the team it was set in, so it means nothing in another.
    if (
      kind === "agents" &&
      before !== null &&
      (before as Draft).team !== after.team &&
      place in definitions.layout
    )
      changes.push({ kind: "layout", id: place, after: null });
    const shown = flow
      ? `from ${definitions.agents[String(draft.from)]?.name} to ${definitions.agents[String(draft.to)]?.name}`
      : name || entryId;
    void run(changes, `${id === null ? "Add" : "Edit"} ${noun} ${shown}`, () => done(entryId));
  }

  const gone = id === null ? [] : removal(definitions, kind, id);
  const flows = gone.filter((change) => change.kind === "flows" && kind !== "flows").length;
  const members = gone.filter((change) => change.kind === "agents" && kind !== "agents").length;

  return (
    <form
      className="space-y-5 pb-6"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {notes[kind] && <Note>{notes[kind]}</Note>}
      {moved && (
        <div className="rounded-lg border border-warning/40 bg-notice px-3 py-2 text-xs leading-5 text-warning">
          {current === null
            ? "Someone deleted this while you had it open."
            : "Someone changed this while you had it open."}{" "}
          {current !== null && (
            <button
              type="button"
              className="font-semibold underline underline-offset-2"
              onClick={() => {
                setBefore(current);
                setDraft(current as Draft);
                setError(null);
              }}
            >
              Show their version
            </button>
          )}
        </div>
      )}
      <fieldset disabled={!canEdit || busy} className="min-w-0 space-y-5">
        {asksId && kind !== "flows" && (
          <Labeled label="Name" hint="Lowercase letters, digits and dashes, such as office-mac.">
            <input
              className={control}
              required
              value={typedId}
              onChange={(event) => setTypedId(event.target.value)}
            />
          </Labeled>
        )}
        {fields.map((field) =>
          kind === "agents" && field.key === "provider" ? (
            <ProviderFields key="provider" draft={draft} set={set} />
          ) : kind === "agents" && field.key === "model" ? null : (
            <FieldControl
              key={field.key}
              kind={kind}
              field={field}
              value={draft[field.key]}
              change={(value) => set({ [field.key]: value })}
            />
          ),
        )}
        {error && <Failure>{error}</Failure>}
        <div className="flex items-center gap-2">
          <button className="primary" disabled={moved}>
            {busy ? "Saving…" : id === null ? "Add " + noun : "Save"}
          </button>
          {id !== null && !confirming && (
            <button
              type="button"
              className="chip ml-auto text-deletion"
              onClick={() => setConfirming(true)}
            >
              <Trash2 size={14} /> Delete
            </button>
          )}
        </div>
        {confirming && id !== null && (
          <div
            ref={(box) => box?.scrollIntoView({ block: "nearest" })}
            className="scroll-mb-6 rounded-xl border border-deletion/40 p-3"
          >
            <p className="leading-5">
              Delete {name}?
              {flows > 0 && ` Its ${flows === 1 ? "flow goes" : flows + " flows go"} too.`}
              {members > 0 &&
                ` Its ${members === 1 ? "agent stays" : members + " agents stay"}, without a team.`}
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                className="primary bg-deletion"
                onClick={() => void run(gone, `Delete ${noun} ${name}`, removed)}
              >
                Delete
              </button>
              <button type="button" className="chip" onClick={() => setConfirming(false)}>
                Keep
              </button>
            </div>
          </div>
        )}
      </fieldset>
    </form>
  );
}

/** Asked once per device. It names changes in the history and grants nothing. */
export function WhoAreYou({ close, edit }: { close: () => void; edit: (person: string) => void }) {
  const { graph, viewer, setViewer, save, canEdit } = useFactory();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function add() {
    const person = newId(name, graph.definitions.people);
    setBusy(true);
    const failure = await save(
      [{ kind: "people", id: person, after: { name: name.trim() } }],
      "Add person " + name.trim(),
      person,
    );
    setBusy(false);
    if (failure !== null) return setError(failure);
    setViewer(person);
    close();
  }
  return (
    <div className="absolute inset-0 z-40 grid place-items-center bg-canvas/80 p-4">
      <div
        role="dialog"
        aria-label="Who are you?"
        className="max-h-full w-full max-w-sm overflow-y-auto rounded-2xl border border-line bg-panel p-5 shadow-lg"
      >
        <h2 className="text-lg font-semibold tracking-tight">Who are you?</h2>
        <p className="mt-1 text-xs leading-5 text-muted">
          Your name goes next to the changes you make, and shows which agents wait on you. It isn't
          a sign-in.
        </p>
        <div className="mt-4 space-y-1">
          {graph.people.map((person) => (
            <button
              key={person.id}
              className="row px-2 py-2 aria-pressed:bg-hover"
              aria-pressed={viewer === person.id}
              onClick={() => {
                setViewer(person.id);
                close();
              }}
            >
              <Avatar person={person.id} />
              {person.name}
              <ChevronRight size={14} className="ml-auto text-muted" />
            </button>
          ))}
        </div>
        {canEdit && (
          <form
            className="mt-4 space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              void add();
            }}
          >
            <div className="flex gap-2">
              <input
                className={control}
                aria-label="Your name"
                placeholder={graph.people.length ? "Someone else: your name" : "Your name"}
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
              <button className="primary" disabled={busy || !name.trim()}>
                {busy ? "Adding…" : "Continue"}
              </button>
            </div>
            {error && <Failure>{error}</Failure>}
          </form>
        )}
        <div className="mt-4 flex justify-between text-xs text-muted">
          <button className="hover:text-ink" onClick={close}>
            {viewer ? "Close" : "Just looking"}
          </button>
          {viewer && canEdit && (
            <button className="hover:text-ink" onClick={() => edit(viewer)}>
              Edit {personName(graph, viewer)}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
