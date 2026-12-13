import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ArrowUp } from "lucide-react";
import { useState } from "react";

import { m } from "../src/i18n/messages";
import { useStartSession } from "./data/session";

/** Starts a T3 thread from the graph's New session button without leaving the graph. */
export function NewSession() {
  const gt = useGT();
  const navigate = useNavigate();
  const { projects, start } = useStartSession();
  const [projectKey, setProjectKey] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("");
  const [status, setStatus] = useState<
    | { kind: "idle" }
    | { kind: "starting" }
    | { kind: "started"; title: string }
    | { kind: "error"; message: string }
  >({ kind: "idle" });
  const keyOf = (project: (typeof projects)[number]) => project.environmentId + "/" + project.id;
  const project = projects.find((candidate) => keyOf(candidate) === projectKey) ?? projects[0];

  if (project === undefined) {
    return (
      <div className="menu right-0 w-64 p-3" role="status">
        <p>{gt`Add a project to start a session in it.`}</p>
        <button
          className="chip mt-3 w-full text-xs"
          onClick={() => void navigate({ to: "/settings/projects" })}
        >
          {gt`Open projects`}
        </button>
      </div>
    );
  }

  return (
    <form
      className="menu right-0 w-80 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        const text = prompt.trim();
        if (!text || status.kind === "starting") return;
        setStatus({ kind: "starting" });
        start(project, text)
          .then((threadId) => {
            if (threadId === null) {
              setStatus({ kind: "error", message: gt`No provider is ready to run a session.` });
              return;
            }
            setPrompt("");
            setStatus({ kind: "started", title: text });
          })
          .catch((error: unknown) =>
            setStatus({ kind: "error", message: thrownErrorMessage(error, m) ?? String(error) }),
          );
      }}
    >
      {projects.length > 1 ? (
        <select
          className="mb-2 w-full rounded-lg border border-line bg-panel px-2 py-1.5 text-ink"
          aria-label={gt`Project`}
          value={keyOf(project)}
          onChange={(event) => setProjectKey(event.target.value)}
        >
          {projects.map((candidate) => (
            <option key={keyOf(candidate)} value={keyOf(candidate)}>
              {candidate.title}
            </option>
          ))}
        </select>
      ) : (
        <p className="muted mb-2 truncate text-xs">{project.title}</p>
      )}
      <textarea
        autoFocus
        className="block max-h-[30dvh] min-h-16 w-full resize-none rounded-lg border border-line bg-canvas p-2 outline-none [field-sizing:content] placeholder:text-muted focus:border-accent"
        rows={3}
        value={prompt}
        onChange={(event) => setPrompt(event.target.value)}
        aria-label={gt`What should the agent do?`}
        placeholder={gt`What should the agent do?`}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
      />
      <div className="mt-2 flex items-center gap-2">
        <span role="status" className="muted mr-auto min-w-0 truncate text-xs">
          {status.kind === "starting"
            ? gt`Starting…`
            : status.kind === "started"
              ? gt`Started: ${{ title: status.title }}`
              : status.kind === "error"
                ? status.message
                : null}
        </span>
        <button
          aria-label={gt`Start session`}
          disabled={!prompt.trim() || status.kind === "starting"}
          className="primary size-8 p-0 disabled:cursor-default disabled:bg-hover disabled:text-muted"
        >
          <ArrowUp size={17} />
        </button>
      </div>
    </form>
  );
}
