import { useAtomValue } from "@effect/atom-react";
import {
  AuthAccessReadScope,
  type AuthClientSession,
  type EnvironmentId,
  type Member,
  ORGANIZATION_LOGO_MAX_BYTES,
  ORGANIZATION_LOGO_MIME_TYPES,
  type Organization,
  type OrganizationLogoUpload,
} from "@t3tools/contracts";
import { msg, T, useGT, useMessages } from "gt-react";
import { useId, useState } from "react";

import { useAssetUrlState } from "~/assets/assetUrls";
import { authEnvironment } from "~/state/auth";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { memberEnvironment, useEnvironmentMembers } from "~/state/members";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { toastManager } from "../ui/toast";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { countSessionsByMember, toDesktopClientSessionRecord } from "./ConnectionsSettings.logic";
import { MembersSettings } from "./MembersSettings";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";

const ROLE_LABELS = {
  admin: msg({ context: "member role" })`Admin`,
  member: msg({ context: "member role" })`Member`,
} as const;

/** This server's organization: who you are in it, its name and logo, and its members. */
export function OrganizationSettings() {
  const environmentId = usePrimaryEnvironmentId();
  const snapshot = useEnvironmentMembers(environmentId);
  if (environmentId === null || snapshot === null) {
    return (
      <SettingsPageContainer>
        <p className="text-sm text-muted-foreground">
          <T>Connect to this computer's server to see its organization.</T>
        </p>
      </SettingsPageContainer>
    );
  }
  const me = snapshot.members.find((member) => member.id === snapshot.me);
  return (
    <SettingsPageContainer>
      {me === undefined ? null : (
        <ProfileSection
          environmentId={environmentId}
          me={me}
          organization={snapshot.organization}
        />
      )}
      {snapshot.organization === null ? null : (
        <GeneralSection environmentId={environmentId} organization={snapshot.organization} />
      )}
      <OrganizationMembers environmentId={environmentId} />
    </SettingsPageContainer>
  );
}

function ProfileSection({
  environmentId,
  me,
  organization,
}: {
  readonly environmentId: EnvironmentId;
  readonly me: Member;
  readonly organization: Organization | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const updateMe = useAtomCommand(memberEnvironment.updateMe);
  const canRename = useAtomValue(memberEnvironment.updateMe.permissionAtom(environmentId));
  return (
    <SettingsSection id="profile" title={gt`Your profile`}>
      <SettingsRow
        title={gt`Your name`}
        description={gt`Shown on your messages and answers, including ones you already sent.`}
        control={
          <NameField
            label={gt`Your name`}
            value={me.displayName}
            disabled={!canRename}
            onSave={async (displayName) =>
              (await updateMe({ environmentId, input: { displayName } }))._tag === "Success"
            }
          />
        }
      />
      <SettingsRow
        title={gt`Role`}
        description={
          organization === null
            ? undefined
            : gt`Your role in ${{ organization: organization.name }}. Admins change roles.`
        }
        control={<span className="text-sm text-muted-foreground">{m(ROLE_LABELS[me.role])}</span>}
      />
    </SettingsSection>
  );
}

function GeneralSection({
  environmentId,
  organization,
}: {
  readonly environmentId: EnvironmentId;
  readonly organization: Organization;
}) {
  const gt = useGT();
  const update = useAtomCommand(memberEnvironment.updateOrganization);
  const canEdit = useAtomValue(memberEnvironment.updateOrganization.permissionAtom(environmentId));
  const inputId = useId();
  const [uploading, setUploading] = useState(false);

  const uploadLogo = async (file: File) => {
    const mimeType = ORGANIZATION_LOGO_MIME_TYPES.find((type) => type === file.type);
    if (mimeType === undefined || file.size > ORGANIZATION_LOGO_MAX_BYTES) {
      toastManager.add({
        type: "error",
        title: gt`Choose a PNG, JPEG, WebP or GIF image up to 512 KB.`,
      });
      return;
    }
    setUploading(true);
    const logo: OrganizationLogoUpload = { mimeType, dataBase64: await readBase64(file) };
    await update({ environmentId, input: { logo } });
    setUploading(false);
  };

  return (
    <SettingsSection id="organization-general" title={gt`Organization`}>
      <SettingsRow
        title={gt`Name`}
        description={gt`Everyone who signs in to this server sees it.`}
        control={
          canEdit ? (
            <NameField
              label={gt`Organization name`}
              value={organization.name}
              onSave={async (name) =>
                (await update({ environmentId, input: { name } }))._tag === "Success"
              }
            />
          ) : (
            <span className="text-sm text-foreground">{organization.name}</span>
          )
        }
      />
      <SettingsRow
        title={gt`Logo`}
        control={
          <div className="flex items-center gap-2">
            <OrganizationLogo environmentId={environmentId} organization={organization} />
            {canEdit ? (
              <>
                <input
                  id={inputId}
                  type="file"
                  accept={ORGANIZATION_LOGO_MIME_TYPES.join(",")}
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    if (file !== undefined) void uploadLogo(file);
                  }}
                />
                <Button
                  size="xs"
                  variant="outline"
                  disabled={uploading}
                  render={<label htmlFor={inputId} />}
                >
                  {organization.logoAssetId === undefined ? gt`Upload` : gt`Replace`}
                </Button>
                {organization.logoAssetId === undefined ? null : (
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={uploading}
                    onClick={() => void update({ environmentId, input: { logo: null } })}
                  >
                    <T>Remove</T>
                  </Button>
                )}
              </>
            ) : null}
          </div>
        }
      />
    </SettingsSection>
  );
}

