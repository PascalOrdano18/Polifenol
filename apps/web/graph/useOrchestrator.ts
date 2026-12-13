import { findProjectByPath } from "@t3tools/client-runtime/state/projects";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { useGT } from "gt-react";

import { newProjectId } from "../src/lib/utils";
import { readProjects, useProjects } from "../src/state/entities";
import { projectEnvironment } from "../src/state/projects";
import { useEnvironmentShellHasSnapshot } from "../src/state/shell";
import { useAtomCommand } from "../src/state/use-atom-command";
import { useFactory } from "./context";

/** Start the agent in the server's watched YAML directory, never the last open repo. */
export function useOrchestrator() {
  const gt = useGT();
  const { graph, environmentId, directory, server, canEdit, start } = useFactory();
  const projects = useProjects();
  const ready = useEnvironmentShellHasSnapshot(environmentId);
  const createProject = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const agent =
    graph.agents.get("orchestrator") ??
    [...graph.agents.values()].find((item) => item.name.toLowerCase() === "orchestrator");

  function factoryProject(items: typeof projects) {
    return findProjectByPath(
      items.filter((item) => item.environmentId === environmentId),
      directory,
    );
  }

  return {
    agent,
    projectId: factoryProject(projects)?.id,
    start: async (prompt: string) => {
      if (!agent || !canEdit || agent.entry.runs_on !== server) {
        return { error: gt`The Orchestrator needs access to this graph on its server.` };
      }
      if (!ready) return { error: gt`The selected environment is not connected.` };
      const existing = factoryProject(readProjects());
      if (existing) return start(agent.id, existing.id, prompt);

      // Defer registration until the first message. Another client may add this project first.
      const projectId = newProjectId();
      const result = await createProject({
        environmentId,
        input: {
          projectId,
          title: "Polifenol",
          workspaceRoot: directory,
          createWorkspaceRootIfMissing: false,
          defaultModelSelection: null,
        },
      });
      if (result._tag === "Failure") {
        const concurrent = factoryProject(readProjects());
        if (concurrent) return start(agent.id, concurrent.id, prompt);
        const error = squashAtomCommandFailure(result);
        return { error: error instanceof Error ? error.message : gt`Failed to add project` };
      }
      return start(agent.id, projectId, prompt);
    },
  };
}
