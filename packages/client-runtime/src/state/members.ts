import {
  type Member,
  type MemberId,
  type ProviderInstanceConfig,
  type ProviderInstanceId,
  providerInstanceOwner,
  WS_METHODS,
} from "@t3tools/contracts";
import type { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

/** An environment's organization, its people, and which of them this client signs in as. */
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
    updateMe: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:members:update-me",
      tag: WS_METHODS.membersUpdateMe,
    }),
    createOrganization: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:organization:create",
      tag: WS_METHODS.organizationCreate,
    }),
    updateOrganization: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:organization:update",
      tag: WS_METHODS.organizationUpdate,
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

/**
 * Whether `me` may pick an instance: one on their own account, or the one the thread already runs
 * on, which stays its owner's whoever writes. Without a member (a server from before members)
 * every instance qualifies. The server enforces the same rule.
 */
export const canChooseProviderInstance = (
  me: MemberId | undefined,
  instances: Readonly<Record<ProviderInstanceId, ProviderInstanceConfig>>,
  instanceId: ProviderInstanceId,
  threadInstanceId?: ProviderInstanceId,
): boolean =>
  me === undefined ||
  instanceId === threadInstanceId ||
  providerInstanceOwner(instances[instanceId]) === me;

/** The member whose account an instance signs in with, unless it is `me`'s own. */
export const otherProviderInstanceOwner = (
  members: ReadonlyArray<Member> | undefined,
  me: MemberId | undefined,
  instance: ProviderInstanceConfig | undefined,
): Member | undefined => {
  const owner = providerInstanceOwner(instance);
  return me === undefined || owner === me ? undefined : findMember(members, owner);
};
