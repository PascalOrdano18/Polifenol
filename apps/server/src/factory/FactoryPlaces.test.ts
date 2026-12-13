import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  AuthSessionId,
  EMPTY_FACTORY,
  EnvironmentId,
  FACTORY_REPORT_ROUTE,
  type FactoryDefinitions,
  type FactoryReport,
} from "@t3tools/contracts";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";

import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as PeerLinks from "../peer/PeerLinks.ts";
import {
  descriptorOf,
  layerLinkingEnvironment,
  linkTo,
  servePeer,
} from "../peer/PeerLinks.testkit.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import { snapshotOf } from "./Factory.ts";
import * as FactoryFiles from "./FactoryFiles.ts";
import * as FactoryPlaces from "./FactoryPlaces.ts";
import * as FactoryReportHttp from "./factoryReportHttp.ts";

const main = descriptorOf("environment-main", "Main server", { factory: true });
const laptop = descriptorOf("environment-laptop", "Ana's MacBook");
const run = {
  id: "run-1",
  title: "Fix login",
  state: "running",
  updated_at: "2026-01-01",
} as const;
const report: FactoryReport = {
  environment_id: laptop.environmentId,
  label: laptop.label,
  runs: [run],
};

/** The main server's files in a folder of its own, and the places reported to it. */
const layerPlaces = Layer.unwrap(
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const home = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-factory-places-" });
    return FactoryPlaces.layer.pipe(
      Layer.provideMerge(FactoryFiles.layer),
      Layer.provide(ServerConfig.layerTest(home, home)),
      Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({}))),
      Layer.provide(VcsProcess.layer),
      Layer.provide(
        Layer.succeed(ServerEnvironment.ServerEnvironment, {
          getEnvironmentId: Effect.succeed(main.environmentId),
          getDescriptor: Effect.succeed(main),
        }),
      ),
    );
  }),
).pipe(Layer.provideMerge(NodeServices.layer), Layer.fresh);

const computersIn = (built: Context.Context<FactoryFiles.FactoryFiles>) =>
  Context.get(built, FactoryFiles.FactoryFiles).current.pipe(
    Effect.map(({ definitions }) => definitions.environments),
  );
const anasEntry = {
  "anas-macbook": { type: "t3", name: laptop.label, t3_environment: laptop.environmentId },
} as const;

it.effect("lets one link speak for a computer until that computer goes quiet", () =>
  Effect.gen(function* () {
    const built = yield* Layer.build(layerPlaces);
    const places = Context.get(built, FactoryPlaces.FactoryPlaces);
    const shown = Stream.runHead(places.changes).pipe(
      Effect.map((current) => Option.getOrThrow(current).get("anas-macbook")),
    );
    const ana = AuthSessionId.make("link-ana");
    const other = AuthSessionId.make("link-other");

    yield* places.report(ana, report);
    const refused = yield* Effect.flip(places.report(other, { ...report, runs: [] }));
    assert.propertyVal(refused, "reason", "reported_by_another");
    assert.deepStrictEqual(yield* shown, { online: true, runs: [run] });

    // Each report starts the wait again.
    yield* TestClock.adjust("80 seconds");
    yield* places.report(ana, report);
    yield* TestClock.adjust("80 seconds");
    assert.propertyVal(yield* shown, "online", true);

    yield* TestClock.adjust("10 seconds");
    const offline = yield* shown;
    assert.propertyVal(offline, "online", false);
    assert.deepStrictEqual(offline?.runs, []);

    // Linking again gives the computer a new session, which then takes over the same entry.
    yield* places.report(other, report);
    assert.deepStrictEqual(yield* shown, { online: true, runs: [run] });
    assert.deepStrictEqual(yield* computersIn(built), anasEntry);
  }).pipe(Effect.scoped),
);

it.effect("takes a report only from a link's own session", () =>
  Effect.gen(function* () {
    const built = yield* Layer.build(layerPlaces);
    const server = yield* servePeer(main, Layer.empty, FactoryReportHttp.layer).pipe(
      Effect.provide(Layer.succeedContext(built)),
    );
    const linking = yield* layerLinkingEnvironment(laptop).pipe(Layer.build);
    const links = Context.get(linking, PeerLinks.PeerLinks);
    yield* linkTo(links, server, "read-only");
    const link = yield* links.resolve(EnvironmentId.make(main.environmentId));
    const owner = yield* server.auth.issueSession();
    const agent = yield* server.auth.issueMcpClientSession({
      label: "ChatGPT",
      access: "full-access",
      peerLink: false,
      client: { deviceType: "bot" },
    });
    const http = yield* HttpClient.HttpClient;
    const statusOf = (token: string, body: unknown = report) =>
      HttpClientRequest.post(`${server.url}${FACTORY_REPORT_ROUTE}`).pipe(
        HttpClientRequest.bearerToken(token),
        HttpClientRequest.bodyJsonUnsafe(body),
        http.execute,
        Effect.map(({ status }) => status),
      );

    assert.strictEqual(yield* statusOf("nonsense"), 401);
    assert.oneOf(yield* statusOf(owner.token), [401, 403]);
    assert.strictEqual(yield* statusOf(agent.token), 403);
    assert.strictEqual(yield* statusOf(link.token, { ...report, runs: [{}] }), 400);
    assert.deepStrictEqual(yield* computersIn(built), {});
    assert.strictEqual(yield* statusOf(link.token), 204);
    assert.deepStrictEqual(yield* computersIn(built), anasEntry);
  }).pipe(
    Effect.scoped,
    Effect.provide(Layer.merge(NodeHttpServer.layerTest, FetchHttpClient.layer)),
  ),
);

it("credits a run to an agent only on the computer that agent runs on", () => {
  const agent = {
    owner: "ana",
    provider: "codex",
    model: "m",
    permissions: "full-access",
  } as const;
  const definitions: FactoryDefinitions = {
    ...EMPTY_FACTORY,
    environments: {
      main: { type: "t3", main: true },
      "anas-macbook": { type: "t3" },
    },
    agents: {
      helper: { ...agent, name: "Helper", runs_on: "anas-macbook" },
      release: { ...agent, name: "Release", runs_on: "main" },
    },
  };
  const runs = [
    { ...run, id: "own", agent: "helper" },
    { ...run, id: "claimed", agent: "release" },
  ];
  const snapshot = snapshotOf(
    { directory: "", definitions, problems: [] },
    new Map(),
    new Map([["anas-macbook", { online: true, runs }]]),
  );
  assert.deepStrictEqual(
    snapshot.runs.map(({ id, agent }) => [id, agent]),
    [
      ["own", "helper"],
      ["claimed", undefined],
    ],
  );
});
