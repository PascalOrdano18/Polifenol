import { useAtomValue } from "@effect/atom-react";
import type { ThreadId } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import { useRef, useState } from "react";

import { composerSubmissionIntentForKey } from "../src/composer-logic";
import { ComposerPrimaryActions } from "../src/components/chat/ComposerPrimaryActions";
import { ComposerPromptLengthValidation } from "../src/components/chat/ComposerPromptLengthValidation";
import { getComposerPromptLengthValidationMessage } from "../src/components/chat/composerSubmission";
import { ComposerSurface } from "../src/components/chat/ComposerSurface";
import { EMPTY_COMPOSER_CONTEXT_RECORDS } from "../src/components/composerContextPresentation";
import {
  type ComposerPromptEditorHandle,
  ComposerPromptEditorTiptap,
} from "../src/components/ComposerPromptEditorTiptap";
import { useEnvironmentSettings } from "../src/hooks/useSettings";
import { useSoftwareKeyboardOpen } from "../src/hooks/useSoftwareKeyboardOpen";
import { primaryServerKeybindingsAtom } from "../src/state/server";
import { useEnvironmentShellStatus } from "../src/state/shell";
import { useFactory } from "./context";
import type { Agent } from "./factory";
import type { useOrchestrator } from "./useOrchestrator";

function noop() {}

/** factory.start takes a text prompt and chooses the model from the agent's definition. */
export function OrchestratorComposer({
  visible,
  agent,
  start,
  opened,
}: {
  visible: boolean;
  agent: Agent;
  start: ReturnType<typeof useOrchestrator>["start"];
  opened: (thread: ThreadId) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const { environmentId, server, accountOf } = useFactory();
  const { sendShortcut, composerRichTextEnabled } = useEnvironmentSettings(environmentId);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const isSoftwareKeyboardOpen = useSoftwareKeyboardOpen();
  const live = useEnvironmentShellStatus(environmentId) === "live";
  const editorRef = useRef<ComposerPromptEditorHandle>(null);
  const [prompt, setPrompt] = useState("");
  const [cursor, setCursor] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const owner = accountOf(agent.entry.provider);
  const blocked =
    agent.entry.runs_on !== server
      ? gt`Unavailable environment`
      : owner
        ? gt`${{ name: owner.displayName }}'s account`
        : null;

  async function submit() {
    if (sending.current || !live || blocked || !visible) return;
    const text = (editorRef.current?.readSnapshot().value ?? prompt).trim();
    if (!text) return;
    const validation = getComposerPromptLengthValidationMessage(text, messages);
    if (validation) {
      setError(validation);
      return;
    }
    sending.current = true;
    setBusy(true);
    setError(null);
    const result = await start(text).catch((cause: unknown) => ({
      error: cause instanceof Error ? cause.message : gt`Something went wrong.`,
    }));
    if ("thread" in result) {
      opened(result.thread);
      return;
    }
    sending.current = false;
    setBusy(false);
    setError(result.error);
  }

  if (!visible) return null;
  return (
    <form
      className="shrink-0 px-3 pb-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <ComposerSurface.Shell>
        <ComposerSurface.Host>
          <div className="px-4 pt-4 pb-2">
            <ComposerPromptEditorTiptap
              editorRef={editorRef}
              ariaLabel={agent.name}
              placeholder={gt`Ask anything...`}
              value={prompt}
              cursor={cursor}
              contextRecords={EMPTY_COMPOSER_CONTEXT_RECORDS}
              richTextEnabled={composerRichTextEnabled}
              skills={[]}
              disabled={busy || blocked !== null}
              onChange={(text, nextCursor, _expanded, _adjacent, _ids, changed) => {
                setPrompt(text);
                setCursor(nextCursor);
                if (changed) setError(null);
              }}
              onCommandKeyDown={(_key, event) => {
                const intent = composerSubmissionIntentForKey({
                  event,
                  keybindings,
                  context: {},
                  isSoftwareKeyboardOpen,
                  isDraftThread: true,
                  sendShortcut,
                  prompt,
                });
                if (!intent) return false;
                void submit();
                return true;
              }}
              onPaste={noop}
            />
          </div>
          <ComposerPromptLengthValidation message={blocked ?? error} />
          <div className="flex items-center gap-2 pr-2 pb-2 pl-4">
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              {live ? agent.entry.model : gt`Environment disconnected`}
            </span>
            <ComposerPrimaryActions
              compact
              canOperateThread
              pendingAction={null}
              isRunning={false}
              canInterrupt={false}
              isSendBusy={busy}
              sendDisabledReason={blocked}
              isEnvironmentUnavailable={!live}
              isPreparingWorktree={false}
              hasSendableContent={Boolean(prompt.trim())}
              onPreviousPendingQuestion={noop}
              onInterrupt={noop}
            />
          </div>
        </ComposerSurface.Host>
      </ComposerSurface.Shell>
    </form>
  );
}
