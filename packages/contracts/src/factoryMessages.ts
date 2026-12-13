// Messages between sessions on different computers of one factory. The server that keeps the
// factory holds each one until the computer it is for, which it cannot reach, asks for it.
import * as Schema from "effect/Schema";

import { EnvironmentId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { FactoryRunState } from "./factory.ts";
import { OrchestrationV2LinkedSender } from "./orchestrationV2.ts";

export const FACTORY_SESSIONS_ROUTE = "/api/links/factory/sessions";
export const FACTORY_MESSAGES_SEND_ROUTE = "/api/links/factory/messages/send";
export const FACTORY_MESSAGES_COLLECT_ROUTE = "/api/links/factory/messages/collect";

export const FACTORY_MESSAGE_MAX_LENGTH = 20_000;
export const FACTORY_SESSIONS_MAX = 50;
/** How many messages a computer is handed at once. */
export const FACTORY_MESSAGES_BATCH = 20;

const MessageId = TrimmedNonEmptyString.check(Schema.isMaxLength(100));
const MessageText = TrimmedNonEmptyString.check(Schema.isMaxLength(FACTORY_MESSAGE_MAX_LENGTH));

/** A chat of the factory that others can write to. */
export const FactorySession = Schema.Struct({
  environmentId: EnvironmentId,
  threadId: ThreadId,
  title: Schema.String,
  computer: Schema.String,
  project: Schema.optionalKey(Schema.String),
  agent: Schema.optionalKey(Schema.String),
  state: FactoryRunState,
  updatedAt: Schema.String,
  takesMessages: Schema.Boolean.annotate({
    description: "False: it only takes replies, to a session that it wrote to first.",
  }),
});
export type FactorySession = typeof FactorySession.Type;

export const FactorySessionsInput = Schema.Struct({
  environment_id: EnvironmentId,
  query: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(200))),
});
export type FactorySessionsInput = typeof FactorySessionsInput.Type;

export const FactorySessions = Schema.Struct({
  sessions: Schema.Array(FactorySession).check(Schema.isMaxLength(FACTORY_SESSIONS_MAX)),
  /** How many more matched than are listed. */
  omitted: Schema.Int,
  /** Computers whose sessions are not known now. */
  offline: Schema.Array(Schema.String),
});
export type FactorySessions = typeof FactorySessions.Type;

export const FactorySessionRef = Schema.Struct({
  environmentId: EnvironmentId,
  threadId: ThreadId,
});
export type FactorySessionRef = typeof FactorySessionRef.Type;

export const FactoryMessage = Schema.Struct({
  id: MessageId,
  from: OrchestrationV2LinkedSender,
  to: FactorySessionRef,
  text: MessageText,
});
export type FactoryMessage = typeof FactoryMessage.Type;

/** delivered: it is in the chat. sent: its computer is on and gets it next. held: until it is on. */
export const FactoryMessageDelivery = Schema.Literals(["delivered", "sent", "held"]);
export type FactoryMessageDelivery = typeof FactoryMessageDelivery.Type;
export const FactoryMessageSent = Schema.Struct({ delivery: FactoryMessageDelivery });

const FactoryMessageRefusal = Schema.Literals([
  "unknown_session",
  "not_accepting",
  "mailbox_full",
  "not_connected",
  "unattended",
  "server_unreachable",
  "failed",
]);

/** Why a message did not reach its session. */
export class FactoryMessageError extends Schema.TaggedError<FactoryMessageError>()(
  "FactoryMessageError",
  { reason: FactoryMessageRefusal, cause: Schema.optionalKey(Schema.Defect()) },
) {
  override get message(): string {
    switch (this.reason) {
      case "unknown_session":
        return "That session is not open on the agent graph.";
      case "not_accepting":
        return "That session's computer does not take messages from other sessions, only replies.";
      case "mailbox_full":
        return "Too many messages already wait for that session's computer.";
      case "not_connected":
        return "This computer is not on the agent graph of a server that knows that session.";
      case "unattended":
        return "The last messages here all came from other sessions. Ask the user before you send more: they can write in this chat to go on.";
      case "server_unreachable":
        return "The server that keeps the agent graph did not answer, or runs a version without messages between sessions.";
      case "failed":
        return "That session could not take the message.";
    }
  }
}
/** How a server answers when it does not take a message. */
export const FactoryMessageRefused = Schema.Struct({ error: FactoryMessageRefusal });

/** A message as its computer gets it. `returned`: one that a session there sent, and why it is back. */
export const FactoryMailItem = Schema.Struct({
  ...FactoryMessage.fields,
  kind: Schema.Literals(["message", "returned"]),
});
export type FactoryMailItem = typeof FactoryMailItem.Type;

export const FactoryMailOutcome = Schema.Struct({
  id: MessageId,
  refused: Schema.optionalKey(FactoryMessageRefusal),
});
export type FactoryMailOutcome = typeof FactoryMailOutcome.Type;

export const FactoryCollectInput = Schema.Struct({
  environment_id: EnvironmentId,
  /** What became of the ones handed over before. Until it says, they are handed over again. */
  outcomes: Schema.Array(FactoryMailOutcome).check(Schema.isMaxLength(FACTORY_MESSAGES_BATCH)),
});
export type FactoryCollectInput = typeof FactoryCollectInput.Type;
export const FactoryMail = Schema.Struct({ messages: Schema.Array(FactoryMailItem) });
