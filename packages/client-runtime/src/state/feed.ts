import { WS_METHODS } from "@t3tools/contracts";
import type { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

/** The feed of an environment: what its agents posted, and how a person answers a post. */
export function createFeedEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    live: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:feed:live",
      tag: WS_METHODS.feedSubscribe,
    }),
    answer: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:feed:answer",
      tag: WS_METHODS.feedAnswer,
    }),
  };
}
