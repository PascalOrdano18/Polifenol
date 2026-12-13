import type { IntegrationGitHubRole } from "@t3tools/contracts";

type Level = "read" | "write";

/** What each app does. GitHub enforces these, so the two roles cannot borrow each other's. */
const ROLE_PERMISSIONS = {
  writer: { contents: "write", pull_requests: "write", issues: "write", metadata: "read" },
  reviewer: { contents: "read", pull_requests: "write", metadata: "read" },
} as const satisfies Record<IntegrationGitHubRole, Record<string, Level>>;

/** Reading CI: check runs, workflow runs with their logs, and commit statuses. */
const CI_PERMISSIONS = { checks: "read", actions: "read", statuses: "read" } as const;

/** What a new app asks for when it is created. */
export const manifestPermissions = (role: IntegrationGitHubRole): Record<string, Level> => ({
  ...ROLE_PERMISSIONS[role],
  ...CI_PERMISSIONS,
});

/** Whether an installation lets its agents read CI at all. */
export const grantsCi = (granted: Readonly<Record<string, string>> | undefined): boolean =>
  granted !== undefined && (granted.checks !== undefined || granted.actions !== undefined);

/**
 * The permissions to ask for on one agent's token, or undefined to take everything the
 * installation has. Asking for one the installation lacks fails the whole token, so the request
 * is cut down to what was granted; apps made before CI existed simply have no CI to give.
 */
export function tokenPermissions(
  role: IntegrationGitHubRole,
  ci: boolean,
  granted: Readonly<Record<string, string>> | undefined,
): Record<string, Level> | undefined {
  const wanted: Record<string, Level> = ci
    ? { ...ROLE_PERMISSIONS[role], ...CI_PERMISSIONS }
    : ROLE_PERMISSIONS[role];
  // Unknown grants: the role's own permissions are always there, so withholding CI is still safe.
  if (granted === undefined) return ci ? undefined : wanted;
  return Object.fromEntries(
    Object.entries(wanted).flatMap(([name, level]) => {
      const has = granted[name];
      if (has === undefined) return [];
      return [[name, has === "write" ? level : "read"] as const];
    }),
  );
}
