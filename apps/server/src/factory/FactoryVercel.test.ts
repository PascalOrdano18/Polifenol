import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import type { FactoryDefinitions, FactoryId } from "@t3tools/contracts";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { HttpClient, HttpClientResponse } from "effect/http";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as VercelApp from "../integrations/VercelApp.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import * as FactoryFiles from "./FactoryFiles.ts";
import type { FactoryPlace } from "./FactoryPlaces.ts";
import * as FactoryVercel from "./FactoryVercel.ts";
import * as vercelRuns from "./vercelRuns.ts";

const project = { team: "acme", project: "factory" };
const token = Redacted.make("vercel-token");

const run = (runId: string, status: string, rest: Record<string, unknown> = {}) => ({
  runId,
  status,
  deploymentId: "dpl_1",
  workflowName: "workflow//./workflows/release//release",
  attributes: { title: "Release SHI-1" },
  createdAt: "2026-12-13 18:23:41.762",
  updatedAt: "2026-12-13 18:24:02.255",
  completedAt: null,
  errorCode: null,
  ...rest,
});
/** Events as Vercel lists them, from `type:id` written oldest first. */
const events = (...written: ReadonlyArray<string>) =>
  written
    .map((item, index) => {
      const [eventType, correlationId = null] = item.split(":");
      return {
        eventId: `evnt_${index}`,
        eventType,
        correlationId,
        isSystem: eventType === "hook_created" ? correlationId === "system" : null,
        createdAt: `2026-12-13 18:24:0${index}.000`,
      };
    })
    .toReversed();
const listOf = (data: ReadonlyArray<unknown>, cursor: string | null = null) => ({
  data,
  hasMore: cursor !== null,
  cursor,
  pageInfo: { currentLookbackDays: 1 },
});

/** What Vercel says about any token, so that connecting it works. */
const account: Record<string, unknown> = {
  "/v2/user": { user: { username: "ana" } },
  "/v2/teams": { teams: [{ id: "team_1", slug: project.team }] },
  "/v10/projects": { projects: [{ id: "prj_1", name: project.project }] },
};

/** Vercel with these answers by path, which a test can change, and what it was asked. */
const makeVercel = (answers: Record<string, unknown>) => {
  const asked: Array<string> = [];
  const client = HttpClient.make((request) =>
    Effect.sync(() => {
      const { hostname, pathname } = new URL(request.url);
      if (pathname in account) {
        return HttpClientResponse.fromWeb(request, Response.json(account[pathname]));
      }
      const path = pathname.replace("/v1/workflow/v2/analytics", "");
      asked.push(path);
      const trusted =
        hostname === "api.vercel.com" &&
        request.headers.authorization === "Bearer vercel-token" &&
        request.headers["x-vercel-team-id"] === project.team &&
        request.headers["x-vercel-project-id"] === project.project;
      const body = trusted ? (answers[path] ?? 404) : 403;
      return HttpClientResponse.fromWeb(
        request,
        typeof body === "number" ? new Response(null, { status: body }) : Response.json(body),
      );
    }),
  );
  return { answers, asked, layer: Layer.succeed(HttpClient.HttpClient, client) };
};

it.effect.each([
  { doing: "running", events: ["step_started:a", "step_completed:a", "step_started:b"] },
  { doing: "waiting", events: ["step_started:a", "step_retrying:a"] },
  { doing: "waiting", events: ["wait_created:a"] },
  { doing: "running", events: ["wait_created:a", "wait_completed:a"] },
  { doing: "waiting", events: ["hook_created:a"] },
  { doing: "needs_you", events: ["hook_created:a"], needs: "julia" },
  { doing: "needs_you", events: ["hook_created:a", "wait_created:b"], needs: "julia" },
  { doing: "running", events: ["hook_created:a", "hook_received:a", "step_started:b"], needs: "x" },
  { doing: "waiting", events: ["hook_created:a", "hook_received:a", "wait_created:b"], needs: "x" },
  { doing: "needs_you", events: ["hook_created:a", "hook_received:a"], needs: "julia" },
  { doing: "waiting", events: ["hook_created:system"], needs: "julia" },
])("reads a run as $doing after $events", ({ doing, events: happened, needs }) =>
  Effect.gen(function* () {
    const { layer } = makeVercel({
      "/runs": listOf([run("wrun_1", "running", { attributes: needs ? { needs } : {} })]),
      "/runs/wrun_1/events": listOf(
        events("run_created:wrun_1", "run_started:wrun_1", ...happened),
      ),
    });
    const runs = yield* vercelRuns.read(project, token, new Map()).pipe(Effect.provide(layer));
    assert.strictEqual(runs.get("wrun_1")?.state, doing);
  }),
);

