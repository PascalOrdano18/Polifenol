import type { EnvironmentId, Member, Organization } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useId, useState, type ReactNode } from "react";

import { usePrimaryEnvironmentId } from "../../state/environments";
import { memberEnvironment, useEnvironmentMembers } from "../../state/members";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { StandalonePage, StandalonePageHeader } from "../ui/standalone-page";

/**
 * Asks for what this server is missing before the app opens: the organization, from its first
 * admin, and from someone who just opened an invite, the name the admin gave them, to confirm.
 */
export function OrganizationGate({ children }: { readonly children: ReactNode }) {
  const environmentId = usePrimaryEnvironmentId();
  const snapshot = useEnvironmentMembers(environmentId);
  // An older server, or one still connecting, opens the app as before.
  if (environmentId === null || snapshot === null) return children;
  const me = snapshot.members.find((member) => member.id === snapshot.me);
  if (snapshot.organization === null) {
    return me?.role === "admin" ? <CreateOrganization environmentId={environmentId} /> : children;
  }
  if (me !== undefined && me.joinedAt === undefined) {
    return (
      <JoinOrganization
        environmentId={environmentId}
        me={me}
        organization={snapshot.organization}
      />
    );
  }
  return children;
}

function CreateOrganization({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const formId = useId();
  const create = useAtomCommand(memberEnvironment.createOrganization);
  const [name, setName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const canSubmit = name.trim() !== "" && displayName.trim() !== "" && !busy;
  return (
    <StandalonePage>
      <StandalonePageHeader
        title={gt`Create your organization`}
        description={gt`Everyone you invite to this server joins it. You are its first admin.`}
      />
      <form
        className="mt-6 grid gap-4"
        autoComplete="off"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!canSubmit) return;
          setBusy(true);
          await create({
            environmentId,
            input: { name: name.trim(), displayName: displayName.trim() },
          });
          setBusy(false);
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor={`${formId}-organization`}>
            <T>Organization name</T>
          </Label>
          <Input
            id={`${formId}-organization`}
            dir="auto"
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${formId}-name`}>
            <T>Your name</T>
          </Label>
          <Input
            id={`${formId}-name`}
            dir="auto"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
          />
        </div>
        <div>
          <Button size="sm" type="submit" disabled={!canSubmit}>
            {busy ? gt`Creating…` : gt`Create organization`}
          </Button>
        </div>
      </form>
    </StandalonePage>
  );
}

function JoinOrganization({
  environmentId,
  me,
  organization,
}: {
  readonly environmentId: EnvironmentId;
  readonly me: Member;
  readonly organization: Organization;
}) {
  const gt = useGT();
  const formId = useId();
  const updateMe = useAtomCommand(memberEnvironment.updateMe);
  const [displayName, setDisplayName] = useState(me.displayName);
  const [busy, setBusy] = useState(false);
  const canSubmit = displayName.trim() !== "" && !busy;
  return (
    <StandalonePage>
      <StandalonePageHeader
        title={gt`You're invited to ${{ organization: organization.name }}`}
        description={gt`Check the name your admin gave you. Others see it on your messages, and you can change it later in Settings.`}
      />
      <form
        className="mt-6 grid gap-4"
        autoComplete="off"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!canSubmit) return;
          setBusy(true);
          await updateMe({ environmentId, input: { displayName: displayName.trim() } });
          setBusy(false);
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor={`${formId}-name`}>
            <T>Your name</T>
          </Label>
          <Input
            id={`${formId}-name`}
            dir="auto"
            autoFocus
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
          />
        </div>
        <div>
          <Button size="sm" type="submit" disabled={!canSubmit}>
            {busy ? gt`Joining…` : gt`Join ${{ organization: organization.name }}`}
          </Button>
        </div>
      </form>
    </StandalonePage>
  );
}
