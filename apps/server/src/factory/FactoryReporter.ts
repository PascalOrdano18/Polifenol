// Tells the server that keeps the factory what runs on this computer, when its owner picked one.
import {
  FACTORY_REPORT_MAX_RUNS,
  FACTORY_REPORT_ROUTE,
  type EnvironmentId,
  type FactoryReport,
  type FactoryReportedRun,
  PeerLinkError,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { HttpClient, HttpClientRequest } from "effect/http";

import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
import * as PeerLinks from "../peer/PeerLinks.ts";
import * as ProjectService from "../project/ProjectService.ts";
import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import { REPORT_INTERVAL } from "./FactoryPlaces.ts";
import * as terminalAgents from "./terminalAgents.ts";
import * as threadRuns from "./threadRuns.ts";

/** The least time between two reports, however much changes. */
const SPACING = Duration.seconds(2);
/** Nothing announces a change in a terminal. Listing the sessions starts a short-lived process. */
const TERMINAL_INTERVAL = Duration.seconds(15);

const decodeRefusal = Schema.decodeUnknownOption(Schema.Struct({ error: Schema.String }));
const refusals: Readonly<Record<string, string>> = {
  reported_by_another: "Another link already says what runs on this computer.",
  factory_files_invalid: "The factory's files there have a mistake, so this computer is not added.",
  linked_environments_off: "Linked environments are turned off there.",
};

const make = Effect.gen(function* () {
  const settings = yield* ServerSettings.ServerSettingsService;
  const serverEnvironment = yield* ServerEnvironment.ServerEnvironment;
  const links = yield* PeerLinks.PeerLinks;
  const projects = yield* ProjectService.ProjectService;
  const httpClient = yield* HttpClient.HttpClient;
  const terminalRuns = yield* terminalAgents.make;

  const withProjectTitles = Effect.fnUntraced(function* (runs: ReadonlyArray<FactoryReportedRun>) {
    const projectIds = [...new Set(runs.flatMap(({ project }) => project ?? []))];
    if (projectIds.length === 0) return runs;
    const shells = yield* projects.listShells({ projectIds }).pipe(Effect.orElseSucceed(() => []));
    const titles = new Map(shells.map(({ id, title }) => [id, title]));
    return runs.map((run) => {
      const project_title = run.project === undefined ? undefined : titles.get(run.project);
      return project_title === undefined ? run : { ...run, project_title };
    });
  });

  const send = Effect.fn("FactoryReporter.send")(function* (
    target: EnvironmentId,
    runs: ReadonlyArray<FactoryReportedRun>,
  ) {
    const { environmentId, label } = yield* serverEnvironment.getDescriptor;
    const newestFirst = runs.toSorted((a, b) => b.updated_at.localeCompare(a.updated_at));
    const report: FactoryReport = {
      environment_id: environmentId,
      label,
      runs: yield* withProjectTitles(newestFirst.slice(0, FACTORY_REPORT_MAX_RUNS)),
    };
    const peer = yield* links.resolve(target);
    if (peer.capabilities.factory !== true) {
      return yield* new PeerLinkError({
        reason: "incompatible",
        message: `${peer.link.label} runs a T3 Code version without the agent graph. Update it to show what runs here.`,
      });
    }
    const response = yield* HttpClientRequest.post(`${peer.url}${FACTORY_REPORT_ROUTE}`).pipe(
      HttpClientRequest.setHeaders({ authorization: `Bearer ${peer.token}` }),
      HttpClientRequest.bodyJsonUnsafe(report),
      httpClient.execute,
      Effect.timeout(PeerLinks.probeTimeout(peer.url)),
    );
    if (response.status !== 204) {
      const refusal = Option.flatMap(yield* Effect.option(response.json), decodeRefusal);
      const why = Option.isSome(refusal) ? refusals[refusal.value.error] : undefined;
      return yield* new PeerLinkError({
        reason: "incompatible",
        message: `${peer.link.label} did not take what runs here. ${why ?? `It answered ${response.status}.`}`,
      });
    }
    yield* links.recordOutcome(target, { error: null });
    const renewed = Option.flatMap(
      Option.fromNullishOr(response.headers[McpInvocationContext.LINK_EXPIRES_AT_HEADER]),
      DateTime.make,
    );
    if (Option.isSome(renewed)) yield* links.recordExpiry(target, renewed.value);
  }, Effect.scoped);

  // Runs for as long as the computer reports: a span around it would never end.
  const reportTo = Effect.fnUntraced(function* (target: EnvironmentId) {
    const chats = yield* threadRuns.make;
    const terminals = yield* SubscriptionRef.make<ReadonlyArray<FactoryReportedRun>>([]);
    const due = yield* Queue.sliding<void>(1);
    const isDue = Queue.offer(due, undefined);

    yield* Effect.forkScoped(chats.follow);
    yield* chats.find;
    yield* terminalRuns.pipe(
      Effect.flatMap((found) =>
        Effect.flatMap(SubscriptionRef.get(terminals), (before) =>
          Equal.equals(before, found) ? Effect.void : SubscriptionRef.set(terminals, found),
        ),
      ),
      Effect.andThen(Effect.sleep(TERMINAL_INTERVAL)),
      Effect.forever,
      Effect.forkScoped,
    );
    yield* Stream.merge(
      SubscriptionRef.changes(chats.runs),
      SubscriptionRef.changes(terminals),
    ).pipe(
      Stream.runForEach(() => isDue),
      Effect.forkScoped,
    );
    yield* isDue.pipe(
      Effect.andThen(Effect.sleep(REPORT_INTERVAL)),
      Effect.forever,
      Effect.forkScoped,
    );

    return yield* Queue.take(due).pipe(
      Effect.andThen(Effect.all([SubscriptionRef.get(chats.runs), SubscriptionRef.get(terminals)])),
      Effect.flatMap(([inChats, inTerminals]) =>
        send(target, [...inChats.values(), ...inTerminals]),
      ),
      Effect.catchTags({
        PeerLinkError: ({ reason, message }) =>
          reason === "unknown_link"
            ? // The link was forgotten. Linking again must not share again by itself.
              settings.updateSettings({ factoryReportsTo: null })
            : links.recordOutcome(target, { error: message }),
      }),
      threadRuns.warn("Saying what runs on this computer failed"),
      Effect.andThen(Effect.sleep(SPACING)),
      Effect.forever,
    );
  }, Effect.scoped);

  const changes = yield* settings.subscribeChanges;
  yield* forkParked(
    Stream.concat(Stream.fromEffect(settings.getSettings), changes).pipe(
      Stream.map(({ factoryReportsTo }) => factoryReportsTo),
      Stream.changes,
      Stream.mapAccum(
        (): EnvironmentId | null => null,
        (before, target) => [target, [{ before, target }]],
      ),
      Stream.switchMap(({ before, target }) =>
        Stream.fromEffectDrain(
          Effect.gen(function* () {
            // Without this, what was shared stays visible there until the server misses its reports.
            if (before !== null) yield* Effect.ignore(send(before, []));
            if (target !== null) return yield* reportTo(target);
          }),
        ),
      ),
      Stream.runDrain,
      threadRuns.warn("Saying what runs on this computer stopped"),
    ),
  );
});

export const layer = Layer.effectDiscard(make);
