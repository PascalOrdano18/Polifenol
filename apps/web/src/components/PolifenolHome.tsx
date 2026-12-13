import { lazy, Suspense, useEffect } from "react";

import { pauseAppShortcuts } from "../shortcuts/dispatcher";

const PolifenolGraph = lazy(() => import("../../polifenol/main"));

/**
 * The app's home page: the Polifenol agent graph. It stays mounted under Settings so the graph
 * keeps its place, and only listens for its own keys while nothing covers it.
 */
export function PolifenolHome({
  live,
  covered,
}: {
  readonly live: boolean;
  readonly covered: boolean;
}) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the shortcut dispatcher is a module-level window listener
  useEffect(() => (covered ? undefined : pauseAppShortcuts()), [covered]);
  return (
    // Scopes the graph's stylesheet; see vite/polifenolScope.ts.
    <div data-polifenol="" className="min-w-0 flex-1">
      <Suspense fallback={null}>
        <PolifenolGraph live={live} />
      </Suspense>
    </div>
  );
}
