// oxlint-disable-next-line effecttsgo/node-builtin-import -- GitHub App tokens are RS256-signed; Effect's crypto has no RSA.
import * as NodeCrypto from "node:crypto";

import {
  IntegrationError,
  type IntegrationGitHubApp,
  type IntegrationGitHubRole,
  type IntegrationGitHubStartInput,
} from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import { grantsCi, manifestPermissions, tokenPermissions } from "./gitHubPermissions.ts";

const ROLES = ["writer", "reviewer"] as const satisfies ReadonlyArray<IntegrationGitHubRole>;
const API = "https://api.github.com";
const HOMEPAGE = "https://github.com/PascalOrdano18/Polifenol";
// Creating the app is a few clicks on GitHub; a setup left open longer is abandoned.
const SETUP_LIFETIME = Duration.minutes(30);
const MAX_PENDING = 16;
// GitHub rejects an app JWT that claims more than ten minutes.
const APP_JWT_LIFETIME_SECONDS = 9 * 60;
const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1_000;

const StoredApp = Schema.Struct({
  appId: Schema.Number,
  slug: Schema.String,
  name: Schema.String,
  htmlUrl: Schema.String,
  pem: Schema.String,
  botUserId: Schema.NullOr(Schema.Number),
  installationId: Schema.NullOr(Schema.Number),
  account: Schema.NullOr(Schema.String),
  /** `owner/name` of each repository the app is installed on, as of the last refresh. */
  repositories: Schema.optionalKey(Schema.Array(Schema.String)),
  /** What the installation was granted, as of the last refresh. */
  granted: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  /** The organization that owns the app, when it is not a user's own. */
  organization: Schema.optionalKey(Schema.NullOr(Schema.String)),
});
type StoredApp = typeof StoredApp.Type;
const StoredAppJson = Schema.fromJsonString(StoredApp);
const decodeStoredApp = Schema.decodeEffect(StoredAppJson);
const encodeStoredApp = Schema.encodeEffect(StoredAppJson);

const ManifestConversion = Schema.Struct({
  id: Schema.Number,
  slug: Schema.String,
  name: Schema.String,
  html_url: Schema.String,
  pem: Schema.String,
  owner: Schema.optional(
    Schema.Struct({ login: Schema.String, type: Schema.optional(Schema.String) }),
  ),
});
const Installation = Schema.Struct({
  id: Schema.Number,
  account: Schema.NullOr(Schema.Struct({ login: Schema.String })),
  permissions: Schema.optional(Schema.Record(Schema.String, Schema.String)),
});
const AccessToken = Schema.Struct({ token: Schema.String, expires_at: Schema.String });
const Repositories = Schema.Struct({
  repositories: Schema.Array(Schema.Struct({ full_name: Schema.String })),
});
// Enough for an agent picker; an installation with more is narrowed by typing the name.
const MAX_REPOSITORY_PAGES = 5;
const BotUser = Schema.Struct({ id: Schema.Number });

export interface GitHubAppManifestForm {
  /** Where the browser posts the manifest. */
  readonly action: string;
  readonly manifest: string;
}

export interface GitHubAppIdentity {
  readonly name: string;
  readonly email: string;
}

/**
 * The GitHub Apps agents act through: one that writes and one that reviews. Each environment
 * creates its own pair from a manifest, so their keys never leave it.
 */
