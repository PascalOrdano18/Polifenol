import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { DEFAULT_SERVER_SETTINGS, type ThreadId } from "@t3tools/contracts";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";

import { newMessageId, newThreadId } from "../../src/lib/utils";
import { resolveProjectDefaultProviderModelSelection } from "../../src/providerInstances";
import { useProjects } from "../../src/state/entities";
import { environmentServerConfigsAtom } from "../../src/state/server";
import { threadEnvironment } from "../../src/state/threads";
import { useOrchestrationCommand } from "../../src/state/use-orchestration-command";

/**
 * Starts a real thread on the server from the graph, with the prompt as its first message, and
 * leaves the user where they are. It runs in the project's root with the project's default model.
 */
export function useStartSession() {
  const projects = useProjects().filter((project) => project.archivedAt == null);
  const serverConfigs = useAtomValue(environmentServerConfigsAtom);
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });

  /** Resolves to null when no provider on the project's machine can run it. */
  const start = async (project: EnvironmentProject, prompt: string): Promise<ThreadId | null> => {
    const config = serverConfigs.get(project.environmentId);
    const settings = config?.settings ?? DEFAULT_SERVER_SETTINGS;
    const projectSettings = resolveProjectSettings(settings, project.id, project).settings;
    const modelSelection =
      projectSettings.defaultModelSelection ??
      resolveProjectDefaultProviderModelSelection(config?.providers ?? [], settings, project.id);
    if (modelSelection === null) return null;
    const threadId = newThreadId();
    const runtimeMode = projectSettings.defaultRuntimeMode;
    const createdAt = new Date().toISOString();
    const result = await startTurn({
      environmentId: project.environmentId,
      input: {
        threadId,
        message: { messageId: newMessageId(), role: "user", text: prompt, attachments: [] },
        modelSelection,
        runtimeMode,
        interactionMode: "default",
        titleSeed: prompt,
        bootstrap: {
          createThread: {
            projectId: project.id,
            title: prompt,
            modelSelection,
            runtimeMode,
            interactionMode: "default",
            branch: null,
            worktreePath: null,
            createdAt,
          },
        },
        createdAt,
      },
    });
    if (result._tag === "Failure") throw squashAtomCommandFailure(result);
    return threadId;
  };

  return { projects, start };
}
