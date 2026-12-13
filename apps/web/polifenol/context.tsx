import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  type EnvironmentId,
  factoryMainEnvironment,
  type FactoryProblem,
  type FactorySnapshot,
  type ProjectId,
  type ServerProvider,
  type ThreadId,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { createContext, use, useState, type ReactNode } from "react";

import { stackedThreadToast, toastManager } from "../src/components/ui/toast";
import { useLocalStorage } from "../src/hooks/useLocalStorage";
import { useProjects } from "../src/state/entities";
import { useEnvironmentProviders } from "../src/state/environments";
import { factoryEnvironment } from "../src/state/factory";
import { useAtomCommand } from "../src/state/use-atom-command";
import {
  addEdits,
  type Agent,
  buildGraph,
  type Change,
  type Graph,
  type PendingEdits,
  type Run,
  toFactoryChange,
  unsettled,
  withEdits,
} from "./factory";

type Factory = {
  environmentId: EnvironmentId;
  graph: Graph;
  directory: string;
  /** Why the files as they are now can't be used. Nothing can be saved until they are fixed. */
  problems: readonly FactoryProblem[];
  canEdit: boolean;
  /** The person at this device, as they say. */
  viewer: string | null;
  setViewer: (person: string) => void;
  providers: readonly ServerProvider[];
  /** Id of the connected server in environments.yaml, or the one it gets with its first agent. */
  server: string;
  /** Writes the changes to the files. Gives back what went wrong, or null. */
  save: (changes: Change[], summary: string, person?: string) => Promise<string | null>;
  /** The same, for a change made without a form: a toast says what went wrong. */
  quickSave: (changes: Change[], summary: string) => void;
  start: (
    agent: string,
    project: ProjectId,
    prompt: string,
  ) => Promise<{ thread: ThreadId } | { error: string }>;
};

const FactoryContext = createContext<Factory | null>(null);
const StoredPerson = Schema.NullOr(Schema.String);

const runsOn = (entry: unknown) => (entry as { runs_on?: string } | null)?.runs_on;
const failureText = (result: Parameters<typeof squashAtomCommandFailure>[0]) => {
  const error = squashAtomCommandFailure(result);
  return error instanceof Error ? error.message : String(error);
};

export function FactoryProvider({
  environmentId,
  label,
  snapshot,
  children,
}: {
  environmentId: EnvironmentId;
  label: string;
  snapshot: FactorySnapshot;
  children: ReactNode;
}) {
  const [edits, setEdits] = useState<PendingEdits>({});
  const waiting = unsettled(snapshot.definitions, edits);
  if (waiting !== edits) setEdits(waiting);
  const definitions = withEdits(snapshot.definitions, waiting);
  const [stored, setViewer] = useLocalStorage(
    "polifenol.person:" + environmentId,
    null,
    StoredPerson,
  );
  const viewer = stored !== null && stored in definitions.people ? stored : null;
  const providers = useEnvironmentProviders().get(environmentId) ?? [];
  const allowed = useAtomValue(factoryEnvironment.edit.permissionAtom(environmentId));
  const edit = useAtomCommand(factoryEnvironment.edit, { reportFailure: false });
  const startAgent = useAtomCommand(factoryEnvironment.start, { reportFailure: false });

  const server = factoryMainEnvironment(definitions);

  const save: Factory["save"] = async (wanted, summary, person = viewer ?? undefined) => {
    const needsServer =
      !Object.hasOwn(definitions.environments, server) &&
      wanted.some(({ kind, after }) => kind === "agents" && runsOn(after) === server);
    const changes: Change[] = needsServer
      ? [{ kind: "environments", id: server, after: { type: "t3", main: true } }, ...wanted]
      : wanted;
    const input = {
      changes: changes.map((change) => toFactoryChange(definitions, change)),
      summary: summary.slice(0, 200),
      ...(person === undefined ? {} : { person }),
    };
    setEdits((current) => addEdits(current, definitions, changes));
    const result = await edit({ environmentId, input });
    if (result._tag === "Success") return null;
    setEdits((current) => {
      const next = { ...current };
      for (const { kind, id } of changes) delete next[kind + "/" + id];
      return next;
    });
    return isAtomCommandInterrupted(result) ? "The change wasn't saved." : failureText(result);
  };

  const value: Factory = {
    environmentId,
    graph: buildGraph(definitions, snapshot, label),
    directory: snapshot.directory,
    problems: snapshot.problems,
    canEdit: allowed && snapshot.problems.length === 0,
    viewer,
    setViewer,
    providers,
    server,
    save,
    quickSave: (changes, summary) =>
      void save(changes, summary).then((failure) => {
        if (failure !== null)
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: "The change wasn't saved",
              description: failure,
            }),
          );
      }),
    start: async (agent, project, prompt) => {
      const result = await startAgent({ environmentId, input: { agent, project, prompt } });
      return result._tag === "Success" ? result.value : { error: failureText(result) };
    },
  };
  return <FactoryContext value={value}>{children}</FactoryContext>;
}

export function useFactory() {
  const factory = use(FactoryContext);
  if (factory === null) throw new Error("The graph's data was read outside its provider.");
  return factory;
}

/** Names the project of a chat. Another computer says it; this server's projects are known here. */
export function useProjectTitle() {
  const { environmentId } = useFactory();
  const projects = useProjects();
  return ({ project, project_title }: Run) =>
    project_title ??
    projects.find((item) => item.environmentId === environmentId && item.id === project)?.title ??
    "";
}

/** Why an agent can't run where its entry says, as far as the connected server knows. */
export function agentWarning(agent: Agent, { server, providers }: Factory): string | null {
  // Providers arrive after the files do, and none yet is not the same as none.
  if (agent.entry.runs_on !== server || providers.length === 0) return null;
  const { provider: id, model } = agent.entry;
  const provider = providers.find((item) => item.instanceId === id);
  if (provider === undefined) return `This server has no provider called ${id}.`;
  const name = provider.displayName ?? id;
  if (!provider.installed) return `${name} isn't installed on this server.`;
  if (!provider.enabled) return `${name} is turned off on this server.`;
  const listed = provider.models.some(
    (item) => item.slug === model || item.aliases?.includes(model),
  );
  if (provider.models.length > 0 && !listed) return `${name} doesn't list the model ${model}.`;
  return null;
}
