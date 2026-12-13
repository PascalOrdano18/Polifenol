import * as DocumentText from "../provider/DocumentText.ts";
// oxlint-disable effecttsgo/node-builtin-import -- seeds and reads attachment files synchronously to assert what intake stored
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  ChatAttachmentId,
  CommandId,
  GuestMessageId,
  MemberId,
  MessageId,
  OWNER_MEMBER_ID,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  RunId,
  RuntimeRequestId,
  ThreadId,
  type OrchestrationV2Command,
  type OrchestrationV2ServerCommand,
  type OrchestrationV2ThreadProjection,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import {
  createAttachmentId,
  createPendingAttachmentId,
  resolveAttachmentPath,
} from "../attachmentStore.ts";
import * as ServerConfig from "../config.ts";
import * as ServerSettings from "../serverSettings.ts";
import { OrchestratorDispatchError } from "./Orchestrator.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";
import * as ThreadMessageIntake from "./ThreadMessageIntake.ts";

const dispatchCommand = (
  command: OrchestrationV2Command,
  sender = { managesProviders: true, memberId: OWNER_MEMBER_ID },
) => ThreadMessageIntake.dispatchCommand(command, sender);

const layerIntakeTest = ServerConfig.layerTest(process.cwd(), {
  prefix: "t3-question-intake-",
}).pipe(
  Layer.provideMerge(DocumentText.layer.pipe(Layer.provideMerge(NodeServices.layer))),
  Layer.provideMerge(ServerSettings.layerTest()),
);

const layerFailingDispatchHandler =
  (captured: OrchestrationV2ServerCommand[]) => (command: OrchestrationV2ServerCommand) => {
    captured.push(command);
    return Effect.fail(
      new OrchestratorDispatchError({
        commandId: command.commandId,
        commandType: command.type,
        cause: "Stop after intake",
      }),
    );
  };

const noPendingRuntimeRequests: ThreadManagementService.ThreadManagementServiceShape["getThreadRecords"] =
  () =>
    Effect.succeed({ runtimeRequests: [] } as unknown as Effect.Success<
      ReturnType<ThreadManagementService.ThreadManagementServiceShape["getThreadRecords"]>
    >);

const layerFailingDispatch = (captured: OrchestrationV2ServerCommand[]) =>
  Layer.mock(ThreadManagementService.ThreadManagementService)({
    dispatch: layerFailingDispatchHandler(captured),
    getThreadRecords: noPendingRuntimeRequests,
  });

it.effect("claims question uploads and passes readable paths through the V2 request command", () =>
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    const id = ChatAttachmentId.make(createPendingAttachmentId()!);
    NodeFS.writeFileSync(
      NodePath.join(config.attachmentsDir, `${id}.png`),
      new Uint8Array([1, 2, 3]),
    );
    const captured: OrchestrationV2ServerCommand[] = [];
    yield* dispatchCommand({
      type: "runtime-request.respond",
      commandId: CommandId.make("answer-1"),
      threadId: ThreadId.make("thread-answer"),
      requestId: RuntimeRequestId.make("request-1"),
      answers: { q: ["Selected option"] },
      attachmentsByQuestionId: {
        q: [{ type: "image", id, name: "screen.png", mimeType: "image/png", sizeBytes: 3 }],
      },
    }).pipe(Effect.provide(layerFailingDispatch(captured)), Effect.result);
    expect(captured).toHaveLength(1);
    const command = captured[0]!;
    expect(command.type).toBe("runtime-request.respond");
    if (command.type !== "runtime-request.respond") return;
    const attachment = command.attachmentsByQuestionId?.q?.[0];
    expect(attachment).toBeDefined();
    const path = resolveAttachmentPath({
      attachmentsDir: config.attachmentsDir,
      attachment: attachment!,
    });
    expect(path).not.toBeNull();
    expect(NodeFS.readFileSync(path!)).toEqual(Buffer.from([1, 2, 3]));
    expect(command.answers?.q).toEqual([
      "Selected option",
      `Attached image "screen.png": ${JSON.stringify(path)}`,
    ]);
  }).pipe(Effect.provide(layerIntakeTest)),
);

