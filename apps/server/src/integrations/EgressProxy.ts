// oxlint-disable effecttsgo/node-builtin-import -- A CONNECT proxy that ends TLS itself needs raw sockets and TLS contexts, which Effect's HTTP server does not expose.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import * as NodeHttps from "node:https";
import * as NodeNet from "node:net";
import * as NodePath from "node:path";
import type * as NodeStream from "node:stream";
import * as NodeTls from "node:tls";

import type { IntegrationGitHubRole, ThreadId } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import * as ServerConfig from "../config.ts";
import * as McpSessionRegistry from "../mcp/McpSessionRegistry.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as GitHubApps from "./GitHubApps.ts";

const GIT_HOST = "github.com";
const API_HOST = "api.github.com";
const INTERCEPTED_HOSTS: ReadonlySet<string> = new Set([GIT_HOST, API_HOST]);
const LEAF_VALID_DAYS = 365;
const LEAF_RENEW_BEFORE_MS = 30 * 24 * 60 * 60 * 1_000;
// Headers that describe one hop, plus the credential the agent sent, which is never forwarded.
const DROPPED_REQUEST_HEADERS: ReadonlySet<string> = new Set([
  "authorization",
  "connection",
  "keep-alive",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "upgrade",
]);

interface Certificates {
  readonly bundlePath: string;
  readonly context: NodeTls.SecureContext;
}

/** Which GitHub app a session acts as, and on which repositories; undefined is all of them. */
export interface GitHubGrant {
  readonly role: IntegrationGitHubRole;
  readonly repositories?: ReadonlyArray<string> | undefined;
  /** Whether the session may read CI results; undefined is yes. */
  readonly ci?: boolean | undefined;
}

interface Session extends GitHubGrant {
  readonly threadId: ThreadId;
}

/**
 * A proxy on this machine that agent sessions send their traffic through. Requests to a connected
 * service leave with that service's credential instead of the agent's own, so an agent never
 * holds one. Everything else is tunnelled untouched.
 */
export class EgressProxy extends Context.Service<
  EgressProxy,
  {
    /**
     * The environment that routes a session through the proxy under `grant`, or none while no service
     * is connected. `sessionToken` is the thread's MCP credential, which the proxy checks.
     */
    readonly environmentFor: (
      sessionToken: string,
      grant?: GitHubGrant,
    ) => Effect.Effect<Option.Option<Readonly<Record<string, string>>>>;
    /** Whether sessions that start now would be routed. */
    readonly active: Effect.Effect<boolean>;
  }
>()("t3/integrations/EgressProxy") {}

const tokenKey = (token: string) => NodeCrypto.createHash("sha256").update(token).digest("hex");

function proxyCredential(header: string | undefined): string | undefined {
  const match = /^Basic\s+(.+)$/i.exec(header ?? "");
  if (!match) return undefined;
  const decoded = Buffer.from(match[1]!, "base64").toString("utf8");
  const separator = decoded.indexOf(":");
  return separator < 0 ? undefined : decoded.slice(separator + 1);
}

