import { WS_METHODS } from "@t3tools/contracts";
import type { Atom } from "effect/reactivity";

import {
  createAtomCommandScheduler,
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";
import type { EnvironmentRegistry } from "../connection/registry.ts";
import type * as Persistence from "../platform/persistence.ts";

/**
 * The service accounts an environment's agents act through. The state is pushed, because an app
 * is created and installed in a browser tab the client does not see.
 */
export function createIntegrationEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | Persistence.EnvironmentCacheStore | R, E>,
) {
  const scheduler = createAtomCommandScheduler();
  const concurrency = {
    mode: "serial" as const,
    key: ({ environmentId }: { readonly environmentId: string }) => environmentId,
  };
  return {
    state: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:integrations:state",
      tag: WS_METHODS.integrationsSubscribe,
    }),
    startGitHubApp: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:integrations:github-app:start",
      tag: WS_METHODS.integrationsStartGitHubApp,
      scheduler,
      concurrency,
    }),
    refreshGitHubApp: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:integrations:github-app:refresh",
      tag: WS_METHODS.integrationsRefreshGitHubApp,
      scheduler,
      concurrency,
    }),
    removeGitHubApp: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:integrations:github-app:remove",
      tag: WS_METHODS.integrationsRemoveGitHubApp,
      scheduler,
      concurrency,
    }),
    connectSlack: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:integrations:slack:connect",
      tag: WS_METHODS.integrationsConnectSlack,
      scheduler,
      concurrency,
    }),
    updateSlack: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:integrations:slack:update",
      tag: WS_METHODS.integrationsUpdateSlack,
      scheduler,
      concurrency,
    }),
    connectLinear: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:integrations:linear:connect",
      tag: WS_METHODS.integrationsConnectLinear,
      scheduler,
      concurrency,
    }),
    connectVercel: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:integrations:vercel:connect",
      tag: WS_METHODS.integrationsConnectVercel,
      scheduler,
      concurrency,
    }),
    connectEmail: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:integrations:email:connect",
      tag: WS_METHODS.integrationsConnectEmail,
      scheduler,
      concurrency,
    }),
    agents: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:agent-definitions:list",
      tag: WS_METHODS.agentDefinitionsSubscribe,
    }),
    saveAgent: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:agent-definitions:save",
      tag: WS_METHODS.agentDefinitionsSave,
      scheduler,
      concurrency,
    }),
    removeAgent: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:agent-definitions:remove",
      tag: WS_METHODS.agentDefinitionsRemove,
      scheduler,
      concurrency,
    }),
  };
}
