import { describe, expect, it } from "vite-plus/test";

import { editEntry, readFactory } from "./factoryYaml.ts";

const agents = `# Who works here.

# The one that writes code.
backend:
  name: Backend # shown on the graph
  owner: ana
  runs_on: main-server
  provider: codex
  model: "gpt-5"
  permissions: auto
  tools:
  # For pull requests only.
  - github.edit-api
  - github.merge

# Reads, never writes.
review:
  name: Review
  owner: ana
  runs_on: main-server
  provider: codex
  model: gpt-5
  permissions: approval-required

# Ask Ana before adding more.
`;
const backend = {
  name: "Backend",
  owner: "ana",
  runs_on: "main-server",
  provider: "codex",
  model: "gpt-5",
  permissions: "auto",
  tools: ["github.edit-api", "github.merge"],
};
const texts = {
  people: "ana: { name: Ana }\n",
  teams: "",
  environments: "main-server:\n  type: t3\n  main: true\n",
  services: `github:
  name: GitHub
  permissions:
    edit-api: { action: Edit, resource: api }
    merge: { action: Merge, resource: api }
`,
  agents,
  flows: "hand-over:\n  from: backend\n  to: review\n  type: handoff\n",
  layout: "",
};

describe("editEntry", () => {
  it.each([
    {
      name: "changes a field and keeps every comment and the other entries",
      edited: editEntry(agents, "backend", { ...backend, name: "API", tools: ["github.edit-api"] }),
      expected: agents
        .replace("name: Backend #", "name: API #")
        .replace(
          "  tools:\n  # For pull requests only.\n  - github.edit-api\n  - github.merge\n",
          "  tools:\n    # For pull requests only.\n    - github.edit-api\n",
        ),
    },
    {
      name: "adds an entry after what is there",
      edited: editEntry(agents, "docs", { name: "Docs", model: "4.1" }),
      expected: `${agents}\ndocs:\n  name: Docs\n  model: "4.1"\n`,
    },
    {
      name: "takes an entry out with the comment about it",
      edited: editEntry(agents, "review", null),
      expected: agents.replace(/# Reads, never writes\.[^]*?approval-required\n\n/, ""),
    },
    {
      name: "keeps the comment about the file when its first entry goes",
      edited: editEntry("# About the file.\na:\n  x: 1\nb:\n  x: 2\n", "a", null),
      expected: "# About the file.\nb:\n  x: 2\n",
    },
    {
      name: "edits a file written on one line",
      edited: editEntry("{ a: { x: 1 }, b: { x: 2 } }\n", "a", { x: 3 }),
      expected: "{ a: { x: 3 }, b: { x: 2 } }\n",
    },
    {
      name: "refuses to take away what another entry repeats",
      edited: editEntry("a: &shared\n  x: 1\nb: *shared\n", "a", null),
      expected: null,
    },
  ])("$name", ({ edited, expected }) => {
    expect(edited).toBe(expected);
  });
});

describe("readFactory", () => {
  it("reads files that hold together", () => {
    const { definitions, problems } = readFactory(texts);
    expect(problems).toEqual([]);
    expect(definitions.agents.backend).toEqual(backend);
  });

  it.each([
    {
      name: "a value that would otherwise grant the wrong permissions",
      change: { agents: agents.replace("permissions: auto", "permissions: atuo") },
      problem: { file: "agents.yaml", line: 10, message: /^backend > permissions: Expected "app/ },
    },
    {
      name: "a field nobody reads",
      change: { agents: agents.replace("  owner: ana", "  owner: ana\n  budget: 5") },
      problem: { file: "agents.yaml", line: 7, message: /^backend > budget: This is not a field/ },
    },
    {
      name: "a name that is in no other file",
      change: { people: "bo: { name: Bo }\n" },
      problem: { file: "agents.yaml", line: 6, message: /^backend > owner: ana is not in people/ },
    },
    {
      name: "a permission no service has",
      change: { services: texts.services.replace("merge:", "approve:") },
      problem: { file: "agents.yaml", line: 14, message: /github\.merge$/ },
    },
    {
      name: "an agent that does not say how much it may do",
      change: { agents: agents.replace("  permissions: auto\n", "") },
      problem: {
        file: "agents.yaml",
        line: 4,
        message: /^backend: .* t3 place needs permissions$/,
      },
    },
    {
      name: "a limit that would not hold on Vercel",
      change: {
        environments: `${texts.environments}factories: { type: vercel, owner: ana, vercel_team: a, vercel_project: b }\n`,
        agents: agents.replace("main-server", "factories\n  workflow: release"),
      },
      problem: { file: "agents.yaml", line: 9, message: /provider: This is only for t3 places$/ },
    },
    {
      name: "an id written twice",
      change: { teams: "a: { name: A }\na: { name: B }\n" },
      problem: { file: "teams.yaml", line: 2, message: /unique/ },
    },
  ])("reports $name with its line", ({ change, problem }) => {
    const { problems } = readFactory({ ...texts, ...change });
    expect(problems[0]).toEqual({ ...problem, message: expect.stringMatching(problem.message) });
  });
});
