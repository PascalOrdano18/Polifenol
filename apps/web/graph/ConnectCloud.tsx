import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { type EnvironmentId, resolveEnvironmentMachineKind } from "@t3tools/contracts";
import { getComputerCodeFromUrl, getPairingTokenFromUrl } from "@t3tools/shared/remote";
import { parseUrl } from "@t3tools/shared/url";
import * as Result from "effect/Result";
import { Cloud, Monitor } from "lucide-react";
import { useState } from "react";

import { connectPairing } from "../src/connection/onboarding";
import { useEnvironmentSettings, useUpdateEnvironmentSettings } from "../src/hooks/useSettings";
import { useServerConfigs } from "../src/state/entities";
import { useEnvironments } from "../src/state/environments";
import { mintPairingCodeOn } from "../src/state/peerPairingCode";
import { peerLinkEnvironment } from "../src/state/peerLinks";
import { useEnvironmentQuery } from "../src/state/query";
import { useAtomCommand } from "../src/state/use-atom-command";
import { control, Failure, Labeled, Note } from "./Form";
import { SessionMessagesSwitch } from "./SessionMessages";

type Server = { id: EnvironmentId; label: string };

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Puts this computer, and the chats open on it, on the graph of a server its owner signs in to. */
export function ConnectCloud({
  computer,
  servers,
  done,
}: {
  computer: EnvironmentId;
  /** The servers with a graph that this app is signed in to, this computer's own left out. */
  servers: Server[];
  done: (server: EnvironmentId) => void;
}) {
  const sharedWith = useEnvironmentSettings(computer, (settings) => settings.factoryReportsTo);
  const updateSettings = useUpdateEnvironmentSettings(computer);
  const { environments } = useEnvironments();
  const configs = useServerConfigs();
  const links = useEnvironmentQuery(
    peerLinkEnvironment.list({ environmentId: computer, input: {} }),
  );
  const allowed = useAtomValue(peerLinkEnvironment.link.permissionAtom(computer));
  const link = useAtomCommand(peerLinkEnvironment.link, { reportFailure: false });
  const pair = useAtomCommand(connectPairing, { reportFailure: false });
  const [invite, setInvite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!allowed) return <Note>Only someone who manages this computer's app can connect it.</Note>;

  /** Gives back what went wrong, or null. */
  async function share(server: EnvironmentId, url: string, code: string) {
    const linked = await link({
      environmentId: computer,
      input: { url, pairingCode: code, access: "read-only", expectedEnvironmentId: server },
    });
    if (linked._tag === "Failure") return describe(squashAtomCommandFailure(linked));
    updateSettings({ factoryReportsTo: server });
    done(server);
    return null;
  }

  async function join() {
    const url = parseUrl(invite.trim());
    if (url === null || getPairingTokenFromUrl(url) === null)
      return "That isn't an invite link. It starts with https:// and has a code at the end.";
    const signedIn = await pair({ pairingUrl: url.toString() });
    if (signedIn._tag === "Failure") return describe(squashAtomCommandFailure(signedIn));
    setInvite("");
    const code = getComputerCodeFromUrl(url);
    // An admin's own link has no code for the computer, and is listed below once it connects.
    return code === null ? null : share(signedIn.value, url.origin, code);
  }

  async function shareWith({ id }: Server) {
    const known = links.data?.links.find(({ environmentId }) => environmentId === id);
    if (known?.status === "reachable") {
      updateSettings({ factoryReportsTo: id });
      done(id);
      return null;
    }
    const url = environments.find(({ environmentId }) => environmentId === id)?.displayUrl;
    if (!url) return "This app doesn't know that server's address. Paste an invite link instead.";
    const code = await mintPairingCodeOn(id, "read-only");
    return Result.isFailure(code)
      ? "You can't add computers there yourself. Ask an admin for an invite link, and paste it above."
      : share(id, url, code.success);
  }

  async function run(action: () => Promise<string | null>) {
    setBusy(true);
    setError(null);
    setError(await action());
    setBusy(false);
  }

  const shared = links.data?.links.find(({ environmentId }) => environmentId === sharedWith);
  const others = servers.filter(({ id }) => id !== sharedWith);
  return (
    <div className="space-y-5">
      {sharedWith !== null && (
        <div className="rounded-lg border border-line p-3 leading-5">
          <p className="flex items-center gap-2 font-medium">
            <Monitor size={15} className="text-accent" />
            <span className="min-w-0 wrap-anywhere">
              This computer is on {shared?.label ?? "another server"}
            </span>
          </p>
          <p className="mt-1 text-muted">
            Everyone there sees the chats open here: title, project, model and state. What is in
            them stays here, except what your agents write to sessions there.
          </p>
          <div className="mt-3 border-t border-line pt-3">
            <SessionMessagesSwitch computer={computer} />
          </div>
          {shared?.lastError && (
            <div className="mt-3">
              <Failure>{shared.lastError}</Failure>
            </div>
          )}
          <div className="mt-3 flex gap-2">
            {servers.some(({ id }) => id === sharedWith) && (
              <button className="primary" onClick={() => done(sharedWith)}>
                Open its graph
              </button>
            )}
            <button className="chip" onClick={() => updateSettings({ factoryReportsTo: null })}>
              Stop showing
            </button>
          </div>
        </div>
      )}
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void run(join);
        }}
      >
        {sharedWith === null && (
          <Note>
            Connect your team's cloud server. This computer and the chats open in T3 Code appear on
            its graph, and you can run new sessions there.
          </Note>
        )}
        <Labeled
          label={sharedWith === null ? "Invite link" : "Move to another server"}
          hint="Paste it here instead of opening it: it works once."
        >
          <input
            className={control}
            type="password"
            autoComplete="off"
            spellCheck={false}
            required
            placeholder="https://…/pair#token=…"
            value={invite}
            onChange={(event) => setInvite(event.target.value)}
          />
        </Labeled>
        <button className="primary disabled:opacity-50" disabled={busy || !invite.trim()}>
          {busy ? "Connecting…" : "Connect"}
        </button>
      </form>
      {error && <Failure>{error}</Failure>}
      {others.length > 0 && (
        <div>
          <p className="mb-1.5 font-medium">Servers you're signed in to</p>
          {others.map((server) => (
            <button
              key={server.id}
              className="row disabled:opacity-60"
              disabled={busy}
              onClick={() => void run(() => shareWith(server))}
            >
              {resolveEnvironmentMachineKind(configs.get(server.id) ?? null) === "cloud" ? (
                <Cloud size={15} className="shrink-0" />
              ) : (
                <Monitor size={15} className="shrink-0" />
              )}
              <span className="min-w-0 flex-1 truncate">{server.label}</span>
              <span className="text-xs font-semibold text-accent">Show this computer</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