export class GitHubApps extends Context.Service<
  GitHubApps,
  {
    readonly list: Effect.Effect<ReadonlyArray<IntegrationGitHubApp>>;
    readonly subscribe: Stream.Stream<ReadonlyArray<IntegrationGitHubApp>>;
    /** The page on this environment that hands the manifest to GitHub. */
    readonly start: (
      input: IntegrationGitHubStartInput,
    ) => Effect.Effect<{ readonly url: string }, IntegrationError>;
    readonly manifestForm: (state: string) => Effect.Effect<Option.Option<GitHubAppManifestForm>>;
    /** Trades GitHub's one-time code for the app and its key; returns where to install it. */
    readonly created: (state: string, code: string) => Effect.Effect<string, IntegrationError>;
    /** Records an installation once GitHub confirms it belongs to one of these apps. */
    readonly installed: (installationId: number) => Effect.Effect<boolean>;
    readonly refresh: (role: IntegrationGitHubRole) => Effect.Effect<void, IntegrationError>;
    readonly remove: (role: IntegrationGitHubRole) => Effect.Effect<void, IntegrationError>;
    /**
     * A short-lived installation token, or none while the role is not connected. With
     * `repositories` (`owner/name` each), GitHub limits the token to those; none of them being
     * installed leaves no token.
     */
    readonly token: (
      role: IntegrationGitHubRole,
      repositories?: ReadonlyArray<string>,
      /** Whether the token may read CI results. Defaults to yes. */
      ci?: boolean,
    ) => Effect.Effect<Option.Option<string>>;
    readonly identity: (
      role: IntegrationGitHubRole,
    ) => Effect.Effect<Option.Option<GitHubAppIdentity>>;
  }
>()("t3/integrations/GitHubApps") {}

const secretName = (role: IntegrationGitHubRole) => `integration-github-app-${role}`;

function originOf(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.username || url.password) return undefined;
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

