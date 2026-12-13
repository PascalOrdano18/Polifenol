import { type Member, type MemberId, WS_METHODS } from "@t3tools/contracts";
import type { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

/** The people of an environment's organization and which of them this client signs in as. */
export function createMemberEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    snapshot: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:members:snapshot",
      tag: WS_METHODS.subscribeMembers,
    }),
    invite: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:members:invite",
      tag: WS_METHODS.membersInvite,
    }),
    update: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:members:update",
      tag: WS_METHODS.membersUpdate,
    }),
    remove: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:members:remove",
      tag: WS_METHODS.membersRemove,
    }),
  };
}

export const findMember = (
  members: ReadonlyArray<Member> | undefined,
  memberId: MemberId | undefined,
): Member | undefined =>
  memberId === undefined ? undefined : members?.find((member) => member.id === memberId);

/** Up to two letters for an avatar: the first of the first and last words. */
export const memberInitials = (displayName: string): string => {
  const words = displayName.trim().split(/\s+/u).filter(Boolean);
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? "") : "";
  return (first + last).toUpperCase();
};
