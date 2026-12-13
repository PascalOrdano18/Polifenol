import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import type { FactoryEditInput } from "@t3tools/contracts";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import * as FactoryFiles from "./FactoryFiles.ts";

const addAna: FactoryEditInput = {
  changes: [{ kind: "people", id: "ana", before: null, after: { name: "Ana Ruiz" } }],
  summary: "Add Ana Ruiz",
  person: "ana",
};

/** A T3 home inside a repository of something else, and the factory's folder in it. */
const setup = Effect.fn("setup")(function* (files: Readonly<Record<string, string>> = {}) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const vcs = yield* VcsProcess.VcsProcess;
  const home = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-factory-" });
  const config = Layer.fresh(ServerConfig.layerTest(home, home));
  const { factoryDir } = yield* Effect.provide(ServerConfig.ServerConfig, config);
  const git = (cwd: string, ...args: ReadonlyArray<string>) =>
    vcs
      .run({ operation: "test", command: "git", args, cwd })
      .pipe(Effect.map(({ stdout }) => stdout.trim()));
  yield* git(home, "init", "--quiet");
  yield* fileSystem.makeDirectory(factoryDir, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    yield* fileSystem.writeFileString(path.join(factoryDir, name), text);
  }
  const built = yield* Layer.build(
    FactoryFiles.layer.pipe(
      Layer.provide(config),
      Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({}))),
    ),
  );
  const service = Context.get(built, FactoryFiles.FactoryFiles);
  return {
    service,
    home,
    git: (...args: ReadonlyArray<string>) => git(factoryDir, ...args),
    at: (name: string) => path.join(factoryDir, name),
    read: (name: string) => fileSystem.readFileString(path.join(factoryDir, name)),
    fileSystem,
  };
});

const layer = VcsProcess.layer.pipe(Layer.provideMerge(NodeServices.layer));

// Git and the folder watch run in real time.
it.layer(layer, { excludeTestServices: true })("FactoryFiles", (it) => {
  it.effect("commits a change as the person, apart from what was written by hand", () =>
    Effect.gen(function* () {
      const { service, home, git, read, at, fileSystem } = yield* setup({
        "people.yaml": "# Ask first.\nbo:\n  name: Bo\n",
      });
      yield* fileSystem.writeFileString(at("notes.txt"), "mine");
      yield* service.edit(addAna);

      assert.strictEqual(
        yield* read("people.yaml"),
        "# Ask first.\nbo:\n  name: Bo\n\nana:\n  name: Ana Ruiz\n",
      );
      assert.strictEqual(
        yield* git("log", "--format=%an: %s"),
        "Ana Ruiz: Add Ana Ruiz\nT3 Code: Describe the files to editors\nT3 Code: Changes made outside the graph",
      );
      assert.strictEqual(yield* git("status", "--porcelain"), "?? notes.txt");
      // The repository around the T3 home gets no commits of ours.
      assert.strictEqual(
        yield* git("rev-parse", "--show-toplevel"),
        yield* fileSystem.realPath(at(".")),
      );
      assert.isTrue(yield* fileSystem.exists(`${home}/.git`));
    }),
  );

  it.effect("refuses a change to an entry somebody else changed first", () =>
    Effect.gen(function* () {
      const { service, read } = yield* setup({ "people.yaml": "ana:\n  name: Ana R.\n" });
      const error = yield* Effect.flip(
        service.edit({
          ...addAna,
          changes: [
            { kind: "people", id: "ana", before: { name: "Ana" }, after: { name: "Ana Ruiz" } },
          ],
        }),
      );
      assert.strictEqual(error._tag, "FactoryConflictError");
      assert.strictEqual(yield* read("people.yaml"), "ana:\n  name: Ana R.\n");
    }),
  );

  it.effect("leaves every file as it was when the change cannot be committed", () =>
    Effect.gen(function* () {
      const { service, git, at, read, fileSystem } = yield* setup({
        "people.yaml": "bo:\n  name: Bo\n",
      });
      yield* git("init", "--quiet");
      yield* git("add", "people.yaml");
      yield* git("-c", "user.name=Bo", "-c", "user.email=bo@localhost", "commit", "-m", "Start");
      // What a git command that is still running, or crashed, leaves behind.
      yield* fileSystem.writeFileString(at(".git/index.lock"), "");
      const error = yield* Effect.flip(
        service.edit({
          ...addAna,
          changes: [
            ...addAna.changes,
            { kind: "teams", id: "web", before: null, after: { name: "Web" } },
          ],
        }),
      );
      assert.strictEqual(error._tag, "FactoryWriteError");
      assert.strictEqual(yield* read("people.yaml"), "bo:\n  name: Bo\n");
      assert.isFalse(yield* fileSystem.exists(at("teams.yaml")));
      assert.deepStrictEqual((yield* service.current).definitions.people, { bo: { name: "Bo" } });
    }),
  );

  it.effect("keeps what a file said until its mistake is fixed, and follows edits by hand", () =>
    Effect.gen(function* () {
      const { service, at, fileSystem } = yield* setup({ "people.yaml": "bo:\n  name: Bo\n" });
      const until = (text: string, done: (state: FactoryFiles.FactoryFilesState) => boolean) =>
        service.changes.pipe(
          Stream.tap((state) =>
            done(state) ? Effect.void : fileSystem.writeFileString(at("people.yaml"), text),
          ),
          Stream.filter(done),
          Stream.runHead,
          Effect.flatMap(Effect.fromOption),
        );
      const broken = yield* until("bo:\n  nme: Bo\n", ({ problems }) => problems.length > 0);
      assert.deepStrictEqual(broken.definitions.people, { bo: { name: "Bo" } });
      const refused = yield* Effect.flip(service.edit(addAna));
      assert.strictEqual(refused._tag, "FactoryInvalidError");
      const fixed = yield* until("bo:\n  name: Bo B.\n", ({ problems }) => problems.length === 0);
      assert.deepStrictEqual(fixed.definitions.people, { bo: { name: "Bo B." } });
    }),
  );
});
