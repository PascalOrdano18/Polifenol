import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  EMPTY_FACTORY,
  type EnvironmentId,
  FACTORY_MESSAGES_COLLECT_ROUTE,
  FACTORY_REPORT_ROUTE,
  type FactoryReportedRun,
  type OrchestrationV2LinkedSender,
  ThreadId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as TestClock from "effect/testing/TestClock";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";

import * as PeerLinks from "../peer/PeerLinks.ts";
import {
  descriptorOf,
  layerLinkingEnvironment,
  linkTo,
  servePeer,
} from "../peer/PeerLinks.testkit.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as FactoryFiles from "./FactoryFiles.ts";
import * as FactoryMessages from "./FactoryMessages.ts";
import { serverWith } from "./FactoryMessages.testkit.ts";
import * as FactoryMessagesHttp from "./factoryMessagesHttp.ts";
import * as FactoryReportHttp from "./factoryReportHttp.ts";

const main = descriptorOf("environment-main", "Cloud", { factory: true });
const laptop = descriptorOf("environment-laptop", "Ana's MacBook");
const api = ThreadId.make("thread-api");
const login = ThreadId.make("thread-login");
const other = ThreadId.make("thread-other");

const runOf = (thread: ThreadId, title: string): FactoryReportedRun => ({
  id: thread,
  thread,
  title,
  state: "idle",
  updated_at: "2026-01-01",
});
const laptopRuns = [runOf(login, "Fix login"), runOf(other, "Other work")];
const fromLogin = { threadId: login, title: "Fix login" };
const fromApi = { threadId: api, title: "API work" };
const at = (environmentId: EnvironmentId, threadId: ThreadId) => ({ environmentId, threadId });

/** The factory's server and a laptop that reports to it over a read-only link, both running. */
const connected = Effect.gen(function* () {
  const http = yield* HttpClient.HttpClient;
  const cloud = yield* serverWith([runOf(api, "API work")]);
  // Its own identity, database and settings. What serves HTTP only checks who asks.
  const cloudBase = yield* layerLinkingEnvironment(main).pipe(Layer.build);
  const cloudBuilt = yield* cloud.layer.pipe(
    Layer.provide(FetchHttpClient.layer),
    Layer.provideMerge(Layer.succeedContext(cloudBase)),
    Layer.fresh,
    Layer.build,
  );
  const server = yield* servePeer(
    main,
    Layer.empty,
    Layer.merge(FactoryReportHttp.layer, FactoryMessagesHttp.layer),
  ).pipe(Effect.provide(Layer.succeedContext(cloudBuilt)));

  const laptopBase = yield* layerLinkingEnvironment(laptop).pipe(Layer.build);
  const links = Context.get(laptopBase, PeerLinks.PeerLinks);
  yield* linkTo(links, server, "read-only");
  const { token } = yield* links.resolve(main.environmentId);
  const post = (route: string, body: unknown, bearer = token) =>
    HttpClientRequest.post(`${server.url}${route}`).pipe(
      HttpClientRequest.bearerToken(bearer),
      HttpClientRequest.bodyJsonUnsafe(body),
      http.execute,
      Effect.map(({ status }) => status),
    );
  const report = (takes_messages: boolean) =>
    post(FACTORY_REPORT_ROUTE, {
      environment_id: laptop.environmentId,
      label: laptop.label,
      runs: laptopRuns,
      takes_messages,
    });
  yield* report(false);
  const laptopSettings = Context.get(laptopBase, ServerSettings.ServerSettingsService);
  yield* laptopSettings.updateSettings({ factoryReportsTo: main.environmentId });
  const computer = yield* serverWith([]);
  const laptopBuilt = yield* computer.layer.pipe(
    Layer.provide(FetchHttpClient.layer),
    Layer.provideMerge(Layer.succeedContext(laptopBase)),
    Layer.fresh,
    Layer.build,
  );
  return {
    server,
    post,
    report,
    cloud: {
      messages: Context.get(cloudBuilt, FactoryMessages.FactoryMessages),
      settings: Context.get(cloudBase, ServerSettings.ServerSettingsService),
      sent: cloud.sent,
    },
    laptop: {
      messages: Context.get(laptopBuilt, FactoryMessages.FactoryMessages),
      settings: laptopSettings,
      sent: computer.sent,
    },
  };
});

const layerTest = Layer.mergeAll(
  NodeHttpServer.layerTest,
  FetchHttpClient.layer,
  NodeServices.layer,
);

