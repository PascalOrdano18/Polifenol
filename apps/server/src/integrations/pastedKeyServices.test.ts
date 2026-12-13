import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { HttpClient, HttpClientResponse } from "effect/http";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as EmailApp from "./EmailApp.ts";
import * as VercelApp from "./VercelApp.ts";

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

/** The two APIs, answering from fixed data and recording what was asked of them. */
const makeServices = () => {
  const calls: Array<string> = [];
  const sent: Array<{ readonly from: string; readonly to: ReadonlyArray<string> }> = [];
  const routes: ReadonlyArray<readonly [RegExp, (request: Request) => Promise<unknown> | unknown]> =
    [
      [/\/v2\/user$/, () => ({ user: { username: "acme-owner" } })],
      [/\/v2\/teams/, () => ({ teams: [{ id: "team_1", slug: "acme" }] })],
      [
        /\/v10\/projects/,
        () => ({
          projects: [
            { id: "prj_web", name: "web" },
            { id: "prj_api", name: "api" },
          ],
        }),
      ],
      [/\/v6\/deployments/, () => ({ deployments: [{ uid: "dpl_1", url: "web-1.vercel.app" }] })],
      [/\/v13\/deployments\/dpl_api/, () => ({ id: "dpl_api", projectId: "prj_api" })],
      [/\/v13\/deployments\//, () => ({ id: "dpl_1", projectId: "prj_web", readyState: "READY" })],
      [/\/promote\//, () => ({})],
      [/\/domains$/, () => ({ data: [{ name: "acme.com", status: "verified" }] })],
      [
        /\/emails$/,
        async (request) => {
          sent.push((await request.json()) as (typeof sent)[number]);
          return { id: "sent_1" };
        },
      ],
      [
        /\/emails\/receiving\/mail_other$/,
        () => ({ id: "mail_other", to: ["writer@acme.com"], from: "x@y.z", text: "private" }),
      ],
      [
        /\/emails\/receiving/,
        () => ({
          data: [
            {
              id: "mail_mine",
              to: ["Fixer <fixer@acme.com>"],
              from: "ana@acme.com",
              subject: "Hi",
            },
            { id: "mail_other", to: ["writer@acme.com"], from: "x@y.z", subject: "Not yours" },
          ],
        }),
      ],
    ];
  const http = HttpClient.make((request) =>
    Effect.promise(async () => {
      const url = request.url;
      calls.push(`${request.method} ${new URL(url).pathname}`);
      const route = routes.find(([pattern]) => pattern.test(new URL(url).pathname));
      const web = new Request(url, {
        method: request.method,
        ...(request.body._tag === "Uint8Array" ? { body: request.body.body } : {}),
      });
      return HttpClientResponse.fromWeb(
        request,
        route ? json(await route[1](web)) : new Response(null, { status: 404 }),
      );
    }),
  );
  const stored = new Map<string, Uint8Array>();
  const secrets = ServerSecretStore.ServerSecretStore.of({
    get: (name) => Effect.succeed(Option.fromNullishOr(stored.get(name))),
    set: (name, value) => Effect.sync(() => void stored.set(name, value)),
    create: () => Effect.die("unused"),
    getOrCreateRandom: () => Effect.die("unused"),
    remove: (name) => Effect.sync(() => void stored.delete(name)),
  });
  const layer = Layer.mergeAll(VercelApp.layer, EmailApp.layer).pipe(
    Layer.provide(Layer.succeed(HttpClient.HttpClient, http)),
    Layer.provide(Layer.succeed(ServerSecretStore.ServerSecretStore, secrets)),
  );
  return { calls, sent, layer };
};

it.effect("holds a Vercel agent to its own projects and actions", () => {
  const { calls, layer } = makeServices();
  return Effect.gen(function* () {
    const vercel = yield* VercelApp.VercelApp;
    yield* vercel.connect("token");
    expect((yield* vercel.describe).projects).toEqual(["api", "web"]);
    const access = [{ project: "web", actions: ["read" as const] }];

    expect(yield* vercel.deployments({ project: "web", limit: 5 }, access)).toMatchObject([
      { id: "dpl_1", project: "web", url: "https://web-1.vercel.app" },
    ]);
    // Another project, and an action it was not given on its own project, are both refused.
    const other = yield* vercel.deployments({ project: "api", limit: 5 }, access).pipe(Effect.flip);
    expect(other.reason).toBe("not-allowed");
    const viaId = yield* vercel
      .deployment({ deployment: "dpl_api", logs: false }, access)
      .pipe(Effect.flip);
    expect(viaId.reason).toBe("not-allowed");
    const release = yield* vercel
      .release({ deployment: "dpl_1", action: "promote" }, access)
      .pipe(Effect.flip);
    expect(release.reason).toBe("not-allowed");
    expect(calls.some((call) => call.includes("/promote/"))).toBe(false);

    // A thread that is no agent's is not limited.
    yield* vercel.release({ deployment: "dpl_1", action: "promote" }, undefined);
    expect(calls).toContain("POST /v10/projects/prj_web/promote/dpl_1");
  }).pipe(Effect.provide(layer));
});

it.effect("gives an agent its own mailbox and nobody else's", () => {
  const { sent, layer } = makeServices();
  return Effect.gen(function* () {
    const email = yield* EmailApp.EmailApp;
    yield* email.connect({ apiKey: "key", domain: null });
    expect((yield* email.describe).domain).toBe("acme.com");
    const access = { address: "fixer", recipients: ["*@acme.com"], read: true };

    expect(
      yield* email.send({ to: ["Ana <ana@acme.com>"], subject: "s", text: "t" }, access),
    ).toEqual({ id: "sent_1", from: "fixer@acme.com" });
    expect(sent[0]?.from).toBe("fixer <fixer@acme.com>");
    const outside = yield* email
      .send({ to: ["ana@acme.com", "eve@elsewhere.org"], subject: "s", text: "t" }, access)
      .pipe(Effect.flip);
    expect(outside.reason).toBe("not-allowed");
    expect(sent).toHaveLength(1);

    expect((yield* email.inbox({ limit: 10 }, access)).map((mail) => mail.id)).toEqual([
      "mail_mine",
    ]);
    // Another agent's message reads as missing, even by its exact id.
    const foreign = yield* email.read({ id: "mail_other" }, access).pipe(Effect.flip);
    expect(foreign.reason).toBe("refused");
    const noRead = yield* email.inbox({ limit: 10 }, { ...access, read: false }).pipe(Effect.flip);
    expect(noRead.reason).toBe("not-allowed");
    // An agent with no mailbox has no email at all.
    const none = yield* email
      .send({ to: ["ana@acme.com"], subject: "s", text: "t" }, null)
      .pipe(Effect.flip);
    expect(none.reason).toBe("not-allowed");
  }).pipe(Effect.provide(layer));
});
