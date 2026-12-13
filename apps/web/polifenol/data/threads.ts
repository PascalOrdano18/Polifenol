import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, MemberId, ThreadId } from "@t3tools/contracts";

import { environmentThreadShells } from "../../src/state/threads";

/**
 * A thread on this server, as the graph will show it once agents are real. Nothing in the graph
 * reads these yet; see `useGraphThreads`.
 */
export interface GraphThread {
  readonly id: ThreadId;
  readonly title: string;
  readonly status: "idle" | "running" | "waiting" | "failed";
  /** Who started it, when the server recorded one. */
  readonly author: MemberId | null;
  readonly model: string;
  readonly updatedAt: string;
}

const ACTIVE_RUN_STATUSES: ReadonlySet<string> = new Set([
  "preparing",
  "queued",
  "starting",
  "running",
  "waiting",
]);

/**
 * @public
 * The server's unarchived threads, live. Agents in the graph are still the sample's; turning each
 * of these into an agent needs a node to put it in (a project, say) and its tools.
 */
export function useGraphThreads(environmentId: EnvironmentId | null): ReadonlyArray<GraphThread> {
  const threads = useAtomValue(environmentThreadShells.threadShellsAtom);
  if (environmentId === null) return [];
  return threads
    .filter((thread) => thread.environmentId === environmentId && thread.archivedAt === null)
    .map((thread) => ({
      id: thread.id,
      title: thread.title,
      status:
        thread.hasPendingApprovals || thread.hasPendingUserInput
          ? "waiting"
          : thread.runtime?.status === "failed"
            ? "failed"
            : ACTIVE_RUN_STATUSES.has(thread.runtime?.status ?? "idle")
              ? "running"
              : "idle",
      author: thread.senderMemberId ?? null,
      model: thread.modelSelection.model,
      updatedAt: thread.updatedAt,
    }));
}