it.effect("retains claimed copies when dispatch failure may have been accepted", () =>
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    const pendingId = ChatAttachmentId.make(createPendingAttachmentId()!);
    NodeFS.writeFileSync(
      NodePath.join(config.attachmentsDir, `${pendingId}.png`),
      new Uint8Array([1, 2, 3]),
    );
    const captured: OrchestrationV2ServerCommand[] = [];
    const result = yield* dispatchCommand({
      type: "runtime-request.respond",
      commandId: CommandId.make("answer-ambiguous"),
      threadId: ThreadId.make("thread-ambiguous"),
      requestId: RuntimeRequestId.make("request-ambiguous"),
      answers: { q: ["one"] },
      attachmentsByQuestionId: {
        q: [
          {
            type: "image",
            id: pendingId,
            name: "screen.png",
            mimeType: "image/png",
            sizeBytes: 3,
          },
        ],
      },
    }).pipe(Effect.provide(layerFailingDispatch(captured)), Effect.result);
    expect(result._tag).toBe("Failure");
    expect(captured).toHaveLength(1);
    const threadFiles = NodeFS.readdirSync(config.attachmentsDir).filter((entry) =>
      entry.startsWith("thread-ambiguous-"),
    );
    expect(threadFiles).toHaveLength(1);
    expect(NodeFS.existsSync(NodePath.join(config.attachmentsDir, `${pendingId}.png`))).toBe(true);
  }).pipe(Effect.provide(layerIntakeTest)),
);

it.effect("sends a guest message with the guest's files, never ones the client names", () =>
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    const guestFile = {
      type: "image" as const,
      id: ChatAttachmentId.make(createAttachmentId("thread-guest")!),
      name: "screen.png",
      mimeType: "image/png",
      sizeBytes: 3,
    };
    NodeFS.writeFileSync(
      NodePath.join(config.attachmentsDir, `${guestFile.id}.png`),
      new Uint8Array([1, 2, 3]),
    );
    const guestMessageId = GuestMessageId.make("guest-message:files");
    const captured: OrchestrationV2ServerCommand[] = [];
    let deletedAt: DateTime.Utc | null = null;
    const layerGuestShare = Layer.mock(ThreadManagementService.ThreadManagementService)({
      dispatch: layerFailingDispatchHandler(captured),
      getThreadRecords: () =>
        Effect.succeed({
          thread: {
            deletedAt,
            guestShare: {
              messages: [{ id: guestMessageId, status: "pending", attachments: [guestFile] }],
            },
          },
        } as unknown as OrchestrationV2ThreadProjection),
    });
    const send = dispatchCommand({
      type: "message.dispatch",
      commandId: CommandId.make("send-guest-message"),
      threadId: ThreadId.make("thread-guest"),
      messageId: MessageId.make("message-guest"),
      guestMessageId,
      text: "",
      attachments: [{ ...guestFile, id: ChatAttachmentId.make("thread-guest-owner-file") }],
      dispatchMode: { type: "queue_after_active" },
      createdBy: "user",
      creationSource: "web",
    }).pipe(Effect.provide(layerGuestShare), Effect.flip);
    yield* send;
    expect(captured).toMatchObject([{ type: "message.dispatch", attachments: [guestFile] }]);

    deletedAt = yield* DateTime.now;
    expect((yield* send)._tag).toBe("AttachmentClaimError");
    expect(captured).toHaveLength(1);
  }).pipe(Effect.provide(layerIntakeTest)),
);

it.effect("a queued /logout edit without provider management must keep an attachment", () =>
  Effect.gen(function* () {
    const threadId = ThreadId.make("thread-sign-out-edit");
    const image = {
      type: "image" as const,
      id: ChatAttachmentId.make(createAttachmentId(threadId)!),
      name: "shot.png",
      mimeType: "image/png",
      sizeBytes: 3,
    };
    const config = yield* ServerConfig.ServerConfig;
    NodeFS.writeFileSync(
      NodePath.join(config.attachmentsDir, `${image.id}.png`),
      new Uint8Array([1, 2, 3]),
    );
    const captured: OrchestrationV2ServerCommand[] = [];
    // The edit omits `attachments`, as an older client's does, so the queued ones stay.
    const edit = (run: string, managesProviders: boolean) =>
      dispatchCommand(
        {
          type: "queued-run.edit",
          commandId: CommandId.make(`edit-${run}-${managesProviders}`),
          threadId,
          runId: RunId.make(run),
          text: " /LOGOUT ",
        },
        { managesProviders, memberId: OWNER_MEMBER_ID },
      ).pipe(
        Effect.provide(
          Layer.mock(ThreadManagementService.ThreadManagementService)({
            dispatch: layerFailingDispatchHandler(captured),
            hasReceipt: (commandId) => Effect.succeed(commandId === "edit-replayed-false"),
            getThreadRecords: () =>
              Effect.succeed({
                runs: ["attached", "bare"].map((id) => ({
                  id: RunId.make(id),
                  status: "queued",
                  userMessageId: MessageId.make(id),
                })),
              } as never),
            getMessagesById: (_threadId, [id]) =>
              Effect.succeed(
                new Map([[id, { attachments: id === "attached" ? [image] : [] }]]) as never,
              ),
          }),
        ),
        Effect.flip,
      );

    expect((yield* edit("bare", false))._tag).toBe("EnvironmentAuthorizationError");
    expect((yield* edit("started", false))._tag).toBe("EnvironmentAuthorizationError");
    expect(captured).toEqual([]);
    yield* edit("attached", false);
    yield* edit("bare", true);
    // A retry of an accepted edit reaches its receipt after its run left the queue.
    yield* edit("replayed", false);
    // The kept files are pinned, so an edit racing this one cannot strip them afterwards.
    expect(captured).toMatchObject([
      { runId: "attached", attachments: [image] },
      { runId: "bare" },
      { runId: "replayed" },
    ]);
    expect(captured[1]).not.toHaveProperty("attachments");
    expect(captured[2]).not.toHaveProperty("attachments");
  }).pipe(Effect.provide(layerIntakeTest)),
);

