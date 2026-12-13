import { findMember, memberInitials } from "@t3tools/client-runtime/state/members";
import type { EnvironmentId, MemberId } from "@t3tools/contracts";
import { View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { memberEnvironment } from "../../state/members";
import { useEnvironmentQuery } from "../../state/query";

/** Another member's name and initials above their message; nothing for the reader's own. */
export function MemberMessageName(props: {
  readonly environmentId: EnvironmentId;
  readonly memberId: MemberId;
}) {
  const snapshot = useEnvironmentQuery(
    memberEnvironment.snapshot({ environmentId: props.environmentId, input: {} }),
  ).data;
  const member =
    snapshot === null || snapshot.me === props.memberId
      ? undefined
      : findMember(snapshot.members, props.memberId);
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