it.effect("carries messages and replies between computers, only where they are let in", () =>
  Effect.gen(function* () {
    const { cloud, laptop: ana, report } = yield* connected;
    const toApi = { from: fromLogin, to: at(main.environmentId, api), text: "Which endpoint?" };
    const toLaptop = (threadId: ThreadId, text: string) => ({
      from: fromApi,
      to: at(laptop.environmentId, threadId),
      text,
    });

    const { sessions } = yield* ana.messages.sessions("api");
    assert.deepStrictEqual(
      sessions.map(({ title, computer, takesMessages }) => ({ title, computer, takesMessages })),
      [{ title: "API work", computer: "Cloud", takesMessages: false }],
    );
    const refused = yield* Effect.flip(ana.messages.send(toApi));
    assert.strictEqual(refused.reason, "not_accepting");

    yield* cloud.settings.updateSettings({ factoryMessagesEnabled: true });
    assert.strictEqual(yield* ana.messages.send(toApi), "delivered");
    const question = yield* Queue.take(cloud.sent);
    assert.strictEqual(question.text, "Which endpoint?");
    assert.deepStrictEqual(question.linkedSender, {
      environmentId: laptop.environmentId,
      ...fromLogin,
      answerBySending: true,
    });

    // The laptop lets nobody start, yet the session that asked gets its answer.
    assert.strictEqual(yield* cloud.messages.send(toLaptop(login, "/login is it")), "sent");
    const answer = yield* Queue.take(ana.sent);
    assert.strictEqual(answer.threadId, login);
    assert.strictEqual(answer.text, "Message: /login is it");
    const uninvited = yield* Effect.flip(cloud.messages.send(toLaptop(other, "Hi")));
    assert.strictEqual(uninvited.reason, "not_accepting");

    // The laptop has the last word, whatever the server believes it allows.
    yield* report(true);
    assert.strictEqual(yield* cloud.messages.send(toLaptop(other, "Hi")), "sent");
    const returned = yield* Queue.take(cloud.sent);
    assert.strictEqual(returned.threadId, api);
    assert.isUndefined(returned.linkedSender);
    assert.include(returned.text, "only replies");

    yield* ana.settings.updateSettings({ factoryMessagesEnabled: true });
    yield* cloud.messages.send(toLaptop(other, "Hi again"));
    assert.strictEqual((yield* Queue.take(ana.sent)).text, "Hi again");
  }).pipe(Effect.scoped, Effect.provide(layerTest)),
);

it.effect("hands a computer's mail only to the link that computer reports over", () =>
  Effect.gen(function* () {
    const { server, post } = yield* connected;
    const mail = { environment_id: laptop.environmentId, outcomes: [] };
    const beto = descriptorOf("environment-beto", "Beto's PC");
    const links = Context.get(
      yield* layerLinkingEnvironment(beto).pipe(Layer.build),
      PeerLinks.PeerLinks,
    );
    yield* linkTo(links, server, "full-access");
    const { token } = yield* links.resolve(main.environmentId);
    assert.strictEqual(yield* post(FACTORY_MESSAGES_COLLECT_ROUTE, mail, token), 409);
    assert.strictEqual(yield* post(FACTORY_MESSAGES_COLLECT_ROUTE, mail, "nonsense"), 401);
  }).pipe(Effect.scoped, Effect.provide(layerTest)),
);

/** A factory's server on its own, whose graph has the laptop in its files. */
const alone = (senders?: ReadonlyArray<OrchestrationV2LinkedSender | undefined>) =>
  Effect.gen(function* () {
    const cloud = yield* serverWith([runOf(api, "API work")], senders);
    const built = yield* cloud.layer.pipe(
      Layer.provide(FetchHttpClient.layer),
      Layer.provideMerge(layerLinkingEnvironment(main)),
      Layer.build,
    );
    yield* Context.get(built, FactoryFiles.FactoryFiles).edit({
      changes: [
        {
          kind: "environments",
          id: "anas-macbook",
          before: EMPTY_FACTORY.environments["anas-macbook"] ?? null,
          after: { type: "t3", name: laptop.label, t3_environment: laptop.environmentId },
        },
      ],
      summary: "Add the laptop",
    });
    return { ...cloud, messages: Context.get(built, FactoryMessages.FactoryMessages) };
  });
const toLogin = { from: fromApi, to: at(laptop.environmentId, login), text: "Are you done?" };

it.effect("keeps a message for a computer that is off until it takes it, for a day", () =>
  Effect.gen(function* () {
    const { messages, sent } = yield* alone();
    const collect = (ids: ReadonlyArray<string>) =>
      messages.collect({
        environment_id: laptop.environmentId,
        outcomes: ids.map((id) => ({ id })),
      });

    assert.strictEqual(yield* messages.send(toLogin), "held");
    const [first] = yield* collect([]);
    // Nothing said that it arrived, as when the laptop went off again.
    assert.deepStrictEqual(yield* collect([]), [first!]);
    yield* messages.send({ ...toLogin, text: "And now?" });
    const [second, ...rest] = yield* collect([first!.id]);
    assert.strictEqual(second?.text, "And now?");
    assert.lengthOf(rest, 0);

    yield* TestClock.adjust("25 hours");
    const returned = yield* Queue.take(sent);
    assert.strictEqual(returned.threadId, api);
    assert.include(returned.text, "And now?");
  }).pipe(Effect.scoped, Effect.provide(layerTest)),
);

it.effect("stops a session that only other computers' sessions have been writing to", () =>
  Effect.gen(function* () {
    const sender = { environmentId: laptop.environmentId, ...fromLogin };
    const unattended = yield* alone(Array.from({ length: 10 }, () => sender));
    const refused = yield* Effect.flip(unattended.messages.send(toLogin));
    assert.strictEqual(refused.reason, "unattended");
    const attended = yield* alone([undefined, ...Array.from({ length: 9 }, () => sender)]);
    assert.strictEqual(yield* attended.messages.send(toLogin), "held");
  }).pipe(Effect.scoped, Effect.provide(layerTest)),
);
