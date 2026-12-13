import type { LegendListRef } from "@legendapp/list/react";
import { EnvironmentId, MessageId } from "@t3tools/contracts";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ArrowRight, Check, Hand, Undo2 } from "lucide-react";
import { useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import {
  ComposerPromptEditorTiptap,
  type ComposerPromptEditorHandle,
} from "../src/components/ComposerPromptEditorTiptap";
import { EMPTY_COMPOSER_CONTEXT_RECORDS } from "../src/components/composerContextPresentation";
import { ComposerBannerStack } from "../src/components/chat/ComposerBannerStack";
import { ComposerPrimaryActions } from "../src/components/chat/ComposerPrimaryActions";
import {
  ComposerSurface,
  composerMainSurfaceClassName,
} from "../src/components/chat/ComposerSurface";
import { useStableCallback } from "../src/hooks/useStableCallback";
import { ScrollToEndButton } from "../src/components/chat/TimelineOverlays";
import type { TimelineViewport } from "../src/components/chat/timelineViewport";
import { useTimelineFollow } from "../src/components/chat/useTimelineFollow";
import { MessagesTimeline } from "../src/components/chat/MessagesTimeline";
import { ClaudeAI, OpenAI } from "../src/components/Icons";
import { Button } from "../src/components/ui/button";
import { TooltipProvider } from "../src/components/ui/tooltip";
import { AppAtomRegistryProvider } from "../src/rpc/atomRegistry";
import type { TimelineEntry } from "../src/session-logic";
import { conversationHistory } from "./conversation";
import { agents, nodeFor, type Agent } from "./factory";
import type { InspectorProps } from "./Inspector";

// T3's message links need a router. Keep demo threads out of the desktop session history.
const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });
const environment = EnvironmentId.make("polifenol");

function noop() {}

type ChatProps = { agent: Agent; historyRef: Ref<() => void> } & Pick<
  InspectorProps,
  | "viewer"
  | "playback"
  | "chats"
  | "draft"
  | "setDraft"
  | "send"
  | "decide"
  | "decisions"
  | "select"
  | "theme"
>;

function entry(
  id: string,
  role: "assistant" | "user",
  text: string,
  createdAt: string,
): TimelineEntry {
  return {
    id,
    kind: "message",
    createdAt,
    message: {
      id: MessageId.make(id),
      role,
      text,
      createdAt,
      updatedAt: createdAt,
      streaming: false,
      runId: null,
    },
  };
}

function Decision({ agent, viewer, decisions, decide, select }: ChatProps) {
  const gt = useGT();
  if (!agent.request) return null;
  const mine = agent.request.person === viewer;
  const answer = decisions[agent.name];
  const next =
    answer && agents.find((other) => other.request?.person === viewer && !decisions[other.name]);
  const status =
    answer === "Approved" ? gt({ context: "review decision" })`Approved` : gt`Changes requested`;
  const actions = answer ? (
    <>
      <Button type="button" variant="ghost" size="sm" onClick={() => decide(agent.name, null)}>
        <Undo2 /> {gt`Reopen`}
      </Button>
      {next && (
        <Button
          type="button"
          size="sm"
          onClick={() => select({ node: nodeFor(next.name) }, "Chat")}
        >
          {gt`Review next`} <ArrowRight />
        </Button>
      )}
    </>
  ) : (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => decide(agent.name, "Changes requested")}
      >
        {gt`Request changes`}
      </Button>
      <Button type="button" size="sm" onClick={() => decide(agent.name, "Approved")}>
        {gt`Approve`}
      </Button>
    </>
  );
  return (
    <ComposerBannerStack
      items={[
        {
          id: agent.name,
          icon: answer ? <Check className="size-4" /> : <Hand className="size-4" />,
          variant: answer ? "default" : "warning",
          title: answer
            ? status
            : mine
              ? agent.request.text
              : gt`Waiting for ${{ viewer: agent.request.person }}`,
          description: !mine && !answer ? agent.request.text : undefined,
          actions: mine ? actions : null,
        },
      ]}
    />
  );
}

