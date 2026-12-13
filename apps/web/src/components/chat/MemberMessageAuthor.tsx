import { findMember, memberInitials } from "@t3tools/client-runtime/state/members";
import type { EnvironmentId, Member, MemberId } from "@t3tools/contracts";

import { memberEnvironment } from "../../state/members";
import { useEnvironmentQuery } from "../../state/query";

/** The member who sent a message, unless it is the person reading it. */
export function useOtherMemberAuthor(
  environmentId: EnvironmentId,
  senderMemberId: MemberId | undefined,
): Member | undefined {
  const snapshot = useEnvironmentQuery(
    senderMemberId === undefined ? null : memberEnvironment.snapshot({ environmentId, input: {} }),
  ).data;
  if (snapshot === null || senderMemberId === snapshot.me) return undefined;
  return findMember(snapshot.members, senderMemberId);
}

/** The author's name and initials above their message, where a guest's name sits. */
export function MemberMessageName({ member }: { readonly member: Member }) {
  return (
    <p className="me-1 flex items-center gap-1 text-2xs text-muted-foreground">
      <span
        aria-hidden
        className="flex size-4 items-center justify-center rounded-full bg-muted font-medium text-4xs text-foreground/80"
      >
        {memberInitials(member.displayName)}
      </span>
      {member.displayName}
    </p>
  );
}
