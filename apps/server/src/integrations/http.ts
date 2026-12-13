import {
  AuthOrchestrationReadScope,
  AuthSettingsWriteScope,
  EnvironmentHttpApi,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { HttpServerResponse } from "effect/http";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";

import * as AgentDefinitions from "../agents/AgentDefinitions.ts";
import {
  annotateEnvironmentRequest,
  failEnvironmentInternal,
  requireEnvironmentScope,
} from "../auth/http.ts";
import * as ScheduledTasks from "../scheduledTasks/ScheduledTaskService.ts";
import * as EgressProxy from "./EgressProxy.ts";
import * as EmailApp from "./EmailApp.ts";
import * as GitHubApps from "./GitHubApps.ts";
import * as LinearApp from "./LinearApp.ts";
import * as SlackApp from "./SlackApp.ts";
import * as VercelApp from "./VercelApp.ts";

const PAGE_HEADERS = {
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};
const PAGE_STYLE =
  "body{font-family:system-ui;display:grid;place-items:center;min-height:90vh;margin:0}main{max-width:360px;padding:32px}h1{font-size:24px}p{line-height:1.6;opacity:.7}button{font:inherit;padding:8px 16px}";

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

const page = (body: string) =>
  `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>Polifenol</title><style>${PAGE_STYLE}</style></head><body><main>${body}</main></body></html>`;

function message(status: number, title: string, detail: string) {
  return HttpServerResponse.text(
    page(`<h1>${escapeHtml(title)}</h1><p>${escapeHtml(detail)}</p>`),
    {
      status,
      contentType: "text/html; charset=utf-8",
      headers: {
        ...PAGE_HEADERS,
        "content-security-policy":
          "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      },
    },
  );
}

const query = (request: { readonly url: string }) =>
  new URL(request.url, "http://localhost").searchParams;

export const layer = HttpApiBuilder.group(
  EnvironmentHttpApi,
  "integrations",
  Effect.fnUntraced(function* (handlers) {
    const apps = yield* GitHubApps.GitHubApps;
    const slack = yield* SlackApp.SlackApp;
    const linear = yield* LinearApp.LinearApp;
    const vercel = yield* VercelApp.VercelApp;
    const email = yield* EmailApp.EmailApp;
    const proxy = yield* EgressProxy.EgressProxy;
    const agents = yield* AgentDefinitions.AgentDefinitions;
    const tasks = yield* ScheduledTasks.ScheduledTaskService;
    return handlers
      .handle(
        "polifenolLive",
        Effect.fn("environment.integrations.polifenolLive")(function* (args) {
          yield* annotateEnvironmentRequest(args.endpoint.identifier);
          yield* requireEnvironmentScope(AuthOrchestrationReadScope);
          return yield* Effect.all({
            integrations: Effect.all({
              github: apps.list,
              slack: slack.describe,
              linear: linear.describe,
              vercel: vercel.describe,
              email: email.describe,
              proxyActive: proxy.active,
            }),
            agents: Effect.map(agents.list, (list) => list.agents),
            tasks: tasks.list().pipe(
              Effect.map((list) => list.tasks.map(({ id, title }) => ({ id, title }))),
              Effect.orElseSucceed(() => []),
            ),
          });
        }),
      )
      .handle(
        "polifenolSaveAgent",
        Effect.fn("environment.integrations.polifenolSaveAgent")(function* (args) {
          yield* annotateEnvironmentRequest(args.endpoint.identifier);
          yield* requireEnvironmentScope(AuthSettingsWriteScope);
          yield* agents
            .save(args.payload)
            .pipe(Effect.catch((error) => failEnvironmentInternal("internal_error", error)));
        }),
      )
      .handleRaw(
        "gitHubAppStart",
        Effect.fn("environment.integrations.gitHubAppStart")(function* ({ request }) {
          const form = yield* apps.manifestForm(query(request).get("state") ?? "");
          if (Option.isNone(form))
            return message(
              400,
              "This setup link expired",
              "Return to Polifenol and start again from Settings.",
            );
          // GitHub only takes an app manifest as a form post, so this page is the hand-off.
          return HttpServerResponse.text(
            page(
              `<h1>Continue on GitHub</h1><p>GitHub will ask you to confirm the new app, then to choose where to install it.</p><form method="post" action="${escapeHtml(form.value.action)}"><input type="hidden" name="manifest" value="${escapeHtml(form.value.manifest)}"><button type="submit" autofocus>Continue to GitHub</button></form>`,
            ),
            {
              contentType: "text/html; charset=utf-8",
              headers: {
                ...PAGE_HEADERS,
                "content-security-policy":
                  "default-src 'none'; style-src 'unsafe-inline'; form-action https://github.com; frame-ancestors 'none'",
              },
            },
          );
        }),
      )
      .handleRaw(
        "gitHubAppCreated",
        Effect.fn("environment.integrations.gitHubAppCreated")(function* ({ request }) {
          const params = query(request);
          const state = params.get("state");
          const code = params.get("code");
          const installUrl =
            state && code ? yield* apps.created(state, code).pipe(Effect.result) : undefined;
          if (installUrl?._tag === "Success")
            return HttpServerResponse.redirect(installUrl.success, {
              status: 302,
              headers: PAGE_HEADERS,
            });
          return message(
            400,
            "The app wasn't created",
            installUrl?._tag === "Failure"
              ? installUrl.failure.message
              : "GitHub didn't send the new app. Return to Polifenol and start again.",
          );
        }),
      )
      .handleRaw(
        "gitHubAppInstalled",
        Effect.fn("environment.integrations.gitHubAppInstalled")(function* ({ request }) {
          const installationId = Number(query(request).get("installation_id"));
          const known =
            Number.isSafeInteger(installationId) && installationId > 0
              ? yield* apps.installed(installationId)
              : false;
          return known
            ? message(200, "Connected to GitHub", "Return to Polifenol. You can close this tab.")
            : message(
                400,
                "The install wasn't recorded",
                "Return to Polifenol and choose Check again in Settings.",
              );
        }),
      );
  }),
);