function appJwt(app: Pick<StoredApp, "appId" | "pem">, nowSeconds: number) {
  const encode = (value: object) =>
    Base64Url.encode(new TextEncoder().encode(JSON.stringify(value)));
  const body = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({
    // Backdated so a clock slightly ahead of GitHub's is not rejected.
    iat: nowSeconds - 30,
    exp: nowSeconds + APP_JWT_LIFETIME_SECONDS,
    iss: String(app.appId),
  })}`;
  const signature = NodeCrypto.sign("RSA-SHA256", Buffer.from(body), app.pem);
  return `${body}.${signature.toString("base64url")}`;
}

function manifest(role: IntegrationGitHubRole, origin: string, suffix: string) {
  return JSON.stringify({
    name: role === "writer" ? `Polifenol ${suffix}` : `Polifenol Reviewer ${suffix}`,
    url: HOMEPAGE,
    description:
      role === "writer"
        ? "Polifenol agents push branches, open pull requests and comment on issues through this app."
        : "Polifenol agents review and approve pull requests through this app. It cannot push code.",
    redirect_url: `${origin}/api/integrations/github/created`,
    setup_url: `${origin}/api/integrations/github/installed`,
    public: false,
    default_permissions: manifestPermissions(role),
    default_events: [],
  });
}

const make = Effect.gen(function* () {
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const http = yield* HttpClient.HttpClient;
  const random = yield* SecureRandom.SecureRandom;
  const changes = yield* PubSub.sliding<void>(1);
  const pending = new Map<
    string,
    {
      readonly role: IntegrationGitHubRole;
      readonly origin: string;
      readonly organization: string | null;
      readonly expiresAt: number;
    }
  >();
  const tokens = new Map<
    string,
    { readonly installationId: number; readonly token: string; readonly expiresAt: number }
  >();

  const storage = <A, E>(effect: Effect.Effect<A, E>) =>
    effect.pipe(Effect.mapError((cause) => new IntegrationError({ reason: "storage", cause })));

  const read = (role: IntegrationGitHubRole) =>
    secrets.get(secretName(role)).pipe(
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.succeedNone,
          onSome: (bytes) => decodeStoredApp(new TextDecoder().decode(bytes)).pipe(Effect.asSome),
        }),
      ),
    );
  /** A missing or unreadable record reads as "not created", which the page can recover from. */
  const readOrNone = (role: IntegrationGitHubRole) =>
    read(role).pipe(Effect.orElseSucceed(() => Option.none<StoredApp>()));

  const write = (role: IntegrationGitHubRole, app: StoredApp) =>
    encodeStoredApp(app).pipe(
      Effect.flatMap((json) => secrets.set(secretName(role), new TextEncoder().encode(json))),
      storage,
      Effect.tap(() => {
        tokens.clear();
        return PubSub.publish(changes, undefined);
      }),
    );

  const github = (request: HttpClientRequest.HttpClientRequest, authorization?: string) =>
    http
      .execute(
        request.pipe(
          HttpClientRequest.setHeaders({
            accept: "application/vnd.github+json",
            "x-github-api-version": "2022-11-28",
            "user-agent": "polifenol",
            ...(authorization ? { authorization } : {}),
          }),
        ),
      )
      .pipe(
        Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
        Effect.provideService(HttpClient.TracerPropagationEnabled, false),
        Effect.mapError((cause) => new IntegrationError({ reason: "unavailable", cause })),
        Effect.filterOrFail(
          (response) => response.status >= 200 && response.status < 300,
          (response) =>
            new IntegrationError({ reason: response.status >= 500 ? "unavailable" : "rejected" }),
        ),
      );

  const body =
    <S extends Schema.Top>(schema: S) =>
    (response: HttpClientResponse.HttpClientResponse) =>
      HttpClientResponse.schemaBodyJson(schema)(response).pipe(
        Effect.mapError((cause) => new IntegrationError({ reason: "unavailable", cause })),
      );

  const asApp = Effect.fnUntraced(function* (app: StoredApp) {
    return `Bearer ${appJwt(app, Math.floor((yield* Clock.currentTimeMillis) / 1_000))}`;
  });

  const describe = (
    role: IntegrationGitHubRole,
    stored: Option.Option<StoredApp>,
  ): IntegrationGitHubApp =>
    Option.match(stored, {
      onNone: () => ({
        role,
        status: "not-created" as const,
        name: null,
        appUrl: null,
        installUrl: null,
        account: null,
        repositories: [],
        ci: false,
        permissionsUrl: null,
      }),
      onSome: (app) => ({
        role,
        status: app.installationId === null ? ("needs-install" as const) : ("connected" as const),
        name: app.name,
        appUrl: app.htmlUrl,
        installUrl: `https://github.com/apps/${app.slug}/installations/new`,
        account: app.account,
        repositories: app.repositories ?? [],
        ci: grantsCi(app.granted),
        permissionsUrl: `https://github.com/${app.organization ? `organizations/${app.organization}/` : ""}settings/apps/${app.slug}/permissions`,
      }),
    });

  const list = Effect.forEach(ROLES, (role) =>
    readOrNone(role).pipe(Effect.map((stored) => describe(role, stored))),
  );

  const start = Effect.fn("GitHubApps.start")(function* (input: IntegrationGitHubStartInput) {
    const origin = originOf(input.baseUrl);
    if (origin === undefined) return yield* new IntegrationError({ reason: "invalid-base-url" });
    const now = yield* Clock.currentTimeMillis;
    for (const [state, entry] of pending) if (entry.expiresAt <= now) pending.delete(state);
    // Each start is a click; a flood of them must not grow without bound.
    while (pending.size >= MAX_PENDING) pending.delete(pending.keys().next().value!);
    const state = Base64Url.encode(yield* random.randomBytes(32));
    pending.set(state, {
      role: input.role,
      origin,
      organization: input.organization,
      expiresAt: now + Duration.toMillis(SETUP_LIFETIME),
    });
    return { url: `${origin}/api/integrations/github/start?state=${state}` };
  });

  const manifestForm = Effect.fn("GitHubApps.manifestForm")(function* (state: string) {
    const entry = pending.get(state);
    if (!entry || entry.expiresAt <= (yield* Clock.currentTimeMillis))
      return Option.none<GitHubAppManifestForm>();
    // App names are unique across GitHub, so each environment's pair carries its own suffix.
    const suffix = Buffer.from(yield* random.randomBytes(3)).toString("hex");
    const owner = entry.organization
      ? `https://github.com/organizations/${entry.organization}/settings/apps/new`
      : "https://github.com/settings/apps/new";
    return Option.some({
      action: `${owner}?state=${encodeURIComponent(state)}`,
      manifest: manifest(entry.role, entry.origin, suffix),
    });
  });

  const created = Effect.fn("GitHubApps.created")(function* (state: string, code: string) {
    const entry = pending.get(state);
    pending.delete(state);
    if (!entry || entry.expiresAt <= (yield* Clock.currentTimeMillis))
      return yield* new IntegrationError({ reason: "expired" });
    const conversion = yield* github(
      HttpClientRequest.post(`${API}/app-manifests/${encodeURIComponent(code)}/conversions`),
    ).pipe(Effect.flatMap(body(ManifestConversion)));
    // Commits made as the app are attributed to this user id; without it they still push.
    const botUserId = yield* github(
      HttpClientRequest.get(`${API}/users/${encodeURIComponent(`${conversion.slug}[bot]`)}`),
    ).pipe(
      Effect.flatMap(body(BotUser)),
      Effect.map((user) => user.id),
      Effect.orElseSucceed(() => null),
    );
    yield* write(entry.role, {
      appId: conversion.id,
      slug: conversion.slug,
      name: conversion.name,
      htmlUrl: conversion.html_url,
      pem: conversion.pem,
      botUserId,
      installationId: null,
      account: null,
      organization: conversion.owner?.type === "Organization" ? conversion.owner.login : null,
    });
    return `https://github.com/apps/${conversion.slug}/installations/new`;
  });

  const mint = Effect.fnUntraced(function* (
    app: StoredApp,
    installationId: number,
    narrowing: {
      readonly repositories?: ReadonlyArray<string> | undefined;
      readonly permissions?: Readonly<Record<string, string>> | undefined;
    } = {},
  ) {
    const request = HttpClientRequest.post(
      `${API}/app/installations/${installationId}/access_tokens`,
    );
    const limits = {
      ...(narrowing.repositories === undefined ? {} : { repositories: narrowing.repositories }),
      ...(narrowing.permissions === undefined ? {} : { permissions: narrowing.permissions }),
    };
    return yield* github(
      Object.keys(limits).length === 0
        ? request
        : request.pipe(HttpClientRequest.bodyJsonUnsafe(limits)),
      yield* asApp(app),
    ).pipe(Effect.flatMap(body(AccessToken)));
  });

  /** What the installation covers, read with its own token. Unreadable is reported as none. */
  const installedRepositories = Effect.fnUntraced(
    function* (app: StoredApp, installationId: number) {
      const { token: installationToken } = yield* mint(app, installationId);
      const names: Array<string> = [];
      for (let page = 1; page <= MAX_REPOSITORY_PAGES; page++) {
        const result = yield* github(
          HttpClientRequest.get(`${API}/installation/repositories?per_page=100&page=${page}`),
          `Bearer ${installationToken}`,
        ).pipe(Effect.flatMap(body(Repositories)));
        names.push(...result.repositories.map((repository) => repository.full_name));
        if (result.repositories.length < 100) break;
      }
      return names;
    },
    Effect.orElseSucceed((): Array<string> => []),
  );

  const installed = Effect.fn("GitHubApps.installed")(function* (installationId: number) {
    for (const role of ROLES) {
      const stored = yield* readOrNone(role);
      if (Option.isNone(stored)) continue;
      // Only the app an installation belongs to can read it, so a made-up id proves nothing.
      const installation = yield* github(
        HttpClientRequest.get(`${API}/app/installations/${installationId}`),
        yield* asApp(stored.value),
      ).pipe(Effect.flatMap(body(Installation)), Effect.option);
      if (Option.isNone(installation)) continue;
      yield* write(role, {
        ...stored.value,
        installationId: installation.value.id,
        account: installation.value.account?.login ?? null,
        repositories: yield* installedRepositories(stored.value, installation.value.id),
        ...(installation.value.permissions === undefined
          ? {}
          : { granted: installation.value.permissions }),
      }).pipe(Effect.ignore);
      return true;
    }
    return false;
  });

  const refresh = Effect.fn("GitHubApps.refresh")(function* (role: IntegrationGitHubRole) {
    const stored = yield* readOrNone(role);
    if (Option.isNone(stored)) return;
    const installations = yield* github(
      HttpClientRequest.get(`${API}/app/installations?per_page=1`),
      yield* asApp(stored.value),
    ).pipe(Effect.flatMap(body(Schema.Array(Installation))));
    const installation = installations[0];
    yield* write(role, {
      ...stored.value,
      installationId: installation?.id ?? null,
      account: installation?.account?.login ?? null,
      repositories:
        installation === undefined
          ? []
          : yield* installedRepositories(stored.value, installation.id),
      ...(installation?.permissions === undefined ? {} : { granted: installation.permissions }),
    });
  });

  const remove = Effect.fn("GitHubApps.remove")(function* (role: IntegrationGitHubRole) {
    yield* storage(secrets.remove(secretName(role)));
    tokens.clear();
    yield* PubSub.publish(changes, undefined);
  });

  const token = Effect.fn("GitHubApps.token")(function* (
    role: IntegrationGitHubRole,
    repositories?: ReadonlyArray<string>,
    ci = true,
  ) {
    const stored = yield* readOrNone(role);
    if (Option.isNone(stored) || stored.value.installationId === null) return Option.none<string>();
    const { installationId } = stored.value;
    // The API takes bare names within the installation's account, so foreign ones are dropped.
    const installedNames = new Set(stored.value.repositories ?? []);
    const narrowed =
      repositories === undefined
        ? undefined
        : repositories
            .filter((name) => installedNames.has(name))
            .map((name) => name.slice(name.indexOf("/") + 1))
            .toSorted();
    if (narrowed !== undefined && narrowed.length === 0) return Option.none<string>();
    const permissions = tokenPermissions(role, ci, stored.value.granted);
    const key = `${role}:${ci}:${narrowed === undefined ? "*" : narrowed.join(",")}`;
    const now = yield* Clock.currentTimeMillis;
    const cached = tokens.get(key);
    if (cached && cached.installationId === installationId && cached.expiresAt > now)
      return Option.some(cached.token);
    const minted = yield* mint(stored.value, installationId, {
      repositories: narrowed,
      permissions,
    }).pipe(Effect.option);
    if (Option.isNone(minted)) return Option.none<string>();
    tokens.set(key, {
      installationId,
      token: minted.value.token,
      expiresAt: Date.parse(minted.value.expires_at) - TOKEN_REFRESH_MARGIN_MS,
    });
    return Option.some(minted.value.token);
  });

  const identity = Effect.fn("GitHubApps.identity")(function* (role: IntegrationGitHubRole) {
    const stored = yield* readOrNone(role);
    if (Option.isNone(stored) || stored.value.installationId === null)
      return Option.none<GitHubAppIdentity>();
    const { slug, botUserId } = stored.value;
    return Option.some({
      name: `${slug}[bot]`,
      email: `${botUserId === null ? "" : `${botUserId}+`}${slug}[bot]@users.noreply.github.com`,
    });
  });

  return GitHubApps.of({
    list,
    subscribe: Stream.unwrap(
      Effect.gen(function* () {
        // Subscribed before the first read, so a change in between is not missed.
        const subscription = yield* PubSub.subscribe(changes);
        return Stream.concat(
          Stream.fromEffect(list),
          Stream.fromSubscription(subscription).pipe(Stream.mapEffect(() => list)),
        );
      }),
    ),
    start,
    manifestForm,
    created,
    installed,
    refresh,
    remove,
    token,
    identity,
  });
});

export const layer = Layer.effect(GitHubApps, make);
