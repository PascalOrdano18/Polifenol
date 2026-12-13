import { useAtomValue } from "@effect/atom-react";
import { memberInitials } from "@t3tools/client-runtime/state/members";
import {
  type EnvironmentId,
  type Member,
  type MemberId,
  type MemberRole,
  type MembersInviteInput,
  type MembersInviteResult,
  OWNER_MEMBER_ID,
} from "@t3tools/contracts";
import { CheckIcon, CopyIcon, PlusIcon } from "lucide-react";
import { T, useGT, useMessages, msg, part, plural } from "gt-react";
import { useRouter } from "@tanstack/react-router";
import { useId, useState } from "react";

import { requestConfirmDialog } from "~/confirmDialog";
import { memberEnvironment } from "~/state/members";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { resolveCurrentOriginPairingUrl } from "./ConnectionsSettings.logic";
import { ITEM_ROW_CLASSNAME, ITEM_ROW_INNER_CLASSNAME } from "./itemRows";
import { SettingsSection } from "./settingsLayout";

const ROLE_LABELS = {
  admin: msg({ context: "member role" })`Admin`,
  member: msg({ context: "member role" })`Member`,
} as const;

// The Polifenol graph's Invite member button opens this page with this hash.
const INVITE_MEMBER_HASH = "invite-member";

export function MembersSettings({
  environmentId,
  servedByEnvironment,
  sessionCounts,
}: {
  readonly environmentId: EnvironmentId;
  /** Whether this page is served by the environment, so its own address is the invite link. */
  readonly servedByEnvironment: boolean;
  /** Each member's signed-in sessions; null when this client cannot read access. */
  readonly sessionCounts: ReadonlyMap<MemberId, number> | null;
}) {
  const gt = useGT();
  const router = useRouter();
  const snapshot = useEnvironmentQuery(
    memberEnvironment.snapshot({ environmentId, input: {} }),
  ).data;
  const canInvite = useAtomValue(memberEnvironment.invite.permissionAtom(environmentId));
  const invite = useAtomCommand(memberEnvironment.invite);
  const [inviteOpen, setInviteOpen] = useState(
    () => router.state.location.hash === INVITE_MEMBER_HASH,
  );
  const [issued, setIssued] = useState<MembersInviteResult | null>(null);
  const [inviting, setInviting] = useState(false);

  const issueInvite = async (input: MembersInviteInput) => {
    setInviting(true);
    const result = await invite({ environmentId, input });
    setInviting(false);
    if (result._tag !== "Success") return false;
    setIssued(result.value);
    return true;
  };

  if (snapshot === null) return null;
  const members = snapshot.members.filter((member) => member.removedAt === undefined);
  return (
    <SettingsSection
      id="members"
      title={gt`Members`}
      description={gt`Everyone here sees and uses every project and thread. Admins also manage members and providers.`}
      headerAction={
        canInvite ? (
          <Button size="xs" onClick={() => setInviteOpen(true)}>
            <PlusIcon className="size-3" />
            {gt({ context: "verb, invites a person" })`Invite`}
          </Button>
        ) : null
      }
    >
      {members.map((member) => (
        <MemberRow
          key={member.id}
          environmentId={environmentId}
          member={member}
          isMe={member.id === snapshot.me}
          sessionCount={sessionCounts === null ? null : (sessionCounts.get(member.id) ?? 0)}
          canInvite={canInvite}
          inviting={inviting}
          onNewLink={() => void issueInvite({ memberId: member.id })}
        />
      ))}
      <InviteMemberDialog
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        busy={inviting}
        onInvite={async (input) => {
          if (await issueInvite(input)) setInviteOpen(false);
        }}
      />
      <InviteLinkDialog
        issued={issued}
        servedByEnvironment={servedByEnvironment}
        onClose={() => setIssued(null)}
      />
    </SettingsSection>
  );
}

