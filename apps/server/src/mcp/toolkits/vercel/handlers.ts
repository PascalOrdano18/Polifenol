import * as Effect from "effect/Effect";

import * as VercelApp from "../../../integrations/VercelApp.ts";
import { agentOf, serviceFailure } from "../../agentCaller.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { VercelToolkit } from "./tools.ts";

const DEFAULT_LIMIT = 10;

/** What the calling agent may do on Vercel, or undefined for a thread that is no agent's. */
const access = Effect.map(agentOf, (agent) =>
  agent === undefined ? undefined : (agent.vercel ?? []),
);

export const layer = McpToolAccess.toLayer(VercelToolkit, {
  vercel_deployments: McpToolAccess.reads(({ project, limit }) =>
    Effect.gen(function* () {
      const vercel = yield* VercelApp.VercelApp;
      const deployments = yield* vercel
        .deployments({ project, limit: limit ?? DEFAULT_LIMIT }, yield* access)
        .pipe(Effect.mapError(serviceFailure));
      return { deployments };
    }),
  ),
  vercel_deployment: McpToolAccess.reads(({ deployment, logs }) =>
    Effect.gen(function* () {
      const vercel = yield* VercelApp.VercelApp;
      return yield* vercel
        .deployment({ deployment, logs: logs === true }, yield* access)
        .pipe(Effect.mapError(serviceFailure));
    }),
  ),
  vercel_release: McpToolAccess.writes((input) =>
    Effect.gen(function* () {
      const vercel = yield* VercelApp.VercelApp;
      return yield* vercel.release(input, yield* access).pipe(Effect.mapError(serviceFailure));
    }),
  ),
});
