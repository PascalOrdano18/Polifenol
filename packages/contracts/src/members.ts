import * as Schema from "effect/Schema";

import {
  AuthAccessWriteScope,
  AuthProvidersManageScope,
  AuthRelayConfigureScope,
  AuthRelayWriteScope,
  type AuthEnvironmentScope,
} from "./auth.ts";
import { MemberId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { Organization } from "./organization.ts";

/**
 * A person in the organization this server belongs to. Sessions name the member they act for,
 * so a message, thread or approval records who did it. `subject` on a session is its kind, not
 * a person.
 */
export const MemberRole = Schema.Literals(["admin", "member"]);
export type MemberRole = typeof MemberRole.Type;

export const Member = Schema.Struct({
  id: MemberId,
  displayName: TrimmedNonEmptyString,
  email: Schema.optionalKey(TrimmedNonEmptyString),
  role: MemberRole,
  createdAt: Schema.DateTimeUtc,
  /** When they first confirmed their name; an invited member who has not yet is absent. */
  joinedAt: Schema.optionalKey(Schema.DateTimeUtc),
  /** Removed members stay listed so their past messages keep a name. */
  removedAt: Schema.optionalKey(Schema.DateTimeUtc),
});
export type Member = typeof Member.Type;

/**
 * The member every session without one acts for: the CLI, the desktop app and sessions from
 * before members existed. It cannot be removed or lose its admin role.
 */
export const OWNER_MEMBER_ID = MemberId.make("owner");

/** Managing members, providers and T3 Connect is for admins; a member's session never holds these. */
const MEMBER_ADMIN_ONLY_SCOPES: ReadonlyArray<AuthEnvironmentScope> = [
  AuthAccessWriteScope,
  AuthProvidersManageScope,
  AuthRelayWriteScope,
  AuthRelayConfigureScope,
];

export const scopesForMemberRole = (
  role: MemberRole,
  scopes: ReadonlyArray<AuthEnvironmentScope>,
): ReadonlyArray<AuthEnvironmentScope> =>
  role === "admin" ? scopes : scopes.filter((scope) => !MEMBER_ADMIN_ONLY_SCOPES.includes(scope));

export const MembersSnapshot = Schema.Struct({
  /** Null until someone sets up this server's organization. */
  organization: Schema.NullOr(Organization),
  members: Schema.Array(Member),
  /** The member this client's session acts for. */
  me: MemberId,
});
export type MembersSnapshot = typeof MembersSnapshot.Type;

/** Invites a new person, or with `memberId` issues another link for someone already invited. */
export const MembersInviteInput = Schema.Union([
  Schema.Struct({
    displayName: TrimmedNonEmptyString,
    email: Schema.optionalKey(TrimmedNonEmptyString),
    role: MemberRole,
  }),
  Schema.Struct({ memberId: MemberId }),
]);
export type MembersInviteInput = typeof MembersInviteInput.Type;

export const MembersInviteResult = Schema.Struct({
  member: Member,
  /** A one-time pairing credential; redeeming it signs that device in as `member`. */
  credential: TrimmedNonEmptyString,
  /**
   * A one-time code that links their computer with read-only access, so it can report what runs
   * on it. Left out when the inviter could not make such a link themselves.
   */
  computerCode: Schema.optionalKey(TrimmedNonEmptyString),
  expiresAt: Schema.DateTimeUtc,
});
export type MembersInviteResult = typeof MembersInviteResult.Type;

export const MembersUpdateInput = Schema.Struct({
  memberId: MemberId,
  displayName: Schema.optionalKey(TrimmedNonEmptyString),
  role: Schema.optionalKey(MemberRole),
});
export type MembersUpdateInput = typeof MembersUpdateInput.Type;

/** Changes the caller's own name, and confirms it the first time they sign in. */
export const MembersUpdateMeInput = Schema.Struct({ displayName: TrimmedNonEmptyString });
export type MembersUpdateMeInput = typeof MembersUpdateMeInput.Type;

export const MembersRemoveInput = Schema.Struct({ memberId: MemberId });
export type MembersRemoveInput = typeof MembersRemoveInput.Type;

export class MemberError extends Schema.TaggedError<MemberError>()("MemberError", {
  reason: Schema.Literals(["not_found", "removed", "owner", "storage", "pairing"]),
  message: Schema.String,
  cause: Schema.optionalKey(Schema.Defect()),
}) {}
