import { WS_METHODS } from "@t3tools/contracts";
import type { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createAtomCommandScheduler,
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

/** The agent factory of an environment: what its files say, what its agents do, and how to change both. */
export function createFactoryEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  const commandScheduler = createAtomCommandScheduler();
  return {
    live: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:factory:live",
      tag: WS_METHODS.factorySubscribe,
    }),
    // In order, so a second change to an entry is compared with the first one's result.
    edit: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:factory:edit",
      tag: WS_METHODS.factoryEdit,
      scheduler: commandScheduler,
      concurrency: { mode: "serial", key: ({ environmentId }) => environmentId },
    }),
    start: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:factory:start",
      tag: WS_METHODS.factoryStart,
    }),
  };
}