export function OrganizationLogo({
  environmentId,
  organization,
}: {
  readonly environmentId: EnvironmentId;
  readonly organization: Organization;
}) {
  const logo = useAssetUrlState(
    environmentId,
    organization.logoAssetId === undefined
      ? null
      : { _tag: "organization-logo", logoAssetId: organization.logoAssetId },
  );
  return logo._tag === "Success" ? (
    <img src={logo.url} alt="" className="size-8 rounded-md object-cover" />
  ) : (
    <span
      aria-hidden
      className="flex size-8 items-center justify-center rounded-md bg-muted text-xs font-medium text-foreground/80"
    >
      {organization.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function OrganizationMembers({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const canReadAccess = useEnvironmentScope(environmentId, AuthAccessReadScope);
  const accessChanges = useEnvironmentQuery(
    canReadAccess ? authEnvironment.accessChanges({ environmentId, input: null }) : null,
  ).data;
  return (
    <MembersSettings
      environmentId={environmentId}
      servedByEnvironment
      sessionCounts={
        accessChanges?.type === "snapshot"
          ? countSessionsByMember(
              accessChanges.payload.clientSessions.map((session: AuthClientSession) =>
                toDesktopClientSessionRecord(session),
              ),
            )
          : null
      }
    />
  );
}

function NameField({
  label,
  value,
  disabled = false,
  onSave,
}: {
  readonly label: string;
  readonly value: string;
  readonly disabled?: boolean;
  readonly onSave: (next: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const shown = draft ?? value;
  const trimmed = shown.trim();
  const changed = draft !== null && trimmed !== "" && trimmed !== value;
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!changed) return;
        setSaving(true);
        if (await onSave(trimmed)) setDraft(null);
        setSaving(false);
      }}
    >
      <Input
        aria-label={label}
        dir="auto"
        size="sm"
        className="w-48"
        value={shown}
        disabled={disabled || saving}
        onChange={(event) => setDraft(event.target.value)}
      />
      {changed ? (
        <Button size="xs" type="submit" disabled={saving}>
          <T>Save</T>
        </Button>
      ) : null}
    </form>
  );
}

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result);
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
