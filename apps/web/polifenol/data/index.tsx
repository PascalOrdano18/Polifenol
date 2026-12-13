import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, Member, MemberId, MembersSnapshot } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { createContext, Fragment, useContext, useEffect, useState, type ReactNode } from "react";

import { useAssetUrlState } from "../../src/assets/assetUrls";
import { isHostedStaticApp } from "../../src/hostedPairing";
import { AppAtomRegistryProvider } from "../../src/rpc/atomRegistry";
import { memberEnvironment } from "../../src/state/members";
import { primaryEnvironmentIdAtom } from "../../src/state/primaryEnvironment";
import { people, type Person } from "../factory";
import { applyPeople, toPeople } from "./people";

// Not shown in the graph yet; ready for when its agents are real threads.
/** @public */
export { useGraphThreads, type GraphThread } from "./threads";

/**
 * The graph's live data: this server's organization and its members, read the way T3's web app
 * reads them (its connection runtime, with this browser's session). Without a server, a session
 * or members, the graph keeps its sample organization.
 */
export interface OrganizationData {
  readonly source: "live" | "sample";
  readonly environmentId: EnvironmentId | null;
  readonly name: string;
  readonly logoUrl: string | null;
  readonly members: ReadonlyArray<Member>;
  readonly me: MemberId | null;
  /** The graph's name for each member, as `team`'s keys and agents' owners use it. */
  readonly memberOf: ReadonlyMap<string, MemberId>;
}

const SAMPLE: OrganizationData = {
  source: "sample",
  environmentId: null,
  name: "Flode Labs",
  logoUrl: null,
  members: [],
  me: null,
  memberOf: new Map(),
};

// Long enough for a cold connection to answer; the sample shows if it never does.
const FIRST_SNAPSHOT_TIMEOUT_MS = 4_000;

const OrganizationContext = createContext<OrganizationData>(SAMPLE);

export function useOrganization(): OrganizationData {
  return useContext(OrganizationContext);
}

/** The viewer a graph opens as: the one it was left on if still listed, else the signed-in member. */
export function initialViewer(restored: Person | undefined): Person {
  return restored !== undefined && people.includes(restored) ? restored : people[0]!;
}

const desktop = location.protocol === "t3code-dev:" || location.protocol === "t3code:";

export function PolifenolData({ children }: { readonly children: ReactNode }) {
  // The desktop app signs in through its bridge, so only a browser asks for its session first.
  const [session, setSession] = useState<"checking" | "none" | "signed-in">(
    desktop ? "signed-in" : isHostedStaticApp() ? "none" : "checking",
  );
  useEffect(() => {
    if (session !== "checking") return;
    void fetch("/api/auth/session", { signal: AbortSignal.timeout(FIRST_SNAPSHOT_TIMEOUT_MS) })
      .then((response) => (response.ok ? response.json() : null))
      .then((state: { readonly authenticated?: boolean } | null) =>
        setSession(state?.authenticated === true ? "signed-in" : "none"),
      )
      .catch(() => setSession("none"));
  }, [session]);

  if (session === "checking") return null;
  return (
    <AppAtomRegistryProvider>
      {session === "signed-in" ? <Live>{children}</Live> : <Shown data={null}>{children}</Shown>}
    </AppAtomRegistryProvider>
  );
}

const NO_SNAPSHOT = Atom.make(AsyncResult.initial<MembersSnapshot, never>()).pipe(
  Atom.withLabel("polifenol-members:none"),
);

function Live({ children }: { readonly children: ReactNode }) {
  const environmentId = useAtomValue(primaryEnvironmentIdAtom);
  const result = useAtomValue(
    environmentId === null ? NO_SNAPSHOT : memberEnvironment.snapshot({ environmentId, input: {} }),
  );
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setGaveUp(true), FIRST_SNAPSHOT_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const snapshot = AsyncResult.getOrElse(result, () => null);
  if (snapshot === null && result._tag !== "Failure" && !gaveUp) return null;
  return (
    <Shown data={snapshot === null ? null : { snapshot, environmentId: environmentId! }}>
      {children}
    </Shown>
  );
}

function Shown({
  data,
  children,
}: {
  readonly data: {
    readonly snapshot: MembersSnapshot;
    readonly environmentId: EnvironmentId;
  } | null;
  readonly children: ReactNode;
}) {
  const real = data === null ? null : toPeople(data.snapshot.members, data.snapshot.me);
  // The graph's components read people from module state, so a change of people remounts them.
  const peopleKey = applyPeople(real);
  const organization = data?.snapshot.organization ?? null;
  const logo = useAssetUrlState(
    data?.environmentId ?? null,
    organization?.logoAssetId === undefined
      ? null
      : { _tag: "organization-logo", logoAssetId: organization.logoAssetId },
  );
  const value: OrganizationData =
    data === null || real === null
      ? SAMPLE
      : {
          source: "live",
          environmentId: data.environmentId,
          name: organization?.name ?? SAMPLE.name,
          logoUrl: logo._tag === "Success" ? logo.url : null,
          members: data.snapshot.members,
          me: data.snapshot.me,
          memberOf: real.memberOf,
        };
  return (
    <OrganizationContext.Provider value={value}>
      <Fragment key={peopleKey}>{children}</Fragment>
    </OrganizationContext.Provider>
  );
}
