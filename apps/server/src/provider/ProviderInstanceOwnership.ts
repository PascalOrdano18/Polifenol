import {
  defaultInstanceIdForDriver,
  type MemberId,
  OWNER_MEMBER_ID,
  type ProviderInstanceId,
  type ProviderInstanceMutation,
  providerInstanceOwner,
  type ServerSettings,
} from "@t3tools/contracts";

/** Drivers that keep their sign-in in the directory `homePath` names (CLAUDE_CONFIG_DIR, CODEX_HOME). */
const SIGN_IN_HOME_DRIVERS: ReadonlySet<string> = new Set(["claudeAgent", "codex"]);

export const keepsSignInInHome = (driver: string): boolean => SIGN_IN_HOME_DRIVERS.has(driver);

/** The session saving an instance, and where a member's own instances keep their sign-in. */
export interface ProviderInstanceActor {
  readonly memberId: MemberId;
  readonly managesProviders: boolean;
  readonly signInHome: (owner: MemberId, instanceId: ProviderInstanceId) => string;
}

const configRecord = (config: unknown): Record<string, unknown> =>
  typeof config === "object" && config !== null && !Array.isArray(config)
    ? (config as Record<string, unknown>)
    : {};

const homeFields = (config: unknown) => {
  const { homePath, shadowHomePath } = configRecord(config);
  return {
    ...(homePath === undefined ? {} : { homePath }),
    ...(shadowHomePath === undefined ? {} : { shadowHomePath }),
  };
};

/**
 * A saved instance keeps its owner and a new one is the saver's (a built-in default stays the
 * owner's); a client's `ownerMemberId` never counts. Only admins choose where an instance signs
 * in, so a member's new instance gets its own directory and their edits keep the saved one.
 */
export function withProviderInstanceOwner(
  settings: Pick<ServerSettings, "providerInstances">,
  mutation: ProviderInstanceMutation,
  actor: ProviderInstanceActor,
): ProviderInstanceMutation {
  if (mutation.operation === "remove") return mutation;
  const stored = settings.providerInstances[mutation.instanceId];
  const { ownerMemberId: _sent, ...instance } = mutation.instance;
  const ownerMemberId =
    stored !== undefined
      ? stored.ownerMemberId
      : mutation.instanceId === defaultInstanceIdForDriver(instance.driver)
        ? undefined
        : actor.memberId;
  const owned = ownerMemberId === undefined ? instance : { ...instance, ownerMemberId };
  if (!keepsSignInInHome(instance.driver)) return { ...mutation, instance: owned };

  const {
    homePath: _homePath,
    shadowHomePath: _shadowHomePath,
    ...rest
  } = configRecord(instance.config);
  const requested = homeFields(instance.config);
  const requestedHome = typeof requested.homePath === "string" ? requested.homePath.trim() : "";
  const owner = providerInstanceOwner(owned);
  const ownHome = { homePath: actor.signInHome(owner, mutation.instanceId) };
  const home = actor.managesProviders
    ? requestedHome.length > 0 || owner === OWNER_MEMBER_ID
      ? requested
      : ownHome
    : stored !== undefined
      ? homeFields(stored.config)
      : ownHome;
  const config = { ...rest, ...home };
  return instance.config === undefined && Object.keys(config).length === 0
    ? { ...mutation, instance: owned }
    : { ...mutation, instance: { ...owned, config } };
}

/** The directory a saved instance signs in under when it is its owner's own; Codex needs it to exist. */
export function ownSignInHome(
  mutation: ProviderInstanceMutation,
  actor: ProviderInstanceActor,
): string | undefined {
  if (mutation.operation === "remove") return undefined;
  const home = actor.signInHome(providerInstanceOwner(mutation.instance), mutation.instanceId);
  return configRecord(mutation.instance.config).homePath === home ? home : undefined;
}
