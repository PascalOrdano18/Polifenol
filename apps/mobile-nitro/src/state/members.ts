import { createMemberEnvironmentAtoms } from "@t3tools/client-runtime/state/members";

import { connectionAtomRuntime } from "../connection/runtime.ts";

export const memberEnvironment = createMemberEnvironmentAtoms(connectionAtomRuntime);
