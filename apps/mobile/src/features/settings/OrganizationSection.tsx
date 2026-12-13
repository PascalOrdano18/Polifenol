import type { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { TextInput, View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { memberEnvironment, useEnvironmentMembers } from "../../state/members";
import { useAtomCommand } from "../../state/use-atom-command";
import { SettingsSection } from "./components/SettingsSection";

/** The server's organization, your role in it, and your name, which you change here. */
export function OrganizationSection({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const snapshot = useEnvironmentMembers(environmentId);
  const updateMe = useAtomCommand(memberEnvironment.updateMe);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const me = snapshot?.members.find((member) => member.id === snapshot.me);
  if (snapshot === null || me === undefined) return null;
  const shown = draft ?? me.displayName;
  const changed = draft !== null && shown.trim() !== "" && shown.trim() !== me.displayName;
  return (
    <SettingsSection title={snapshot.organization?.name ?? gt`Organization`}>
      <View className="gap-3 p-4">
        <Text className="text-sm text-foreground-muted">
          {me.role === "admin"
            ? gt({ context: "member role" })`Admin`
            : gt({ context: "member role" })`Member`}
        </Text>
        <TextInput
          accessibilityLabel={gt`Your name`}
          className="rounded-lg border border-border-subtle px-3 py-2 text-foreground"
          value={shown}
          editable={!saving}
          onChangeText={setDraft}
        />
        <Button
          label={gt`Save`}
          size="compact"
          disabled={!changed || saving}
          onPress={async () => {
            setSaving(true);
            const result = await updateMe({
              environmentId,
              input: { displayName: shown.trim() },
            });
            if (result._tag === "Success") setDraft(null);
            setSaving(false);
          }}
        />
      </View>
    </SettingsSection>
  );
}
