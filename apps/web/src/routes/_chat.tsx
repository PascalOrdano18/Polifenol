import { Outlet, createFileRoute, redirect, useLocation } from "@tanstack/react-router";

import { PolifenolHome } from "../components/PolifenolHome";
import { isAppModalPage } from "../components/sidebar/mainAppLocation";

function ChatRouteLayout() {
  const { authGateState } = Route.useRouteContext();
  const modalOpen = useLocation({ select: (location) => isAppModalPage(location.pathname) });
  // Settings and Usage open over the graph, which stays mounted beneath them.
  return (
    <>
      <PolifenolHome live={authGateState.status === "authenticated"} covered={modalOpen} />
      {modalOpen ? <Outlet /> : null}
    </>
  );
}

export const Route = createFileRoute("/_chat")({
  beforeLoad: async ({ context, location }) => {
    if (
      context.authGateState.status !== "authenticated" &&
      context.authGateState.status !== "hosted-static"
    ) {
      throw redirect({ to: "/pair", replace: true });
    }
    // The graph is the only main view: T3's thread, draft and list pages lead back to it.
    const { pathname } = location;
    if (
      pathname !== "/" &&
      (!isAppModalPage(pathname) || pathname.startsWith("/settings/archived"))
    ) {
      throw redirect({ to: "/", replace: true });
    }
  },
  component: ChatRouteLayout,
});