it.effect("runs new work only on the sender's own instances, and a thread on its own", () => {
  const ana = MemberId.make("ana");
  const beto = MemberId.make("beto");
  const anaClaude = ProviderInstanceId.make("claude_ana");
  const betoClaude = ProviderInstanceId.make("claude_beto");
  const anaThread = ThreadId.make("thread-ana");
  const selection = (instanceId: ProviderInstanceId) => ({ instanceId, model: "claude-sonnet" });
  const captured: OrchestrationV2ServerCommand[] = [];
  const asBeto = (command: OrchestrationV2Command) =>
    dispatchCommand(command, { managesProviders: true, memberId: beto }).pipe(
      Effect.provide(
        Layer.mock(ThreadManagementService.ThreadManagementService)({
          dispatch: layerFailingDispatchHandler(captured),
          hasReceipt: () => Effect.succeed(false),
          getThreadRecords: () =>
            Effect.succeed({ thread: { modelSelection: selection(anaClaude) } } as never),
        }),
      ),
      Effect.flip,
    );
  const message = (id: string, instanceId?: ProviderInstanceId) =>
    ({
      type: "message.dispatch",
      commandId: CommandId.make(id),
      threadId: anaThread,
      messageId: MessageId.make(id),
      text: "hola",
      attachments: [],
      dispatchMode: { type: "queue_after_active" },
      createdBy: "user",
      creationSource: "web",
      ...(instanceId === undefined ? {} : { modelSelection: selection(instanceId) }),
    }) as const;
  return Effect.gen(function* () {
    // Even an admin may not start a thread on another member's account.
    expect(
      yield* asBeto({
        type: "thread.create",
        commandId: CommandId.make("create-on-ana"),
        threadId: ThreadId.make("thread-beto"),
        projectId: ProjectId.make("project"),
        title: "Beto",
        modelSelection: selection(anaClaude),
        runtimeMode: "full-access",
        interactionMode: "default",
        branch: null,
        worktreePath: null,
        createdBy: "user",
        creationSource: "web",
      }),
    ).toMatchObject({ _tag: "EnvironmentAuthorizationError" });
    expect(
      yield* asBeto({
        type: "thread.model-selection.set",
        commandId: CommandId.make("switch-to-default"),
        threadId: anaThread,
        modelSelection: selection(ProviderInstanceId.make("claudeAgent")),
      }),
    ).toMatchObject({ _tag: "EnvironmentAuthorizationError" });
    expect(captured).toEqual([]);

    // Writing in Ana's thread keeps running on Ana's instance, named or not.
    yield* asBeto(message("on-thread-instance", anaClaude));
    yield* asBeto(message("no-selection"));
    yield* asBeto(message("on-own-instance", betoClaude));
    expect(
      captured.map((command) =>
        command.type === "message.dispatch" ? command.modelSelection?.instanceId : command.type,
      ),
    ).toEqual([anaClaude, undefined, betoClaude]);
  }).pipe(
    Effect.provide(
      ServerConfig.layerTest(process.cwd(), { prefix: "t3-intake-owner-" }).pipe(
        Layer.provideMerge(DocumentText.layer.pipe(Layer.provideMerge(NodeServices.layer))),
        Layer.provideMerge(
          ServerSettings.layerTest({
            providerInstances: {
              [anaClaude]: { driver: ProviderDriverKind.make("claudeAgent"), ownerMemberId: ana },
              [betoClaude]: { driver: ProviderDriverKind.make("claudeAgent"), ownerMemberId: beto },
            },
          }),
        ),
      ),
    ),
  );
});
