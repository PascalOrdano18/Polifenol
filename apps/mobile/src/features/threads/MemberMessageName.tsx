import { findMember, memberInitials } from "@t3tools/client-runtime/state/members";
import type { EnvironmentId, MemberId } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { memberEnvironment } from "../../state/members";
import { useEnvironmentQuery } from "../../state/query";

function useOtherMember(environmentId: EnvironmentId, memberId: MemberId | undefined) {
  const snapshot = useEnvironmentQuery(
    memberId === undefined ? null : memberEnvironment.snapshot({ environmentId, input: {} }),
  ).data;
  return snapshot === null || snapshot.me === memberId
    ? undefined
    : findMember(snapshot.members, memberId);
}

/** Another member's name and initials above their message; nothing for the reader's own. */
export function MemberMessageName(props: {
  readonly environmentId: EnvironmentId;
  readonly memberId: MemberId;
}) {
  const member = useOtherMember(props.environmentId, props.memberId);
  if (member === undefined) return null;
  return (
    <View className="mb-1 flex-row items-center gap-1 pr-1">
      <View className="size-4 items-center justify-center rounded-full bg-subtle">
        <Text className="font-t3-medium text-3xs text-foreground-muted">
          {memberInitials(member.displayName)}
        </Text>
      </View>
      <Text className="font-t3-medium text-2xs text-foreground-muted" numberOfLines={1}>
        {member.displayName}
      </Text>
    </View>
  );
}

/** Who answered a question or approval, when it was another member. */
export function MemberAnsweredBy(props: {
  readonly environmentId: EnvironmentId;
  readonly memberId: MemberId | undefined;
}) {
  const gt = useGT();
  const member = useOtherMember(props.environmentId, props.memberId);
  if (member === undefined) return null;
  return (
    <Text numberOfLines={1} className="shrink-0 text-xs text-foreground-muted">
      {gt`Answered by ${{ name: member.displayName }}`}
    </Text>
  );
}
