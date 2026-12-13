import { createFileRoute } from "@tanstack/react-router";
import { OrganizationSettings } from "../components/settings/OrganizationSettings";

export const Route = createFileRoute("/_chat/settings/organization")({
  component: OrganizationSettings,
});