function MemberRow({
  environmentId,
  member,
  isMe,
  sessionCount,
  canInvite,
  inviting,
  onNewLink,
}: {
  readonly environmentId: EnvironmentId;
  readonly member: Member;
  readonly isMe: boolean;
  readonly sessionCount: number | null;
  readonly canInvite: boolean;
  readonly inviting: boolean;
  readonly onNewLink: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const canUpdate = useAtomValue(memberEnvironment.update.permissionAtom(environmentId));
  const canRemove = useAtomValue(memberEnvironment.remove.permissionAtom(environmentId));
  const update = useAtomCommand(memberEnvironment.update);
  const remove = useAtomCommand(memberEnvironment.remove);
  const [busy, setBusy] = useState(false);
  const isOwner = member.id === OWNER_MEMBER_ID;

  const changeRole = async (role: MemberRole) => {
    if (role === member.role) return;
    setBusy(true);
    await update({ environmentId, input: { memberId: member.id, role } });
    setBusy(false);
  };
  const removeMember = async () => {
    const confirmed = await (requestConfirmDialog(
      gt`Remove ${{ name: member.displayName }}? Their devices are signed out now. Their messages keep their name.`,
      { variant: "destructive" },
    ) ?? Promise.resolve(false));
    if (!confirmed) return;
    setBusy(true);
    await remove({ environmentId, input: { memberId: member.id } });
    setBusy(false);
  };

  return (
    <div className={ITEM_ROW_CLASSNAME}>
      <div className={ITEM_ROW_INNER_CLASSNAME}>
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span
            aria-hidden
            className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-foreground/80"
          >
            {memberInitials(member.displayName)}
          </span>
          <div className="min-w-0 space-y-0.5">
            <div className="flex min-h-5 items-center gap-1.5">
              <h3 className="truncate text-sm font-medium text-foreground">{member.displayName}</h3>
              {isMe ? (
                <Badge size="sm" variant="secondary">
                  {gt({ context: "marks the member list row of the person reading it" })`You`}
                </Badge>
              ) : null}
              {isOwner ? (
                <Badge size="sm" variant="outline">
                  {gt({ context: "member who owns the server" })`Owner`}
                </Badge>
              ) : null}
            </div>
            {member.email === undefined && sessionCount === null ? null : (
              <p className="truncate text-xs text-muted-foreground">
                {[
                  member.email,
                  sessionCount === null
                    ? undefined
                    : gt`${plural(
                        { count: sessionCount },
                        {
                          "=0": "No active sessions",
                          one: part`${{ count: sessionCount }} active session`,
                          other: part`${{ count: sessionCount }} active sessions`,
                        },
                      )}`,
                ]
                  .filter((detail) => detail !== undefined)
                  .join(" · ")}
              </p>
            )}
          </div>
        </div>
        <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto sm:justify-end">
          {canUpdate && !isOwner ? (
            <Select
              value={member.role}
              disabled={busy}
              onValueChange={(next) => {
                if (next !== null) void changeRole(next);
              }}
            >
              <SelectTrigger
                size="xs"
                className="w-auto"
                aria-label={gt`Role of ${{ name: member.displayName }}`}
              >
                <SelectValue>{(value: MemberRole) => m(ROLE_LABELS[value])}</SelectValue>
              </SelectTrigger>
              <SelectPopup alignItemWithTrigger={false}>
                <SelectItem value="admin">{m(ROLE_LABELS.admin)}</SelectItem>
                <SelectItem value="member">{m(ROLE_LABELS.member)}</SelectItem>
              </SelectPopup>
            </Select>
          ) : (
            <span className="text-xs text-muted-foreground">{m(ROLE_LABELS[member.role])}</span>
          )}
          {canInvite ? (
            <Button size="xs" variant="outline" disabled={inviting} onClick={onNewLink}>
              {gt({ context: "creates another sign-in link for a member" })`New link`}
            </Button>
          ) : null}
          {canRemove && !isOwner && !isMe ? (
            <Button
              size="xs"
              variant="destructive-outline"
              disabled={busy}
              onClick={() => void removeMember()}
            >
              {gt({ context: "verb, removes a member" })`Remove`}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function InviteMemberDialog({
  open,
  onOpenChange,
  busy,
  onInvite,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly busy: boolean;
  readonly onInvite: (input: MembersInviteInput) => Promise<void>;
}) {
  const gt = useGT();
  const m = useMessages();
  const formId = useId();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<MemberRole>("member");
  const reset = () => {
    setDisplayName("");
    setEmail("");
    setRole("member");
  };
  const canSubmit = displayName.trim() !== "" && !busy;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogPopup className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            <T>Invite a member</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              You get a link to send them. Opening it signs that device in as them, and their
              messages show their name.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <form
            id={formId}
            className="grid gap-4"
            autoComplete="off"
            onSubmit={(event) => {
              event.preventDefault();
              if (!canSubmit) return;
              const trimmedEmail = email.trim();
              void onInvite({
                displayName: displayName.trim(),
                ...(trimmedEmail === "" ? {} : { email: trimmedEmail }),
                role,
              }).then(reset);
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor={`${formId}-name`}>
                <T>Name</T>
              </Label>
              <Input
                id={`${formId}-name`}
                dir="auto"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                autoFocus
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`${formId}-email`}>
                <T>Email (optional)</T>
              </Label>
              <Input
                id={`${formId}-email`}
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`${formId}-role`}>
                <T>Role</T>
              </Label>
              <Select
                value={role}
                onValueChange={(next) => {
                  if (next !== null) setRole(next);
                }}
              >
                <SelectTrigger id={`${formId}-role`}>
                  <SelectValue>{(value: MemberRole) => m(ROLE_LABELS[value])}</SelectValue>
                </SelectTrigger>
                <SelectPopup alignItemWithTrigger={false}>
                  <SelectItem value="member">{m(ROLE_LABELS.member)}</SelectItem>
                  <SelectItem value="admin">{m(ROLE_LABELS.admin)}</SelectItem>
                </SelectPopup>
              </Select>
            </div>
          </form>
        </DialogPanel>
        <DialogFooter variant="bare">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            <T>Cancel</T>
          </Button>
          <Button type="submit" form={formId} disabled={!canSubmit}>
            {busy ? gt`Inviting…` : gt`Create invite link`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

function InviteLinkDialog({
  issued,
  servedByEnvironment,
  onClose,
}: {
  readonly issued: MembersInviteResult | null;
  readonly servedByEnvironment: boolean;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  const url =
    issued !== null && servedByEnvironment
      ? resolveCurrentOriginPairingUrl(issued.credential)
      : null;
  const shared = url ?? issued?.credential ?? "";
  return (
    <Dialog
      open={issued !== null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogPopup className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {issued === null ? null : gt`Invite for ${{ name: issued.member.displayName }}`}
          </DialogTitle>
          <DialogDescription>
            {url === null ? (
              <T>
                Send them this pairing code. To share it as a link or QR code for another address,
                use the pending link under Authorized clients.
              </T>
            ) : (
              <T>Send them this link. It works once, on one device, and expires in 7 days.</T>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="flex items-center gap-2">
            <Input readOnly value={shared} aria-label={gt`Invite link`} />
            <Button
              size="icon"
              variant="outline"
              aria-label={gt`Copy invite`}
              onClick={() => copyToClipboard(shared)}
            >
              {isCopied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}
            </Button>
          </div>
        </DialogPanel>
        <DialogFooter variant="bare">
          <Button onClick={onClose}>
            <T>Done</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