it.effect("keeps following an open run that newer ones pushed off the list", () =>
  Effect.gen(function* () {
    const approval = events("hook_created:a");
    const vercel = makeVercel({
      "/runs": listOf([run("wrun_old", "running", { updatedAt: approval[0]!.createdAt })]),
      "/runs/wrun_old/events": listOf(approval),
    });
    const look = (known: vercelRuns.KnownRuns) =>
      vercelRuns.read(project, token, known).pipe(Effect.provide(vercel.layer));
    const first = yield* look(new Map());

    vercel.answers["/runs"] = listOf([
      run("wrun_3", "failed", { createdAt: "2026-12-13 20:00:00.000" }),
      run("wrun_2", "completed", { createdAt: "2026-12-13 19:00:00.000" }),
    ]);
    vercel.answers["/runs/wrun_old"] = run("wrun_old", "running", {
      updatedAt: approval[0]!.createdAt,
    });
    vercel.asked.length = 0;
    const second = yield* look(first);
    // The last of a workflow's ended runs stands for them all.
    assert.deepStrictEqual(
      [...second].map(([id, { state }]) => [id, state]),
      [
        ["wrun_3", "failed"],
        ["wrun_old", "waiting"],
      ],
    );
    assert.deepStrictEqual(vercel.asked, ["/runs", "/runs/wrun_old"]);

    vercel.answers["/runs/wrun_old"] = 402;
    assert.deepStrictEqual([...(yield* look(second)).keys()], ["wrun_3"]);
  }),
);

const layerFactory = (
  http: Layer.Layer<HttpClient.HttpClient>,
  written: { readonly environments: string; readonly agents?: string },
) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const home = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-factory-vercel-" });
      const config = ServerConfig.layerTest(home, home);
      const { factoryDir } = yield* Effect.provide(ServerConfig.ServerConfig, config);
      yield* fileSystem.makeDirectory(factoryDir, { recursive: true });
      const files = { people: "ana: { name: Ana }\n", ...written };
      for (const [name, text] of Object.entries(files)) {
        yield* fileSystem.writeFileString(path.join(factoryDir, `${name}.yaml`), text);
      }
      return FactoryVercel.layer.pipe(
        Layer.provideMerge(Layer.merge(FactoryFiles.layer, VercelApp.layer)),
        Layer.provide(ServerSecretStore.layer),
        Layer.provide(config),
        Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({}))),
        Layer.provide(VcsProcess.layer),
        Layer.provide(http),
      );
    }),
  ).pipe(Layer.provideMerge(Layer.merge(NodeServices.layer, NodeCrypto.layer)), Layer.fresh);

const environment: FactoryId = "factories";
const place = "type: vercel, owner: ana, vercel_team: acme, vercel_project: factory";
const release = "workflow//./workflows/release//release";

it.effect("follows a project from Vercel being connected to it being disconnected", () =>
  Effect.gen(function* () {
    const vercel = makeVercel({
      "/runs": listOf([
        run("wrun_1", "running"),
        run("wrun_2", "pending", { workflowName: "workflow//dynamic/12ab//digest" }),
      ]),
      "/runs/wrun_1/events": listOf(events("step_started:a")),
    });
    const built = yield* Layer.build(
      layerFactory(vercel.layer, {
        environments: `factories: { ${place}, workflows: [${release}] }\n`,
        agents: "release: { name: Release, owner: ana, runs_on: factories, workflow: release }\n",
      }),
    );
    const service = Context.get(built, FactoryVercel.FactoryVercel);
    const { connect } = Context.get(built, VercelApp.VercelApp);
    const until = (is: (place: FactoryPlace) => boolean) =>
      service.changes.pipe(
        Stream.map((places) => places.get(environment)),
        Stream.filter((found) => found !== undefined),
        Stream.filter(is),
        Stream.runHead,
        Effect.map(Option.getOrThrow),
      );

    yield* until(({ problem }) => problem === "not_connected");
    assert.deepStrictEqual(vercel.asked, []);

    yield* connect("token-of-another-team");
    yield* until(({ problem }) => problem === "token_refused");

    yield* connect("vercel-token");
    const online = yield* until(({ online }) => online);
    const shared = { title: "Release SHI-1", updated_at: "2026-12-13T18:24:02.255Z" };
    assert.deepStrictEqual(online.runs, [
      { ...shared, id: "wrun_1", state: "running", agent: "release" },
      { ...shared, id: "wrun_2", state: "starting" },
    ]);

    // One read that fails says little; several in a row do.
    vercel.answers["/runs"] = 500;
    yield* TestClock.adjust("20 seconds");
    assert.propertyVal(yield* until(() => true), "online", true);
    yield* TestClock.adjust("10 seconds");
    const offline = yield* until(({ online }) => !online);
    assert.propertyVal(offline, "problem", "unreachable");
    assert.deepStrictEqual(offline.runs, []);

    vercel.answers["/runs"] = listOf([run("wrun_1", "completed")]);
    yield* TestClock.adjust("1 minute");
    const back = yield* until(({ online }) => online);
    assert.deepStrictEqual(
      back.runs.map(({ state }) => state),
      ["idle"],
    );

    yield* connect(null);
    yield* until(({ problem }) => problem === "not_connected");
  }).pipe(Effect.scoped),
);

