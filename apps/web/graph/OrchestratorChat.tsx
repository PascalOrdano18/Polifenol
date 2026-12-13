import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ThreadId } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ArrowUpRight, MessageSquare, Plus, X } from "lucide-react";
import { useState } from "react";

import { Button } from "../src/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../src/components/ui/empty";
import WorkflowThreadPane from "../src/components/workflows/WorkflowThreadPane";
import { useQuietThreadShell } from "../src/state/entities";
import { buildThreadRouteParams } from "../src/threadRoutes";
import { useFactory } from "./context";
import { Identity } from "./Identity";
import { OrchestratorComposer } from "./OrchestratorComposer";
import { useOrchestrator } from "./useOrchestrator";

export function OrchestratorChat({
  visible,
  launcher,
  setOpen,
  add,
}: {
  visible: boolean;
  launcher: boolean;
  setOpen: (open: boolean) => void;
  add: () => void;
}) {
  const gt = useGT();
  const { environmentId, server, canEdit } = useFactory();
  const { agent, projectId, start } = useOrchestrator();
  const [selection, select] = useState<{ thread: ThreadId; startingFor?: string } | null>(null);
  const runs =
    agent?.runs.filter(
      (run) =>
        run.environment === server &&
        projectId !== undefined &&
        run.project === projectId &&
        run.thread !== undefined,
    ) ?? [];
  // Stay on the same conversation while other runs update. A start can beat the live snapshot.
  const current = runs.find((run) => run.thread === selection?.thread);
  const starting = selection?.startingFor !== undefined && selection.startingFor === agent?.id;
  const thread =
    current?.thread ??
    (starting
      ? selection.thread
      : runs.toSorted((a, b) => b.updated_at.localeCompare(a.updated_at))[0]?.thread);
  if (thread !== selection?.thread || (current && starting)) {
    select(thread ? { thread } : null);
  }
  const threadRef = thread ? scopeThreadRef(environmentId, thread) : null;
  const startingShell = useQuietThreadShell(starting ? threadRef : null);
  const name = agent?.name ?? "Orchestrator";
  return (
    <>
      {launcher && (
        <div className="absolute top-16 right-4">
          <Button
            size="sm"
            variant="outline"
            aria-label={gt`Open chat` + " · " + name}
            onClick={() => setOpen(true)}
          >
            <MessageSquare />
            <span className="hidden sm:inline">{name}</span>
          </Button>
        </div>
      )}
      <aside
        hidden={!visible}
        aria-label={name}
        className="orchestrator-chat absolute inset-y-0 right-0 z-20 flex w-[min(100%,440px)] shrink-0 flex-col overflow-hidden border-l border-line bg-panel lg:relative lg:w-[clamp(410px,32vw,540px)]"
      >
        <div className="flex h-[50px] shrink-0 items-center gap-2 border-b border-line px-3">
          <Identity
            node={{ kind: "agent", id: name, name, color: agent?.color ?? "var(--color-accent)" }}
            size={28}
          />
          <h2 className="mr-auto truncate font-semibold">{name}</h2>
          {threadRef && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={gt`Open on its own page`}
              render={
                <Link to="/$environmentId/$threadId" params={buildThreadRouteParams(threadRef)} />
              }
            >
              <ArrowUpRight />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={gt`Close`}
            onClick={() => setOpen(false)}
          >
            <X />
          </Button>
        </div>
        {threadRef ? (
          !visible ? null : starting && !startingShell ? (
            <p role="status" className="p-3 text-xs text-muted-foreground">
              {gt`Loading the thread…`}
            </p>
          ) : (
            <WorkflowThreadPane
              key={threadRef.threadId}
              viaEnvironmentId={environmentId}
              threadRef={threadRef}
            />
          )
        ) : (
          <>
            <div className="flex min-h-0 flex-1 overflow-y-auto">
              <Empty size="compact">
                <EmptyMedia variant="icon">
                  <MessageSquare />
                </EmptyMedia>
                <EmptyHeader>
                  <EmptyTitle>{agent ? <T>No messages yet</T> : gt`Not set up`}</EmptyTitle>
                  <EmptyDescription>
                    {!canEdit ? (
                      gt`Read-only`
                    ) : agent ? (
                      <T>Send a message to start the conversation.</T>
                    ) : null}
                  </EmptyDescription>
                </EmptyHeader>
                {!agent && canEdit && (
                  <Button onClick={add}>
                    <Plus /> {gt`Set up an agent`}
                  </Button>
                )}
              </Empty>
            </div>
            {agent && canEdit && (
              <OrchestratorComposer
                key={agent.id}
                visible={visible}
                agent={agent}
                start={start}
                opened={(thread) => select({ thread, startingFor: agent.id })}
              />
            )}
          </>
        )}
      </aside>
    </>
  );
}
