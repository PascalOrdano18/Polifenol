import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts";
import { msg } from "gt-i18n";
import { useState } from "react";

import { useMessages } from "../../i18n/messages.ts";
import { memberEnvironment, useEnvironmentMembers } from "../../state/members.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { GroupedSection } from "../../ui/Grouped.tsx";
import { ActionRow, FieldRow } from "./controls.tsx";

/** apps/mobile's OrganizationSection: the server's organization, your role, and your name. */
export function OrganizationSection(props: { readonly environmentId: EnvironmentId }) {
  const m = useMessages();
  const snapshot = useEnvironmentMembers(props.environmentId);
  const [name, setName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const me = snapshot?.members.find((member) => member.id === snapshot.me);
  if (snapshot === null || me === undefined) return null;
  const trimmed = (name ?? me.displayName).trim();
  return (
    <GroupedSection
      title={snapshot.organization?.name ?? m(msg("Organization"))}
      footer={
        me.role === "admin"
          ? m(msg({ context: "member role" })`Admin`)
          : m(msg({ context: "member role" })`Member`)
      }
    >
      <FieldRow
        placeholder={m(msg("Your name"))}
        defaultValue={me.displayName}
        onChange={setName}
      />
      <ActionRow
        icon="checkmark.circle"
        title={m(msg("Save"))}
        busy={saving}
        disabled={trimmed === "" || trimmed === me.displayName}
        onPress={() => {
          setSaving(true);
          void runAtomCommand(appAtomRegistry, memberEnvironment.updateMe, {
            environmentId: props.environmentId,
            input: { displayName: trimmed },
          }).then(() => setSaving(false));
        }}
      />
    </GroupedSection>
  );
}