it.effect("adds each workflow as an agent once", () =>
  Effect.gen(function* () {
    const fromFile = (folder: string) => `workflow//./app/${folder}/workflow//default`;
    const vercel = makeVercel({
      "/runs": listOf([
        run("wrun_1", "completed"),
        run("wrun_2", "completed", { workflowName: fromFile("digest") }),
        run("wrun_3", "completed", { workflowName: fromFile("report") }),
        run("wrun_4", "completed", { workflowName: "workflow//@acme/jobs@1.2.0//dailyReport" }),
        run("wrun_5", "completed", { workflowName: "workflow//dynamic/12ab//digest" }),
      ]),
    });
    const built = yield* Layer.build(
      layerFactory(vercel.layer, {
        environments: `factories: { ${place} }\n`,
        agents: "shipper: { name: Shipper, owner: ana, runs_on: factories, workflow: release }\n",
      }),
    );
    const files = Context.get(built, FactoryFiles.FactoryFiles);
    const until = (is: (definitions: FactoryDefinitions) => boolean) =>
      files.changes.pipe(
        Stream.map(({ definitions }) => definitions),
        Stream.filter(is),
        Stream.runHead,
        Effect.map(Option.getOrThrow),
      );
    const workflowsOf = ({ agents }: FactoryDefinitions) =>
      Object.entries(agents).map(([id, { name, workflow }]) => [id, name, workflow]);
    yield* Context.get(built, VercelApp.VercelApp).connect("vercel-token");

    const added = yield* until(
      ({ environments }) => environments.factories?.workflows !== undefined,
    );
    const shipper = ["shipper", "Shipper", "release"];
    const digest = ["workflow", "Workflow", fromFile("digest")];
    const report = ["workflow-2", "Workflow", fromFile("report")];
    const daily = ["daily-report", "Daily report", "workflow//@acme/jobs//dailyReport"];
    assert.sameDeepMembers(workflowsOf(added), [shipper, digest, report, daily]);
    const seen = [fromFile("digest"), fromFile("report"), release, daily[2]!];
    assert.sameMembers([...added.environments.factories!.workflows!], seen);
    assert.propertyVal(added.agents.workflow, "owner", "ana");

    // Somebody deletes one. It stays away until its name is taken out of the list too.
    yield* files.edit({
      summary: "Delete the digest",
      changes: [{ kind: "agents", id: "workflow", before: added.agents.workflow!, after: null }],
    });
    vercel.answers["/runs"] = listOf([
      run("wrun_7", "completed", { workflowName: fromFile("digest") }),
      run("wrun_6", "completed", { workflowName: "workflow//@acme/jobs@1.3.0//dailyReport" }),
      run("wrun_8", "completed", { workflowName: "workflow//./workflows/nightly//nightly" }),
    ]);
    yield* TestClock.adjust("10 seconds");
    const later = yield* until(({ agents }) => agents.nightly !== undefined);
    const nightly = ["nightly", "Nightly", "workflow//./workflows/nightly//nightly"];
    assert.sameDeepMembers(workflowsOf(later), [shipper, report, daily, nightly]);

    const before = later.environments.factories!;
    const workflows = before.workflows!.filter((name) => name !== fromFile("digest"));
    yield* files.edit({
      summary: "Bring the digest back",
      changes: [{ kind: "environments", id: environment, before, after: { ...before, workflows } }],
    });
    yield* TestClock.adjust("10 seconds");
    assert.sameDeepMembers(workflowsOf(yield* until(({ agents }) => "workflow" in agents)), [
      shipper,
      report,
      daily,
      nightly,
      digest,
    ]);
  }).pipe(Effect.scoped),
);
