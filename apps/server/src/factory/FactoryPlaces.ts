// What runs in the factory's other places, as each of them last said. A place that goes quiet is
// offline, and what it was doing is dropped: nobody knows whether it still is.
import {
  type AuthSessionId,
  type EnvironmentId,
  type FactoryDefinitions,
  type FactoryEditError,
  type FactoryId,
  type FactoryPlaceStatus,
  type FactoryReport,
  type FactoryReportedRun,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FiberMap from "effect/FiberMap";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import type * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as FactoryFiles from "./FactoryFiles.ts";

/** How often a computer reports when nothing changed. */
export const REPORT_INTERVAL = Duration.seconds(30);
/** Two reports may get lost before a computer counts as offline. */
const OFFLINE_AFTER = Duration.times(REPORT_INTERVAL, 3);

export interface FactoryPlace extends FactoryPlaceStatus {
  readonly runs: ReadonlyArray<FactoryReportedRun>;
}

export class FactoryReportRefused extends Schema.TaggedError<FactoryReportRefused>()(
  "FactoryReportRefused",
  { reason: Schema.Literals(["this_server", "reported_by_another"]) },
) {
  override get message(): string {
    return this.reason === "this_server"
      ? "This server already knows what runs on it."
      : "Another link reports for that computer.";
  }
}

export class FactoryPlaces extends Context.Service<
  FactoryPlaces,
  {
    /** The places heard from now, then each time one changes. */
    readonly changes: Stream.Stream<ReadonlyMap<FactoryId, FactoryPlace>>;
    /** Take what a linked computer says runs on it, in place of what it said before. */
    readonly report: (
      link: AuthSessionId,
      report: FactoryReport,
    ) => Effect.Effect<void, FactoryReportRefused | FactoryEditError>;
    /** Whether the link is the one that computer reports over, so it may act for it. */
    readonly speaksFor: (link: AuthSessionId, computer: EnvironmentId) => Effect.Effect<boolean>;
  }
>()("t3/factory/FactoryPlaces") {}

const ID_MAX_LENGTH = 48;
export const idFrom = (label: string, otherwise: string) =>
  label
    .toLowerCase()
    .replace(/['’]/gu, "")
    .replace(/[^a-z0-9]+/gu, "-")
    .slice(0, ID_MAX_LENGTH - 4)
    .replace(/^-+|-+$/gu, "") || otherwise;
export const freeId = (wanted: FactoryId, taken: object): FactoryId => {
  let id = wanted;
  for (let copy = 2; Object.hasOwn(taken, id); copy += 1) id = `${wanted}-${copy}`;
  return id;
};

/** The entry of the computer: its own, one a person wrote for it, or a new one. */
const entryFor = (
  environments: FactoryDefinitions["environments"],
  { environment_id, label }: Pick<FactoryReport, "environment_id" | "label">,
) => {
  const entries = Object.entries(environments);
  const own = entries.find(([, entry]) => entry.t3_environment === environment_id);
  if (own !== undefined) return { id: own[0], change: null };
  const wanted = idFrom(label, "computer");
  const written = entries.find(
    ([id, entry]) =>
      entry.type === "t3" &&
      entry.main !== true &&
      entry.t3_environment === undefined &&
      (id === wanted || entry.name === label),
  );
  if (written !== undefined) {
    const [id, before] = written;
    return { id, change: { before, after: { ...before, t3_environment: environment_id } } };
  }
  const after = { type: "t3" as const, name: label, t3_environment: environment_id };
  return { id: freeId(wanted, environments), change: { before: null, after } };
};

const make = Effect.gen(function* () {
  const files = yield* FactoryFiles.FactoryFiles;
  const serverEnvironment = yield* ServerEnvironment.ServerEnvironment;
  const places = yield* SubscriptionRef.make<ReadonlyMap<FactoryId, FactoryPlace>>(new Map());
  const lock = yield* Semaphore.make(1);
  const silences = yield* FiberMap.make<EnvironmentId>();
  /**
   * The link each online computer reports over. A report names its computer itself, so no other
   * link may speak for one that is being heard from.
   */
  const links = new Map<EnvironmentId, AuthSessionId>();

  const put = Effect.fnUntraced(function* (id: FactoryId, place: FactoryPlace) {
    const before = yield* SubscriptionRef.get(places);
    if (Equal.equals(before.get(id), place)) return;
    yield* SubscriptionRef.set(places, new Map(before).set(id, place));
  });

  const report: FactoryPlaces["Service"]["report"] = Effect.fn("FactoryPlaces.report")(function* (
    link,
    said,
  ) {
    const computer = said.environment_id;
    if (computer === (yield* serverEnvironment.getEnvironmentId)) {
      return yield* new FactoryReportRefused({ reason: "this_server" });
    }
    const reporting = links.get(computer);
    if (reporting !== undefined && reporting !== link) {
      return yield* new FactoryReportRefused({ reason: "reported_by_another" });
    }
    const { definitions } = yield* files.current;
    const { id, change } = entryFor(definitions.environments, said);
    if (change !== null) {
      yield* files.edit({
        changes: [{ kind: "environments", id, ...change }],
        summary: `Add the computer ${said.label}`,
      });
    }
    links.set(computer, link);
    yield* put(id, {
      online: true,
      ...(said.takes_messages === true ? { takes_messages: true } : {}),
      runs: said.runs,
    });
    const last_seen = DateTime.formatIso(yield* DateTime.now);
    const goOffline = Effect.suspend(() => {
      links.delete(computer);
      return put(id, { online: false, last_seen, runs: [] });
    }).pipe(lock.withPermits(1));
    yield* FiberMap.run(
      silences,
      computer,
      Effect.sleep(OFFLINE_AFTER).pipe(Effect.andThen(goOffline)),
    );
  }, lock.withPermits(1));

  const speaksFor: FactoryPlaces["Service"]["speaksFor"] = (link, computer) =>
    Effect.sync(() => links.get(computer) === link);

  return FactoryPlaces.of({ changes: SubscriptionRef.changes(places), report, speaksFor });
});

export const layer = Layer.effect(FactoryPlaces, make);
