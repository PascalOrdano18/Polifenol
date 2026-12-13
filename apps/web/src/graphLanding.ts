import { isElectron } from "./env";

/**
 * Opens a fresh document on the agent graph instead of T3's index. Only the first load moves,
 * so the graph's way back to the main app, which falls back to "/", still reaches T3, and
 * Polifenol's `?polifenol=` launch intents keep their entry URL.
 */
export function landOnGraph() {
  const { pathname, search, hash } = window.location;
  // Bookmarks from the standalone prototype now open the connected graph.
  if (/^\/polifenol(?:\/index\.html|\/)?$/.test(pathname)) {
    const target = isElectron ? `/${search}#/graph` : `/graph${search}${hash}`;
    window.history.replaceState(window.history.state, "", target);
    return;
  }
  if (new URLSearchParams(search).has("polifenol")) return;
  if (isElectron) {
    if (hash === "" || hash === "#" || hash === "#/") {
      window.history.replaceState(window.history.state, "", `${pathname}${search}#/graph`);
    }
    return;
  }
  if (pathname === "/")
    window.history.replaceState(window.history.state, "", `/graph${search}${hash}`);
}
