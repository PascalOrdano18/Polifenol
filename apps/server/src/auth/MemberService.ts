import {
  AuthStandardClientScopes,
  type AuthEnvironmentScope,
  mcpClientScopes,
  type Member,
  MemberError,
  MemberId,
  type MembersInviteInput,
  type MembersInviteResult,
  type MembersUpdateInput,
  type Organization,
  type OrganizationCreateInput,
  OrganizationError,
  type OrganizationUpdateInput,
  OWNER_MEMBER_ID,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Stream from "effect/Stream";

import * as OrganizationLogo from "../assets/OrganizationLogo.ts";
import * as ServerConfig from "../config.ts";
import * as Members from "../persistence/Members.ts";
import * as OrganizationStore from "../persistence/Organization.ts";
import * as EnvironmentAuth from "./EnvironmentAuth.ts";
import { PEER_LINK_PAIRING_SUBJECT_PREFIX } from "../persistence/AuthPairingLinks.ts";
import * as PairingGrantStore from "./PairingGrantStore.ts";
import * as SessionStore from "./SessionStore.ts";

// Invites travel by chat or email, so they outlive a pairing link shown on screen.
const INVITE_TTL = Duration.days(7);

/** Reporting needs no more than this, and neither does the computer's link. */
const COMPUTER_ACCESS = "read-only";

export class MemberService extends Context.Service<
  MemberService,
  {
    /** Every member, removed ones included so past messages keep a name. */
    readonly list: Effect.Effect<ReadonlyArray<Member>, MemberError>;
    readonly get: (memberId: MemberId) => Effect.Effect<Member, MemberError>;
    /**
     * Adds a member, or takes an existing one, and returns a link that signs a device in as
     * them. The link grants the standard scopes the caller holds; the member's role narrows them.
     * A second code lets their computer report what runs on it, without more access than that.
     */
    readonly invite: (
      input: MembersInviteInput,
      callerScopes: ReadonlyArray<AuthEnvironmentScope>,
    ) => Effect.Effect<MembersInviteResult, MemberError>;
    /** A role change also closes the member's open sockets, which reconnect with the new role. */
    readonly update: (input: MembersUpdateInput) => Effect.Effect<Member, MemberError>;
    /** Marks the member removed and ends their sessions and unspent links. */
    readonly remove: (memberId: MemberId) => Effect.Effect<Member, MemberError>;
    /** Renames the caller and marks them joined, the first time they confirm their name. */
    readonly updateMe: (
      memberId: MemberId,
      displayName: string,
    ) => Effect.Effect<Member, MemberError>;
    /** None until the first admin sets up the server. */
    readonly organization: Effect.Effect<Organization | null, OrganizationError>;
    /**
     * Sets up the server's only organization and names the caller, its first member. A server
     * that has one refuses another.
     */
    readonly createOrganization: (
      input: OrganizationCreateInput,
      callerMemberId: MemberId,
    ) => Effect.Effect<Organization, OrganizationError>;
    readonly updateOrganization: (
      input: OrganizationUpdateInput,
    ) => Effect.Effect<Organization, OrganizationError>;
    /** The organization and member list now, then again after every change to either. */
    readonly snapshots: Stream.Stream<
      { readonly organization: Organization | null; readonly members: ReadonlyArray<Member> },
      MemberError | OrganizationError
    >;
  }
>()("t3/auth/MemberService") {}

const toMember = (record: Members.MemberRecord): Member => ({
  id: record.id,
  displayName: record.displayName,
  ...(record.email === null ? {} : { email: record.email }),
  role: record.role,
  createdAt: record.createdAt,
  ...(record.joinedAt === null ? {} : { joinedAt: record.joinedAt }),
  ...(record.removedAt === null ? {} : { removedAt: record.removedAt }),
});

const toOrganization = (record: OrganizationStore.OrganizationRecord): Organization => ({
  name: record.name,
  ...(record.logoAssetId === null ? {} : { logoAssetId: record.logoAssetId }),
  createdAt: record.createdAt,
});

const storageError = (cause: unknown) =>
  new MemberError({
    reason: "storage",
    message: "Failed to read or write members.",
    cause,
  });

const notFound = (memberId: MemberId) =>
  new MemberError({ reason: "not_found", message: `Member '${memberId}' does not exist.` });

const organizationStorageError = (cause: unknown) =>
  new OrganizationError({
    reason: "storage",
    message: "Failed to read or write the organization.",
    cause,
  });

const notConfigured = new OrganizationError({
  reason: "not_configured",
  message: "This server has no organization yet.",
});

const ownerRefused = new MemberError({
  reason: "owner",
  message: "The owner cannot be removed or lose the admin role.",
});

const make = Effect.gen(function* () {
  const repository = yield* Members.MemberRepository;
  const organizations = yield* OrganizationStore.OrganizationRepository;
  const fileSystem = yield* FileSystem.FileSystem;
  const { stateDir, mode, factoryDir } = yield* ServerConfig.ServerConfig;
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
          joinedAt: null,
          removedAt: null,
        };
        yield* repository
          .create({
            id,
            displayName: record.displayName,
            email: record.email,
            role: record.role,
            createdAt,
            joinedAt: null,
          })
          .pipe(Effect.mapError(storageError));
        yield* announce;
      }
      const createLink = (link: Parameters<typeof auth.createPairingLink>[0]) =>
        auth.createPairingLink({ ...link, ttl: INVITE_TTL, memberId: record.id }).pipe(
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
      const link = yield* createLink({
        label: record.displayName,
        scopes: AuthStandardClientScopes.filter((scope) => callerScopes.includes(scope)),
      });
      const computerScopes = mcpClientScopes(COMPUTER_ACCESS);
      const computer = computerScopes.every((scope) => callerScopes.includes(scope))
        ? yield* createLink({
            label: record.displayName,
            scopes: computerScopes,
            subject: `${PEER_LINK_PAIRING_SUBJECT_PREFIX}${COMPUTER_ACCESS}`,
          })
        : null;
      return {
        member: toMember(record),
        credential: link.credential,
        ...(computer === null ? {} : { computerCode: computer.credential }),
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

  const renameMe = Effect.fn("MemberService.renameMe")(function* (
    memberId: MemberId,
    displayName: string,
  ) {
    const updated = yield* repository
      .update({ id: memberId, displayName, joinedAt: yield* DateTime.now })
      .pipe(Effect.mapError(storageError));
    if (Option.isNone(updated)) return yield* notFound(memberId);
    return toMember(updated.value);
  });

  const updateMe: MemberService["Service"]["updateMe"] = Effect.fn("MemberService.updateMe")(
    function* (memberId, displayName) {
      const member = yield* renameMe(memberId, displayName);
      yield* announce;
      return member;
    },
  );

  const organization: MemberService["Service"]["organization"] = organizations
    .get()
    .pipe(
      Effect.map(Option.match({ onNone: () => null, onSome: toOrganization })),
      Effect.mapError(organizationStorageError),
      Effect.withSpan("MemberService.organization"),
    );

  const createOrganization: MemberService["Service"]["createOrganization"] = Effect.fn(
    "MemberService.createOrganization",
  )(function* (input, callerMemberId) {
    const created = yield* organizations
      .create({ name: input.name, createdAt: yield* DateTime.now })
      .pipe(Effect.mapError(organizationStorageError));
    if (Option.isNone(created)) {
      return yield* new OrganizationError({
        reason: "exists",
        message: "This server already has an organization.",
      });
    }
    // The first admin is usually the owner every session without a member acts for, so they are
    // renamed rather than joined by a second admin.
    yield* renameMe(callerMemberId, input.displayName).pipe(
      Effect.mapError(organizationStorageError),
    );
    yield* announce;
    return toOrganization(created.value);
  });

  const writeLogo = Effect.fnUntraced(function* (upload: OrganizationUpdateInput["logo"]) {
    if (upload === undefined || upload === null) return upload;
    const bytes = OrganizationLogo.decodeOrganizationLogo(upload);
    if (bytes === null) {
      return yield* new OrganizationError({
        reason: "invalid_logo",
        message: "The logo is not a PNG, JPEG, WebP or GIF image.",
      });
    }
    const assetId = OrganizationLogo.organizationLogoFileName(
      yield* random.uuidV4().pipe(Effect.mapError(organizationStorageError)),
      upload.mimeType,
    );
    yield* fileSystem
      .makeDirectory(OrganizationLogo.organizationLogoDirectory(stateDir), { recursive: true })
      .pipe(
        Effect.andThen(
          fileSystem.writeFile(OrganizationLogo.organizationLogoPath(stateDir, assetId), bytes),
        ),
        Effect.mapError(organizationStorageError),
      );
    return assetId;
  });

  const updateOrganization: MemberService["Service"]["updateOrganization"] = Effect.fn(
    "MemberService.updateOrganization",
  )(function* (input) {
    const previous = yield* organizations.get().pipe(Effect.mapError(organizationStorageError));
    if (Option.isNone(previous)) return yield* notConfigured;
    const logoAssetId = yield* writeLogo(input.logo);
    const updated = yield* organizations
      .update({
        ...(input.name === undefined ? {} : { name: input.name }),
        ...(logoAssetId === undefined ? {} : { logoAssetId }),
      })
      .pipe(Effect.mapError(organizationStorageError));
    if (Option.isNone(updated)) return yield* notConfigured;
    const replaced = previous.value.logoAssetId;
    if (logoAssetId !== undefined && replaced !== null && replaced !== logoAssetId) {
      yield* fileSystem
        .remove(OrganizationLogo.organizationLogoPath(stateDir, replaced), { force: true })
        .pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("Failed to delete a replaced organization logo", { cause }),
          ),
        );
    }
    yield* announce;
    return toOrganization(updated.value);
  });

  // Subscribe before the first read so a change between the two is not lost.
  const snapshots: MemberService["Service"]["snapshots"] = Stream.unwrap(
    PubSub.subscribe(changesPubSub).pipe(
      Effect.map((subscription) =>
        Stream.concat(Stream.succeed(undefined), Stream.fromSubscription(subscription)).pipe(
          Stream.mapEffect(() =>
            Effect.all({ organization, members: list }, { concurrency: "unbounded" }),
          ),
        ),
      ),
    ),
  );

  if (
    mode === "desktop" &&
    (yield* fileSystem.exists(`${factoryDir}/flode-demo`).pipe(Effect.orDie)) &&
    (yield* organization.pipe(Effect.orDie)) === null
  ) {
    yield* createOrganization({ name: "Flode Labs", displayName: "Alex" }, OWNER_MEMBER_ID).pipe(
      Effect.orDie,
    );
  }

  return MemberService.of({
    list,
    get,
    invite,
    update,
    remove,
    updateMe,
    organization,
    createOrganization,
    updateOrganization,
    snapshots,
  });
});

export const layer = Layer.effect(MemberService, make).pipe(Layer.provide(OrganizationStore.layer));