function Conversation(props: ChatProps) {
  const { agent, viewer, chats, playback, draft, setDraft, send, theme } = props;
  const gt = useGT();
  const listRef = useRef<LegendListRef>(null);
  const editorRef = useRef<ComposerPromptEditorHandle>(null);
  const [cursor, setCursor] = useState(draft.length);
  const ModelIcon = agent.model.startsWith("Claude") ? ClaudeAI : OpenAI;
  const threadKey = `polifenol-${agent.name}`;
  const messages = chats[agent.name];
  const checks = gt`Checks passed`;
  const merged = gt`Merged`;
  const entries = useMemo(
    () =>
      conversationHistory(agent, viewer, messages ?? [], playback, { checks, merged }).map(
        ({ id, role, text, createdAt }) => entry(threadKey + "-" + id, role, text, createdAt),
      ),
    [agent, viewer, messages, playback, checks, merged, threadKey],
  );
  const follow = useTimelineFollow({
    legendListRef: listRef,
    composerTimelineInset: 0,
    routeThreadKey: threadKey,
    activeThreadKey: threadKey,
    isServerThread: false,
    serverProjection: null,
    threadStatus: "live",
    activeActivityRun: null,
    activeRunningTurnId: null,
    timelineEntries: entries,
    timelineAnchorMessageId: null,
    setTimelineAnchor: noop,
  });
  const viewportRef = useRef<TimelineViewport | null>(null);
  const attach = useStableCallback((viewport: TimelineViewport) => {
    viewportRef.current = viewport;
    const detach = follow.attachTimelineViewport(viewport);
    return () => {
      viewportRef.current = null;
      detach();
    };
  });
  useImperativeHandle(
    props.historyRef,
    () => () => {
      viewportRef.current?.navigate({ releasesFollow: true });
      void listRef.current?.scrollToIndex({ index: 0, animated: false });
    },
    [],
  );
  function submit() {
    const body = draft.trim();
    if (!body) return;
    send(agent.name, body);
    follow.scrollToEnd();
    setDraft("");
    setCursor(0);
    editorRef.current?.focus();
  }
  return (
    <>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <MessagesTimeline
          listRef={listRef}
          timelineEntries={entries}
          routeThreadKey={threadKey}
          activeThreadEnvironmentId={environment}
          isWorking={false}
          latestRun={null}
          turnDiffSummaries={[]}
          runs={[]}
          onOpenThread={noop}
          supportsConversationRollback={false}
          onRevertToTurnCount={noop}
          isRevertingCheckpoint={false}
          onImageExpand={noop}
          markdownCwd={undefined}
          workspaceRoot={undefined}
          resolvedTheme={theme}
          timestampFormat="locale"
          anchorMessageId={null}
          onAnchorReady={noop}
          onAnchorSizeChanged={noop}
          contentInsetEndAdjustment={0}
          emptyPlaceholderInset={0}
          liveFollowEnabled={follow.timelineLiveFollowEnabled}
          onIsAtEndChange={follow.onIsAtEndChangeStable}
          onViewportAttach={attach}
          onFooterGrow={follow.onTimelineFooterGrowStable}
        />
        {follow.showScrollToBottom && (
          <ScrollToEndButton
            summary={null}
            bottom={4}
            onScrollToEnd={() => follow.scrollToEnd(true)}
          />
        )}
      </div>
      <form
        className="shrink-0 px-3 pb-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <ComposerSurface.Shell>
          <ComposerSurface.Host>
            <Decision {...props} />
            <div data-chat-composer-main-surface="true" className={composerMainSurfaceClassName()}>
              <div data-chat-composer-body="true" className="relative px-4 pt-3.5 pb-2 sm:pt-4">
                <ComposerPromptEditorTiptap
                  editorRef={editorRef}
                  ariaLabel={gt`Message ${{ title: agent.name }}`}
                  placeholder={gt`Ask anything...`}
                  value={draft}
                  cursor={cursor}
                  contextRecords={EMPTY_COMPOSER_CONTEXT_RECORDS}
                  skills={[]}
                  disabled={false}
                  onChange={(value, position, _expanded, _mention, _ids, changed) => {
                    setCursor(position);
                    if (changed) setDraft(value);
                  }}
                  onCommandKeyDown={(key, event, inList) => {
                    if (
                      key !== "Enter" ||
                      inList ||
                      event.shiftKey ||
                      event.isComposing ||
                      !event.code
                    )
                      return false;
                    submit();
                    return true;
                  }}
                  onPaste={noop}
                />
              </div>
              <div
                data-chat-composer-footer="true"
                className="flex min-w-0 items-center justify-end gap-3 px-2 pb-2"
              >
                <span className="flex items-center gap-1.5 text-sm font-medium text-foreground/80">
                  <ModelIcon className="size-4" />
                  {agent.model}
                </span>
                <ComposerPrimaryActions
                  compact={false}
                  canOperateThread
                  pendingAction={null}
                  isRunning={false}
                  canInterrupt={false}
                  isSendBusy={false}
                  sendDisabledReason={null}
                  isEnvironmentUnavailable={false}
                  isPreparingWorktree={false}
                  hasSendableContent={!!draft.trim()}
                  onPreviousPendingQuestion={noop}
                  onInterrupt={noop}
                />
              </div>
            </div>
          </ComposerSurface.Host>
        </ComposerSurface.Shell>
      </form>
    </>
  );
}

export default function AgentChat(props: ChatProps) {
  return (
    <AppAtomRegistryProvider>
      <RouterContextProvider router={router}>
        <TooltipProvider>
          <Conversation {...props} />
        </TooltipProvider>
      </RouterContextProvider>
    </AppAtomRegistryProvider>
  );
}
