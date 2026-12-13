import { useAtomValue } from "@effect/atom-react";
import { createMemberEnvironmentAtoms } from "@t3tools/client-runtime/state/members";
import type { EnvironmentId, MembersSnapshot } from "@t3tools/contracts";
import { Atom, AsyncResult } from "effect/reactivity";

import { connectionAtomRuntime } from "../connection/runtime.ts";

export const memberEnvironment = createMemberEnvironmentAtoms(connectionAtomRuntime);

const NO_MEMBERS = Atom.make(AsyncResult.initial<MembersSnapshot, never>());

/** An environment's members and who this client is; null until loaded or on a server without members. */
export function useEnvironmentMembers(environmentId: EnvironmentId | null): MembersSnapshot | null {
  return AsyncResult.getOrElse(
    useAtomValue(
      environmentId === null
        ? NO_MEMBERS
        : memberEnvironment.snapshot({ environmentId, input: {} }),
    ),
    () => null,
  );
}
