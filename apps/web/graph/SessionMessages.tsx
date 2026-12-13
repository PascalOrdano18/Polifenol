import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import { useId } from "react";

import { useEnvironmentSettings, useUpdateEnvironmentSettings } from "../src/hooks/useSettings";
import { useServerConfigs } from "../src/state/entities";
import { serverEnvironment } from "../src/state/server";

/** Whether the chats open on a computer take messages from sessions on the graph's other ones. */
export function SessionMessagesSwitch({ computer }: { computer: EnvironmentId }) {
  const hint = useId();
  const supported =
    useServerConfigs().get(computer)?.environment.capabilities.factoryMessages === true;
  const allowed = useAtomValue(serverEnvironment.updateSettings.permissionAtom(computer));
  const enabled = useEnvironmentSettings(computer, (settings) => settings.factoryMessagesEnabled);
  const updateSettings = useUpdateEnvironmentSettings(computer);
  if (!supported) return null;
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <p className="font-medium">Let other sessions message these</p>
        <p id={hint} className="mt-0.5 text-xs leading-5 text-muted">
          Agents on the graph's other computers can write to the chats open here. A message starts
          work in the chat, with the chat's own permissions and account. While this is off, chats
          here can still ask others and get their answers.
        </p>
      </div>
      <button
        role="switch"
        type="button"
        aria-checked={enabled}
        aria-label="Let other sessions message these"
        aria-describedby={hint}
        className="group grid h-8 w-10 shrink-0 place-items-center rounded disabled:cursor-default disabled:opacity-50"
        disabled={!allowed}
        onClick={() => updateSettings({ factoryMessagesEnabled: !enabled })}
      >
        <span className="flex h-5 w-9 items-center rounded-full bg-muted/60 p-[3px] group-aria-checked:bg-accent">
          <span className="size-3.5 rounded-full bg-panel shadow-xs transition-transform group-aria-checked:translate-x-4 motion-reduce:transition-none" />
        </span>
      </button>
    </div>
  );
}
