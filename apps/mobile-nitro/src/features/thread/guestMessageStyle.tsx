import { useAtomValue } from "@effect/atom-react";
import { findMember } from "@t3tools/client-runtime/state/members";
import type { EnvironmentId, MemberId } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { Text, View } from "nitro-ui-renderer";

import { memberEnvironment } from "../../state/members.ts";
import { useTheme } from "../../ui/theme.ts";

// Web's 14% fuchsia mix over the bubble color, without needing a per-theme token.
const GUEST_TINT_COLOR = "rgba(217, 70, 239, 0.14)";
const GUEST_PENDING_BORDER_LIGHT = "rgba(217, 70, 239, 0.5)";
const GUEST_PENDING_BORDER_DARK = "rgba(240, 171, 252, 0.4)";

/** The guest's name above their message, where "Sent by T3 Code" sits for server messages. */
export function GuestMessageName(props: { readonly name: string }) {
  const theme = useTheme();
  return (
    <Text
      fontSize={11}
      fontWeight="medium"
      color={theme.request}
      numberOfLines={1}
      iosRenderer="label"
      layout={{ marginRight: 4 }}
    >
      {props.name}
    </Text>
  );
}

/** Another member's name above their message, where a guest's sits; nothing for the reader's own. */
export function MemberMessageName(props: {
  readonly environmentId: EnvironmentId;
  readonly memberId: MemberId;
}) {
  const theme = useTheme();
  const snapshot = AsyncResult.getOrElse(
    useAtomValue(memberEnvironment.snapshot({ environmentId: props.environmentId, input: {} })),
    () => null,
  );
  const member =
    snapshot === null || snapshot.me === props.memberId
      ? undefined
      : findMember(snapshot.members, props.memberId);
  if (member === undefined) return null;
  return (
    <Text
      fontSize={11}
      fontWeight="medium"
      color={theme.muted}
      numberOfLines={1}
      iosRenderer="label"
      layout={{ marginRight: 4 }}
    >
      {member.displayName}
    </Text>
  );
}

/** First child of a sent guest bubble, adding the 14% fuchsia tint over the user bubble. */
export function GuestBubbleTint() {
  return (
    <View
      isUserInteractionEnabled={false}
      layout={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      style={{ background: GUEST_TINT_COLOR, cornerRadius: 20 }}
    />
  );
}

export function guestPendingBorderColor(appearance: "light" | "dark"): string {
  return appearance === "dark" ? GUEST_PENDING_BORDER_DARK : GUEST_PENDING_BORDER_LIGHT;
}
