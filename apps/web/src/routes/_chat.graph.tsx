import { createFileRoute } from "@tanstack/react-router";

import { GraphPage } from "../../graph/GraphPage";

export const Route = createFileRoute("/_chat/graph")({ component: GraphPage });
