import { isElectron } from "./env";

export const newSessionUrl = "/?polifenol=new-session";
export const liveUrl = "/?polifenol=live";
export const graphUrl = isElectron ? "/#/graph" : "/graph";

// Capture the entry URL before the router replaces it with the draft or pairing route.
// Electron routes in the hash, so the launch intent lives in the document query on both clients.
const intent =
  typeof window !== "undefined" &&
  window.location.pathname === "/" &&
  new URLSearchParams(window.location.search).get("polifenol");
export const showLiveGraph = intent === "live";
export const fromPolifenol = showLiveGraph || intent === "new-session";
