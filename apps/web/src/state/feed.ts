import { createFeedEnvironmentAtoms } from "@t3tools/client-runtime/state/feed";

import { connectionAtomRuntime } from "../connection/runtime";

export const feedEnvironment = createFeedEnvironmentAtoms(connectionAtomRuntime);
