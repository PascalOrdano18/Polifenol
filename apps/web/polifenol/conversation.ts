import { agentRuns, frameTime, type Playback } from "./activity";
import {
  connections,
  events,
  nodeFor,
  openPulls,
  pullRequests,
  team,
  type Agent,
  type Person,
  type PullRequest,
} from "./factory";

export type ChatMessage = { id: number; author: Person; body: string; time: string };
export type Chats = Record<string, ChatMessage[]>;

type Post = {
  id: string;
  role: "assistant" | "user";
  text: string;
  createdAt: string;
};

function fileChanges(pr: PullRequest) {
  return pr.files
    .map((file) => `\`${file.path}\` +${file.additions} −${file.deletions}`)
    .join("  \n");
}

export function conversationHistory(
  agent: Agent,
  viewer: Person,
  messages: ChatMessage[],
  playback: Playback,
  labels: { checks: string; merged: string },
): Post[] {
  const node = nodeFor(agent.name);
  const start = frameTime(playback, 0);
  const posts: Post[] = [];
  function post(id: string, text: string, time: number) {
    posts.push({ id, text, role: "assistant", createdAt: new Date(time).toISOString() });
  }

  for (const event of connections(node)) {
    const index = events.indexOf(event);
    post(
      "event-" + index,
      `**${event.from} → ${event.to}** · ${event.trigger}\n\n${event.message}`,
      start - (index + 1) * 60000,
    );
  }
  for (const pr of openPulls(node, pullRequests)) {
    post(
      "pr-" + pr.number,
      `**#${pr.number} · ${pr.title}**\n\n${pr.summary}\n\n${fileChanges(pr)}\n\n${pr.agents.join(" · ")}`,
      start - Number.parseInt(pr.opened, 10) * 60000,
    );
  }
  post("task", agent.task, start - 1000);

  for (const { start: opened, run } of agentRuns(agent.name, playback.tick)) {
    const { pr, writer, reviewer, age, merged } = run;
    const id = "run-" + pr.number;
    post(
      id,
      `**${pr.author} → ${writer}** · #${pr.number}\n\n${pr.title} · \`${pr.files[0]!.path}\``,
      frameTime(playback, opened),
    );
    if (age >= 5) {
      post(
        id + "-review",
        `**${writer} → ${reviewer}** · #${pr.number}\n\n\`${pr.files[1]!.path}\``,
        frameTime(playback, opened + 5),
      );
    }
    if (age >= 12) {
      post(
        id + "-checks",
        `**${reviewer} → ${pr.author}** · ${labels.checks} #${pr.number}\n\n${fileChanges(pr)}`,
        frameTime(playback, opened + 12),
      );
    }
    if (merged) {
      post(
        id + "-merge",
        `**${pr.author}** · ${labels.merged} #${pr.number}\n\n\`${pr.branch} → ${pr.base}\``,
        frameTime(playback, opened + age),
      );
    }
  }

  for (const message of messages) {
    posts.push({
      id: "message-" + message.id,
      role: "user",
      text:
        message.author === viewer
          ? message.body
          : `**${team[message.author].name}**\n\n${message.body}`,
      createdAt: message.time.includes("T") ? message.time : new Date(start).toISOString(),
    });
  }
  return posts.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
