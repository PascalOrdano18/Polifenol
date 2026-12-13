// Claude Code sessions people run in their own terminals, outside T3 Code.
import {
  ClaudeSettings,
  type FactoryReportedRun,
  type FactoryRunState,
  ProviderInstanceId,
} from "@t3tools/contracts";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as ProcessRunner from "../processRunner.ts";
import * as NativeTelemetryClient from "../resourceTelemetry/NativeTelemetryClient.ts";
import * as ServerSettings from "../serverSettings.ts";

const CLAUDE = ProviderInstanceId.make("claudeAgent");
const TIMEOUT = Duration.seconds(10);

const ClaudeSession = Schema.Struct({
  sessionId: Schema.NonEmptyString,
  cwd: Schema.String,
  startedAt: Schema.Finite,
  pid: Schema.optional(Schema.Int),
  name: Schema.optional(Schema.String),
  /** What a session in a terminal is doing. */
  status: Schema.optional(Schema.String),
  /** What a background session is doing. */
  state: Schema.optional(Schema.String),
});
const decodeClaudeSettings = Schema.decodeUnknownOption(ClaudeSettings);
const decodeSessions = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Array(Schema.Unknown)),
);
const decodeSession = Schema.decodeUnknownOption(ClaudeSession);

const stateOf = ({ status, state }: typeof ClaudeSession.Type): FactoryRunState => {
  if (state === "blocked" || status === "waiting") return "needs_you";
  if (state === "failed") return "failed";
  return status === "busy" || state === "working" ? "running" : "idle";
};

/** A session this version cannot read is left out, so one change there does not hide the rest. */
const runOf = (value: unknown): ReadonlyArray<{ pid?: number; run: FactoryReportedRun }> => {
  const session = decodeSession(value);
  if (Option.isNone(session)) return [];
  const { sessionId, cwd, startedAt, name, pid } = session.value;
  const started = DateTime.make(startedAt);
  if (Option.isNone(started)) return [];
  const folder = cwd.split(/[\\/]/u).findLast((part) => part !== "") ?? cwd;
  return [
    {
      ...(pid === undefined ? {} : { pid }),
      run: {
        id: sessionId,
        project_title: folder,
        provider: CLAUDE,
        title: name === undefined || name.trim() === "" ? folder : name,
        state: stateOf(session.value),
        updated_at: DateTime.formatIso(started.value),
      },
    },
  ];
};

type Parents = ReadonlyMap<number, number>;

const isUnder = (ancestor: number, pid: number, parents: Parents) => {
  let current: number | undefined = pid;
  // Bounded by the table size, in case a reused pid makes the chain loop.
  for (let step = 0; current !== undefined && step <= parents.size; step++) {
    if (current === ancestor) return true;
    current = parents.get(current);
  }
  return false;
};

/**
 * Lists what Claude Code runs on this computer. Claude lists every session, so the ones under
 * this server's own process are left out: its chats are reported as chats, and its short calls,
 * such as naming one, are nobody's work.
 */
export const make = Effect.gen(function* () {
  const settings = yield* ServerSettings.ServerSettingsService;
  const processes = yield* ProcessRunner.ProcessRunner;
  const monitor = yield* NativeTelemetryClient.NativeTelemetryClient;
  const homeDirectory = yield* HostProcess.HomeDirectory;

  const parents = monitor.processTable.pipe(
    Effect.map((table): Parents => new Map(table.map(({ pid, ppid }) => [pid, ppid]))),
    Effect.catch(() =>
      processes.run({ command: "ps", args: ["-A", "-o", "pid=,ppid="], timeout: TIMEOUT }).pipe(
        Effect.map(
          ({ stdout }): Parents =>
            new Map(
              stdout.split("\n").flatMap((line) => {
                const [pid, ppid] = line.trim().split(/\s+/u).map(Number);
                return pid && ppid ? [[pid, ppid] as const] : [];
              }),
            ),
        ),
      ),
    ),
    Effect.orElseSucceed((): Parents => new Map()),
  );

  return Effect.gen(function* () {
    const { providerInstances } = yield* settings.getSettings;
    const binary = Option.match(decodeClaudeSettings(providerInstances[CLAUDE]?.config ?? {}), {
      onNone: () => "claude",
      onSome: ({ binaryPath }) => binaryPath,
    });
    const { code, stdout } = yield* processes.run({
      command: expandHomePath(binary, homeDirectory),
      args: ["agents", "--json"],
      timeout: TIMEOUT,
    });
    if (code !== 0) return [];
    const found = Option.getOrElse(decodeSessions(stdout), () => []).flatMap(runOf);
    if (found.length === 0) return [];
    const known = yield* parents;
    // A session whose process is missing from the table ended in between.
    const isGone = (pid: number) => known.size > 0 && !known.has(pid);
    return found.flatMap(({ pid, run }) =>
      pid !== undefined && (isGone(pid) || isUnder(process.pid, pid, known)) ? [] : [run],
    );
  }).pipe(
    // Claude Code is not installed, or is too old to say.
    Effect.orElseSucceed((): ReadonlyArray<FactoryReportedRun> => []),
  );
});
