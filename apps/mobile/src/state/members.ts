import { createMemberEnvironmentAtoms } from "@t3tools/client-runtime/state/members";
import type { EnvironmentId, MembersSnapshot } from "@t3tools/contracts";

import { connectionAtomRuntime } from "../connection/runtime";
import { useEnvironmentQuery } from "./query";

export const memberEnvironment = createMemberEnvironmentAtoms(connectionAtomRuntime);

/** An environment's members and who this client is; null until loaded or on a server without members. */
export function useEnvironmentMembers(environmentId: EnvironmentId | null): MembersSnapshot | null {
  return useEnvironmentQuery(
    environmentId === null ? null : memberEnvironment.snapshot({ environmentId, input: {} }),
  ).data;
}
