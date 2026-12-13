import { useAtomValue } from "@effect/atom-react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { IntegrationVercel } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, ChevronRight, Plus } from "lucide-react";
import { useState } from "react";

import { integrationEnvironment } from "../src/state/integrations";
import { useEnvironmentQuery } from "../src/state/query";
import { useAtomCommand } from "../src/state/use-atom-command";
import { useFactory } from "./context";
import { newId } from "./factory";
import { control, Failure, Labeled, Note, Reference } from "./Form";
import { IntegrationIcon } from "./Identity";

/** From here on a list is quicker to search than to read. */
const LONG_LIST = 8;

function useVercel() {
  const { environmentId } = useFactory();
  const { data, error } = useEnvironmentQuery(
    integrationEnvironment.state({ environmentId, input: {} }),
  );
  return { vercel: data?.vercel ?? null, error };
}

/** Connects the server to a Vercel account, the same one that Settings → Integrations shows. */
export function VercelToken() {
  const { environmentId } = useFactory();
  const { vercel } = useVercel();
  const allowed = useAtomValue(integrationEnvironment.connectVercel.permissionAtom(environmentId));
  const connect = useAtomCommand(integrationEnvironment.connectVercel, { reportFailure: false });
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!allowed)
    return (
      <Note>
        This server isn't connected to Vercel yet. Someone who can change its settings has to do
        that.
      </Note>
    );
  async function submit() {
    setBusy(true);
    setError(null);
    const result = await connect({ environmentId, input: { token: token.trim() } });
    setBusy(false);
    if (result._tag === "Success") return setToken("");
    const failure = squashAtomCommandFailure(result);
    setError(failure instanceof Error ? failure.message : String(failure));
  }
  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div>
        <p className="font-medium">1. Create a token on Vercel</p>
        <p className="mt-1 mb-2 leading-5 text-muted">
          Choose the team your project is in as its scope.
        </p>
        <a
          className="chip w-fit text-xs"
          href={vercel?.createUrl}
          target="_blank"
          rel="noreferrer noopener"
        >
          Open Vercel <ArrowUpRight size={14} />
        </a>
      </div>
      <Labeled
        label="2. Paste it here"
        hint="It stays on the server, and is never in the graph's files."
      >
        <input
          className={control}
          type="password"
          autoComplete="off"
          spellCheck={false}
          required
          value={token}
          onChange={(event) => setToken(event.target.value)}
        />
      </Labeled>
      {error && <Failure>{error}</Failure>}
      <button className="primary disabled:opacity-50" disabled={busy || !token.trim()}>
        {busy ? "Connecting…" : "Connect"}
      </button>
    </form>
  );
}

function Projects({
  vercel: { account, projects },
  done,
}: {
  vercel: IntegrationVercel;
  done: (place: string) => void;
}) {
  const { graph, viewer, canEdit, save } = useFactory();
  const { environments } = graph.definitions;
  const [chosen, choose] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Members can arrive after this opens.
  const owner = chosen ?? viewer ?? "";
  const placeOf = (project: string) =>
    Object.keys(environments).find(
      (id) =>
        environments[id]!.vercel_team === account && environments[id]!.vercel_project === project,
    );
  const found = projects.filter((project) =>
    project.toLowerCase().includes(query.trim().toLowerCase()),
  );
  async function add(project: string) {
    const place = placeOf(project);
    if (place !== undefined) return done(place);
    const id = newId(project, environments);
    setAdding(project);
    setError(null);
    const after = {
      type: "vercel",
      name: project,
      vercel_team: account,
      vercel_project: project,
      owner,
    };
    const failure = await save(
      [{ kind: "environments", id, after }],
      "Connect the Vercel project " + project,
    );
    setAdding(null);
    if (failure === null) done(id);
    else setError(failure);
  }
  return (
    <div className="space-y-5">
      <Note>
        Each workflow of a project becomes an agent on the graph once it has run. Nothing changes on
        Vercel.
      </Note>
      <Labeled label="Owner of its agents">
        <Reference
          to="people"
          value={owner}
          optional={false}
          change={choose}
          label="Owner of its agents"
        />
      </Labeled>
      <div>
        <p className="mb-1.5 font-medium">Projects of {account}</p>
        {projects.length > LONG_LIST && (
          <input
            className={control + " mb-2"}
            type="search"
            aria-label="Search projects"
            placeholder="Search projects…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        )}
        <fieldset disabled={!canEdit || adding !== null || owner === ""}>
          {found.map((project) => (
            <button
              key={project}
              type="button"
              className="row disabled:opacity-60"
              onClick={() => void add(project)}
            >
              <IntegrationIcon name="Vercel" />
              <span className="min-w-0 flex-1 truncate">{project}</span>
              {placeOf(project) !== undefined ? (
                <span className="muted flex items-center gap-1 text-xs">
                  On the graph <ChevronRight size={14} />
                </span>
              ) : (
                <span className="flex items-center gap-1 text-xs font-semibold text-accent">
                  <Plus size={14} /> {adding === project ? "Connecting…" : "Connect"}
                </span>
              )}
            </button>
          ))}
        </fieldset>
        {found.length === 0 && (
          <p className="muted leading-5">
            {query ? `No project called “${query}”.` : "The connection reaches no projects."}
          </p>
        )}
      </div>
      {error && <Failure>{error}</Failure>}
      <p className="text-xs leading-5 text-muted">
        Is it in another team? Connect a token of that team in <SettingsLink />.
      </p>
    </div>
  );
}

export function SettingsLink() {
  return (
    <Link className="underline underline-offset-2 hover:text-ink" to="/settings/agent-integrations">
      Settings → Integrations
    </Link>
  );
}

/** From no connection to a project on the graph, starting wherever the server already is. */
export function ConnectVercel({ done }: { done: (place: string) => void }) {
  const { vercel, error } = useVercel();
  if (vercel === null)
    return error ? <Failure>{error}</Failure> : <p className="muted">Reading the connection…</p>;
  return vercel.status === "connected" ? <Projects vercel={vercel} done={done} /> : <VercelToken />;
}
