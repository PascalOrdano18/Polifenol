export const newSessionUrl = "/?polifenol=new-session";
export const graphUrl = "/polifenol/index.html";

// Capture the entry URL before the router replaces it with the draft or pairing route.
// Electron routes in the hash, so the launch intent lives in the document query on both clients.
export const fromPolifenol =
  typeof window !== "undefined" &&
  window.location.pathname === "/" &&
  new URLSearchParams(window.location.search).get("polifenol") === "new-session";