function refuse(socket: NodeStream.Duplex, status: string, headers: ReadonlyArray<string> = []) {
  socket.end(
    [`HTTP/1.1 ${status}`, ...headers, "Content-Length: 0", "Connection: close", "", ""].join(
      "\r\n",
    ),
  );
}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const apps = yield* GitHubApps.GitHubApps;
  const registry = yield* McpSessionRegistry.McpSessionRegistry;
  const processes = yield* ProcessRunner.ProcessRunner;
  const runFork = Effect.runForkWith(yield* Effect.context<never>());
  const directory = NodePath.join(config.stateDir, "integration-proxy");
  const file = (name: string) => NodePath.join(directory, name);
  const grants = new Map<string, GitHubGrant>();
  const sessions = new WeakMap<NodeStream.Duplex, Session>();

  const openssl = (args: ReadonlyArray<string>) =>
    processes.run({ command: "openssl", args, cwd: directory, timeout: "30 seconds" });

  const hostEnvironment = yield* HostProcess.Environment;

  const leafIsFresh = (now: number) => {
    try {
      const leaf = new NodeCrypto.X509Certificate(NodeFS.readFileSync(file("leaf.crt")));
      return Date.parse(leaf.validTo) - now > LEAF_RENEW_BEFORE_MS;
    } catch {
      return false;
    }
  };

  /**
   * A private authority that exists only on this machine, and one certificate for the intercepted
   * hosts. Agents are pointed at a bundle holding it; nothing is added to the system trust store.
   */
  const generate = Effect.gen(function* () {
    NodeFS.mkdirSync(directory, { recursive: true, mode: 0o700 });
    if (!leafIsFresh(yield* Clock.currentTimeMillis)) {
      NodeFS.writeFileSync(
        file("leaf.cnf"),
        [
          `subjectAltName=${[...INTERCEPTED_HOSTS].map((host) => `DNS:${host}`).join(",")}`,
          "basicConstraints=CA:FALSE",
          "keyUsage=digitalSignature,keyEncipherment",
          "extendedKeyUsage=serverAuth",
          "",
        ].join("\n"),
      );
      const days = String(LEAF_VALID_DAYS);
      yield* openssl(
        "req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.crt"
          .split(" ")
          .concat([
            "-days",
            days,
            "-subj",
            "/CN=Polifenol agent proxy",
            "-addext",
            "basicConstraints=critical,CA:TRUE",
            "-addext",
            "keyUsage=critical,keyCertSign",
          ]),
      );
      yield* openssl(
        "req -newkey rsa:2048 -nodes -keyout leaf.key -out leaf.csr"
          .split(" ")
          .concat(["-subj", `/CN=${GIT_HOST}`]),
      );
      yield* openssl(
        "x509 -req -in leaf.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out leaf.crt -extfile leaf.cnf"
          .split(" ")
          .concat(["-days", days]),
      );
      // The authority signs nothing else, so its key does not need to outlive this step.
      for (const spent of ["ca.key", "ca.srl", "leaf.csr", "leaf.cnf"])
        NodeFS.rmSync(file(spent), { force: true });
      NodeFS.chmodSync(file("leaf.key"), 0o600);
    }
    // These variables replace a tool's trust store, so the bundle carries the public roots too.
    const inherited = [hostEnvironment.SSL_CERT_FILE, hostEnvironment.NODE_EXTRA_CA_CERTS].flatMap(
      (path) => {
        try {
          return path && path !== file("bundle.pem") ? [NodeFS.readFileSync(path, "utf8")] : [];
        } catch {
          return [];
        }
      },
    );
    NodeFS.writeFileSync(
      file("bundle.pem"),
      [...NodeTls.rootCertificates, ...inherited, NodeFS.readFileSync(file("ca.crt"), "utf8")].join(
        "\n",
      ),
    );
    return {
      bundlePath: file("bundle.pem"),
      context: NodeTls.createSecureContext({
        key: NodeFS.readFileSync(file("leaf.key")),
        cert: NodeFS.readFileSync(file("leaf.crt")),
      }),
    } satisfies Certificates;
  }).pipe(
    Effect.asSome,
    Effect.catchCause((cause) =>
      Effect.logWarning("integration-proxy.certificates-unavailable", { cause }).pipe(
        Effect.as(Option.none<Certificates>()),
      ),
    ),
  );
  const certificates = yield* Effect.cached(generate);

  const forward = (request: NodeHttp.IncomingMessage, response: NodeHttp.ServerResponse) => {
    const session = sessions.get(request.socket);
    const host = (request.headers.host ?? "").replace(/:443$/, "");
    if (!session || !INTERCEPTED_HOSTS.has(host)) {
      response.writeHead(421).end();
      return;
    }
    const path = request.url ?? "/";
    runFork(
      apps.token(session.role, session.repositories, session.ci).pipe(
        Effect.flatMap(
          Option.match({
            onNone: () =>
              Effect.sync(() => {
                response.writeHead(502, { "content-type": "text/plain" });
                response.end(`No GitHub ${session.role} app is connected in Polifenol.\n`);
              }),
            onSome: (token) =>
              Effect.callback<number>((resume) => {
                const headers: NodeHttp.OutgoingHttpHeaders = {};
                for (const [name, value] of Object.entries(request.headers))
                  if (!DROPPED_REQUEST_HEADERS.has(name) && value !== undefined)
                    headers[name] = value;
                headers.host = host;
                // Git over HTTPS takes the token as a password; the API takes it as a bearer.
                headers.authorization =
                  host === GIT_HOST
                    ? `Basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`
                    : `Bearer ${token}`;
                const upstream = NodeHttps.request(
                  { host, port: 443, method: request.method, path, headers },
                  (upstreamResponse) => {
                    response.writeHead(
                      upstreamResponse.statusCode ?? 502,
                      upstreamResponse.headers,
                    );
                    upstreamResponse.pipe(response);
                    resume(Effect.succeed(upstreamResponse.statusCode ?? 502));
                  },
                );
                upstream.on("error", () => {
                  if (!response.headersSent) response.writeHead(502);
                  response.end();
                  resume(Effect.succeed(502));
                });
                request.pipe(upstream);
              }).pipe(
                Effect.flatMap((status) =>
                  // The record of what each agent did; the query string can carry data, so it is left out.
                  Effect.logInfo("integration-proxy.request", {
                    threadId: session.threadId,
                    role: session.role,
                    method: request.method,
                    host,
                    path: path.split("?")[0],
                    status,
                  }),
                ),
              ),
          }),
        ),
      ),
    );
  };

  const intercepted = NodeHttp.createServer(forward);

  const connect = (request: NodeHttp.IncomingMessage, socket: NodeStream.Duplex, head: Buffer) => {
    socket.on("error", () => socket.destroy());
    const credential = proxyCredential(request.headers["proxy-authorization"]);
    if (credential === undefined) {
      // git and curl only send proxy credentials once asked.
      refuse(socket, "407 Proxy Authentication Required", [
        'Proxy-Authenticate: Basic realm="polifenol"',
      ]);
      return;
    }
    const target = /^(.+):(\d+)$/.exec(request.url ?? "");
    if (!target) {
      refuse(socket, "400 Bad Request");
      return;
    }
    const host = target[1]!.replace(/^\[|\]$/g, "");
    const port = Number(target[2]);
    runFork(
      Effect.gen(function* () {
        const scope = yield* registry.resolve(credential);
        if (scope?.thread === undefined) {
          refuse(socket, "403 Forbidden");
          return;
        }
        const grant = grants.get(tokenKey(credential)) ?? { role: "writer" as const };
        const material =
          port === 443 &&
          INTERCEPTED_HOSTS.has(host) &&
          Option.isSome(yield* apps.token(grant.role, grant.repositories, grant.ci))
            ? yield* certificates
            : Option.none<Certificates>();
        if (Option.isNone(material)) {
          const upstream = NodeNet.connect(port, host, () => {
            socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
            upstream.write(head);
            upstream.pipe(socket);
            socket.pipe(upstream);
          });
          upstream.on("error", () => (socket.writable ? refuse(socket, "502 Bad Gateway") : null));
          socket.on("close", () => upstream.destroy());
          return;
        }
        socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        const secure = new NodeTls.TLSSocket(socket, {
          isServer: true,
          secureContext: material.value.context,
          ALPNProtocols: ["http/1.1"],
        });
        secure.on("error", () => secure.destroy());
        sessions.set(secure, { threadId: scope.thread.threadId, ...grant });
        intercepted.emit("connection", secure);
      }),
    );
  };

  const { port } = yield* Effect.acquireRelease(
    Effect.callback<{ readonly server: NodeHttp.Server; readonly port: number }>((resume) => {
      const server = NodeHttp.createServer((_request, response) => {
        response.writeHead(405).end();
      });
      server.on("connect", connect);
      // A port that cannot be opened leaves the proxy off; agent sessions then run unrouted.
      server.on("error", () => resume(Effect.succeed({ server, port: 0 })));
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        resume(
          Effect.succeed({
            server,
            port: typeof address === "object" && address ? address.port : 0,
          }),
        );
      });
    }),
    ({ server }) =>
      Effect.sync(() => {
        server.close();
        server.closeAllConnections();
        intercepted.closeAllConnections();
      }),
  );

  const connected = Effect.map(apps.list, (list) => list.some((app) => app.status === "connected"));

  const environmentFor = Effect.fn("EgressProxy.environmentFor")(function* (
    sessionToken: string,
    grant: GitHubGrant = { role: "writer" },
  ) {
    if (port === 0 || !(yield* connected)) return Option.none<Record<string, string>>();
    const material = yield* certificates;
    if (Option.isNone(material)) return Option.none<Record<string, string>>();
    grants.set(tokenKey(sessionToken), grant);
    const proxy = `http://agent:${sessionToken}@127.0.0.1:${port}`;
    const { bundlePath } = material.value;
    const identity = yield* apps.identity(grant.role);
    const local = [
      "localhost",
      "127.0.0.1",
      "::1",
      hostEnvironment.NO_PROXY ?? hostEnvironment.no_proxy,
    ]
      .filter(Boolean)
      .join(",");
    return Option.some({
      HTTPS_PROXY: proxy,
      https_proxy: proxy,
      NO_PROXY: local,
      no_proxy: local,
      NODE_USE_ENV_PROXY: "1",
      NODE_EXTRA_CA_CERTS: bundlePath,
      SSL_CERT_FILE: bundlePath,
      CURL_CA_BUNDLE: bundlePath,
      GIT_SSL_CAINFO: bundlePath,
      REQUESTS_CA_BUNDLE: bundlePath,
      // gh refuses to run signed out; the proxy replaces this with the app's token.
      GH_TOKEN: "polifenol-proxy",
      ...(Option.isSome(identity)
        ? {
            GIT_AUTHOR_NAME: identity.value.name,
            GIT_AUTHOR_EMAIL: identity.value.email,
            GIT_COMMITTER_NAME: identity.value.name,
            GIT_COMMITTER_EMAIL: identity.value.email,
          }
        : {}),
    });
  });

  return EgressProxy.of({
    environmentFor,
    active: Effect.gen(function* () {
      return port !== 0 && (yield* connected) && Option.isSome(yield* certificates);
    }),
  });
});

export const layer = Layer.effect(EgressProxy, make);
