import {
  AuthStandardClientScopes,
  type AuthEnvironmentScope,
  type Member,
  MemberError,
  MemberId,
  type MembersInviteInput,
  type MembersInviteResult,
  type MembersUpdateInput,
  OWNER_MEMBER_ID,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Stream from "effect/Stream";

import * as Members from "../persistence/Members.ts";
import * as EnvironmentAuth from "./EnvironmentAuth.ts";
import * as PairingGrantStore from "./PairingGrantStore.ts";
import * as SessionStore from "./SessionStore.ts";

// Invites travel by chat or email, so they outlive a pairing link shown on screen.
const INVITE_TTL = Duration.days(7);

export class MemberService extends Context.Service<
  MemberService,
  {
    /** Every member, removed ones included so past messages keep a name. */
    readonly list: Effect.Effect<ReadonlyArray<Member>, MemberError>;
    readonly get: (memberId: MemberId) => Effect.Effect<Member, MemberError>;
    /**
     * Adds a member, or takes an existing one, and returns a link that signs a device in as
     * them. The link grants the standard scopes the caller holds; the member's role narrows them.
     */
    readonly invite: (
      input: MembersInviteInput,
      callerScopes: ReadonlyArray<AuthEnvironmentScope>,
    ) => Effect.Effect<MembersInviteResult, MemberError>;
    /** A role change also closes the member's open sockets, which reconnect with the new role. */
    readonly update: (input: MembersUpdateInput) => Effect.Effect<Member, MemberError>;
    /** Marks the member removed and ends their sessions and unspent links. */
    readonly remove: (memberId: MemberId) => Effect.Effect<Member, MemberError>;
    /** The member list now, then again after every change. */
    readonly snapshots: Stream.Stream<ReadonlyArray<Member>, MemberError>;
  }
>()("t3/auth/MemberService") {}

const toMember = (record: Members.MemberRecord): Member => ({
  id: record.id,
  displayName: record.displayName,
  ...(record.email === null ? {} : { email: record.email }),
  role: record.role,
  createdAt: record.createdAt,
  ...(record.removedAt === null ? {} : { removedAt: record.removedAt }),
});

const storageError = (cause: unknown) =>
  new MemberError({
    reason: "storage",
    message: "Failed to read or write members.",
    cause,
  });

const notFound = (memberId: MemberId) =>
  new MemberError({ reason: "not_found", message: `Member '${memberId}' does not exist.` });

const ownerRefused = new MemberError({
  reason: "owner",
  message: "The owner cannot be removed or lose the admin role.",
});

const make = Effect.gen(function* () {
  const repository = yield* Members.MemberRepository;
  const auth = yield* EnvironmentAuth.EnvironmentAuth;
  const sessions = yield* SessionStore.SessionStore;
  const pairingLinks = yield* PairingGrantStore.PairingGrantStore;
  const random = yield* SecureRandom.SecureRandom;
  const changesPubSub = yield* PubSub.unbounded<void>();
  const announce = PubSub.publish(changesPubSub, undefined).pipe(Effect.asVoid);

  const list: MemberService["Service"]["list"] = repository.list().pipe(
    Effect.map((records) => records.map(toMember)),
    Effect.mapError(storageError),
    Effect.withSpan("MemberService.list"),
  );

  const getRecord = (memberId: MemberId) =>
    repository
      .getById({ id: memberId })
      .pipe(
        Effect.mapError(storageError),
        Effect.flatMap(Effect.fromOption),
        Effect.catchTags({ NoSuchElementError: () => Effect.fail(notFound(memberId)) }),
      );

  const get: MemberService["Service"]["get"] = Effect.fn("MemberService.get")(function* (memberId) {
    return toMember(yield* getRecord(memberId));
  });

  const invite: MemberService["Service"]["invite"] = Effect.fn("MemberService.invite")(
    function* (input, callerScopes) {
      let record: Members.MemberRecord;
      if ("memberId" in input) {
        record = yield* getRecord(input.memberId);
        if (record.removedAt !== null) {
          return yield* new MemberError({
            reason: "removed",
            message: `Member '${record.displayName}' was removed.`,
          });
        }
      } else {
        const id = MemberId.make(yield* random.uuidV4().pipe(Effect.mapError(storageError)));
        const createdAt = yield* DateTime.now;
        record = {
          id,
          displayName: input.displayName,
          email: input.email ?? null,
          role: input.role,
          createdAt,
          removedAt: null,
        };
        yield* repository
          .create({
            id,
            displayName: record.displayName,
            email: record.email,
            role: record.role,
            createdAt,
          })
          .pipe(Effect.mapError(storageError));
        yield* announce;
      }
      const link = yield* auth
        .createPairingLink({
          ttl: INVITE_TTL,
          label: record.displayName,
          scopes: AuthStandardClientScopes.filter((scope) => callerScopes.includes(scope)),
          memberId: record.id,
        })
        .pipe(
          Effect.mapError(
            (cause) =>
              new MemberError({
                reason: "pairing",
                message:
                  cause._tag === "ManagedPolicyRefusedError"
                    ? cause.message
                    : "Failed to create the invite link.",
                cause,
              }),
          ),
        );
      return {
        member: toMember(record),
        credential: link.credential,
        expiresAt: link.expiresAt,
      } satisfies MembersInviteResult;
    },
  );

  const update: MemberService["Service"]["update"] = Effect.fn("MemberService.update")(
    function* (input) {
      if (input.memberId === OWNER_MEMBER_ID && input.role === "member") {
        return yield* ownerRefused;
      }
      const updated = yield* repository
        .update({
          id: input.memberId,
          ...(input.displayName === undefined ? {} : { displayName: input.displayName }),
          ...(input.role === undefined ? {} : { role: input.role }),
        })
        .pipe(Effect.mapError(storageError));
      if (Option.isNone(updated)) return yield* notFound(input.memberId);
      if (input.role !== undefined) {
        yield* sessions.memberRoleChanged(input.memberId).pipe(Effect.mapError(storageError));
      }
      yield* announce;
      return toMember(updated.value);
    },
  );

  const remove: MemberService["Service"]["remove"] = Effect.fn("MemberService.remove")(
    function* (memberId) {
      if (memberId === OWNER_MEMBER_ID) return yield* ownerRefused;
      const removedAt = yield* DateTime.now;
      const removed = yield* repository
        .remove({ id: memberId, removedAt })
        .pipe(Effect.mapError(storageError));
      if (Option.isNone(removed)) return yield* notFound(memberId);
      yield* pairingLinks.revokeByMember(memberId).pipe(Effect.mapError(storageError));
      yield* sessions.revokeByMember(memberId).pipe(Effect.mapError(storageError));
      yield* announce;
      return toMember(removed.value);
    },
  );

  // Subscribe before the first read so a change between the two is not lost.
  const snapshots: MemberService["Service"]["snapshots"] = Stream.unwrap(
    PubSub.subscribe(changesPubSub).pipe(
      Effect.map((subscription) =>
        Stream.concat(Stream.succeed(undefined), Stream.fromSubscription(subscription)).pipe(
          Stream.mapEffect(() => list),
        ),
      ),
    ),
  );

  return MemberService.of({ list, get, invite, update, remove, snapshots });
});

export const layer = Layer.effect(MemberService, make);
