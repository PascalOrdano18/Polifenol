import { createFileRoute } from "@tanstack/react-router";

import { AgentIntegrationsSettingsPanel } from "../components/settings/AgentIntegrationsSettings";

export const Route = createFileRoute("/_chat/settings/agent-integrations")({
  component: AgentIntegrationsSettingsPanel,
});
