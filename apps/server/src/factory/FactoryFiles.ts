// The folder of YAML files behind the agent graph. It can change while the server runs, by hand
// or through `edit`. Files that do not hold together are reported, and what they said before
// stays in use.
import {
  EMPTY_FACTORY,
  FACTORY_KINDS,
  FactoryConflictError,
  type FactoryDefinitions,
  type FactoryEditError,
  type FactoryEditInput,
  factoryFileName,
  FactoryInvalidError,
  type FactoryKind,
  type FactoryProblem,
  FactoryWriteError,
} from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";

import * as ServerConfig from "../config.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import { watchDirectoryPath } from "../watchDirectoryReplacements.ts";
import {
  editEntry,
  editorLine,
  editorSchema,
  editorSchemaPath,
  type FactoryTexts,
  readFactory,
} from "./factoryYaml.ts";

/** A folder in place of the one in the T3 home, such as one in a repository of the company's. */
const directoryOverride = Config.String("T3CODE_FACTORY").pipe(Config.option);

// An editor saves in several writes, and a save from here is followed by its own file event.
const RELOAD_SETTLE = "300 millis";
const EDITOR_SCHEMAS = "Describe the files to editors";
const OUTSIDE_EDITS = "Changes made outside the graph";
const SERVER_IDENTITY = { name: "T3 Code", email: "t3code@users.noreply.github.com" };

export interface FactoryFilesState {
  readonly directory: string;
  /** The last version that held together. */
  readonly definitions: FactoryDefinitions;
  /** Why the files as they are now were not taken. */
  readonly problems: ReadonlyArray<FactoryProblem>;
}

export class FactoryFiles extends Context.Service<
  FactoryFiles,
  {
    readonly current: Effect.Effect<FactoryFilesState>;
    /** The state now, then each time it changes. */
    readonly changes: Stream.Stream<FactoryFilesState>;
    /**
     * Make the changes together, if nobody else changed the same entries, and commit them under
     * the author's name, or the server's without one.
     */
    readonly edit: (
      input: FactoryEditInput,
      author?: string,
    ) => Effect.Effect<void, FactoryEditError>;
  }
>()("t3/factory/FactoryFiles") {}

const make = Effect.gen(function* () {
  const override = yield* directoryOverride;
  const config = yield* ServerConfig.ServerConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const vcs = yield* VcsProcess.VcsProcess;
  const services = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
  const directory = path.resolve(Option.getOrElse(override, () => config.factoryDir));
  const lock = yield* Semaphore.make(1);
  const state = yield* SubscriptionRef.make<FactoryFilesState>({
    directory,
    definitions: EMPTY_FACTORY,
    problems: [],
  });
  const pathOf = (kind: FactoryKind) => path.join(directory, factoryFileName(kind));

  const readTexts = Effect.forEach(FACTORY_KINDS, (kind) =>
    fileSystem.readFileString(pathOf(kind)).pipe(
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.succeed(""),
      ),
      Effect.mapError((cause) => new FactoryWriteError({ stage: "read", cause })),
      Effect.map((text) => [kind, text] as const),
    ),
  ).pipe(Effect.map((texts) => Object.fromEntries(texts) as FactoryTexts));

  const take = Effect.fnUntraced(function* (next: ReturnType<typeof readFactory>) {
    const shown = yield* SubscriptionRef.get(state);
    const taken = {
      directory,
      definitions: next.problems.length === 0 ? next.definitions : shown.definitions,
      problems: next.problems,
    };
    if (!Equal.equals(taken, shown)) yield* SubscriptionRef.set(state, taken);
  });

  const reload = Effect.fn("FactoryFiles.reload")(function* () {
    yield* lock.withPermits(1)(Effect.flatMap(readTexts, (texts) => take(readFactory(texts))));
  });

  const git = (
    args: ReadonlyArray<string>,
    author: { readonly name: string; readonly email: string } = SERVER_IDENTITY,
    allowNonZeroExit = false,
  ) =>
    vcs
      .run({
        operation: "FactoryFiles.git",
        command: "git",
        // A hook or a signing prompt belongs to a person at a terminal, and nobody is at this one.
        args: ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgSign=false", ...args],
        cwd: directory,
        allowNonZeroExit,
        env: {
          GIT_AUTHOR_NAME: author.name,
          GIT_AUTHOR_EMAIL: author.email,
          GIT_COMMITTER_NAME: SERVER_IDENTITY.name,
          GIT_COMMITTER_EMAIL: SERVER_IDENTITY.email,
        },
      })
      .pipe(Effect.mapError((cause) => new FactoryWriteError({ stage: "commit", cause })));

  /** The T3 home may sit in a repository of something else, so its folder always gets its own. */
  const ensureRepository = Effect.fnUntraced(function* () {
    const exists = Option.isSome(override)
      ? (yield* git(["rev-parse", "--is-inside-work-tree"], undefined, true)).exitCode === 0
      : yield* fileSystem
          .exists(path.join(directory, ".git"))
          .pipe(Effect.mapError((cause) => new FactoryWriteError({ stage: "read", cause })));
    if (!exists) yield* git(["init", "--quiet"]);
  });

  /** Commit only `files`, whatever else the repository holds. */
  const commit = Effect.fnUntraced(function* (
    files: ReadonlyArray<string>,
    message: string,
    author?: { readonly name: string; readonly email: string },
  ) {
    if (files.length === 0) return;
    const status = yield* git(["status", "--porcelain", "--", ...files]);
    if (status.stdout.trim() === "") return;
    yield* git(["add", "--", ...files]);
    yield* git(["commit", "--quiet", "--only", `--message=${message}`, "--", ...files], author);
  });

  const writeText = (filePath: string, contents: string) =>
    writeFileStringAtomically({ filePath, contents }).pipe(
      Effect.mapError((cause) => new FactoryWriteError({ stage: "write", cause })),
      Effect.provide(services),
    );
  const write = (kind: FactoryKind, contents: string) => writeText(pathOf(kind), contents);

  /** They change with the server, so each version leaves its own. */
  const describeToEditors = Effect.fnUntraced(function* () {
    const stale = yield* Effect.filter(FACTORY_KINDS, (kind) =>
      fileSystem.readFileString(path.join(directory, editorSchemaPath(kind))).pipe(
        Effect.map((text) => text !== editorSchema(kind)),
        Effect.orElseSucceed(() => true),
      ),
    );
    yield* Effect.forEach(
      stale,
      (kind) => writeText(path.join(directory, editorSchemaPath(kind)), editorSchema(kind)),
      { discard: true },
    );
    yield* commit(stale.map(editorSchemaPath), EDITOR_SCHEMAS);
  });

  const putBack = Effect.fnUntraced(
    function* (kind: FactoryKind, contents: string) {
      if (contents === "") yield* fileSystem.remove(pathOf(kind), { force: true });
      else yield* write(kind, contents);
    },
    Effect.catchCause((cause) =>
      Effect.logWarning("Could not put a factory file back", Cause.pretty(cause)),
    ),
  );

  const edit = Effect.fn("FactoryFiles.edit")(
    function* (input: FactoryEditInput, author?: string) {
      const before = yield* readTexts;
      const read = readFactory(before);
      if (read.problems.length > 0) return yield* new FactoryInvalidError(read);

      const after: Record<FactoryKind, string> = { ...before };
      for (const { kind, id, before: seen, after: wanted } of input.changes) {
        const file = factoryFileName(kind);
        const entries: Readonly<Record<string, unknown>> = read.definitions[kind];
        if (!Equal.equals(Object.hasOwn(entries, id) ? entries[id] : null, seen)) {
          return yield* new FactoryConflictError({ file, id });
        }
        const edited = editEntry(after[kind], id, wanted);
        if (edited === null) {
          return yield* new FactoryInvalidError({
            problems: [{ file, message: `${id} can only be changed in the file itself` }],
          });
        }
        after[kind] =
          before[kind] === "" && after[kind] === "" ? editorLine(kind) + edited : edited;
      }
      const next = readFactory(after);
      if (next.problems.length > 0) return yield* new FactoryInvalidError(next);
      const changed = FACTORY_KINDS.filter((kind) => before[kind] !== after[kind]);
      if (changed.length === 0) return;

      yield* fileSystem
        .makeDirectory(directory, { recursive: true })
        .pipe(Effect.mapError((cause) => new FactoryWriteError({ stage: "write", cause })));
      yield* ensureRepository();
      // Committed apart, so undoing this change does not undo what somebody wrote by hand.
      yield* commit(
        FACTORY_KINDS.filter((kind) => before[kind] !== "").map(factoryFileName),
        OUTSIDE_EDITS,
      );
      yield* describeToEditors();
      yield* Effect.forEach(changed, (kind) => write(kind, after[kind]), { discard: true }).pipe(
        Effect.andThen(
          commit(
            changed.map(factoryFileName),
            input.summary,
            author === undefined ? undefined : { name: author, email: SERVER_IDENTITY.email },
          ),
        ),
        Effect.onError(() =>
          Effect.forEach(changed, (kind) => putBack(kind, before[kind]), { discard: true }),
        ),
      );
      yield* take(next);
    },
    lock.withPermits(1),
    Effect.uninterruptible,
  );

  const reloadOrWarn = reload().pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("Reading the factory files failed", Cause.pretty(cause)),
    ),
  );
  yield* reloadOrWarn;

  const watchFolder = Stream.unwrap(
    Effect.gen(function* () {
      const watching = yield* Deferred.make<void>();
      const onReady = () => Deferred.doneUnsafe(watching, Exit.void);
      return Stream.merge(
        fileSystem.watch(directory, { onReady }).pipe(Stream.as(undefined)),
        Stream.fromEffect(Deferred.await(watching)),
        { haltStrategy: "left" },
      );
    }),
  ).pipe(
    // Not there until the first agent is added. `watchDirectoryPath` opens it again when it is.
    Stream.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause) ? Stream.empty : Stream.make(undefined),
    ),
  );
  yield* watchDirectoryPath(directory, watchFolder, Effect.succeed(false)).pipe(
    Stream.debounce(RELOAD_SETTLE),
    Stream.runForEach(() => reloadOrWarn),
    Effect.forkScoped,
  );

  return FactoryFiles.of({
    current: SubscriptionRef.get(state),
    changes: SubscriptionRef.changes(state),
    edit,
  });
});

/**
 * The files in the `factory` folder of the T3 home, or wherever `T3CODE_FACTORY` points instead.
 */
export const layer = Layer.effect(FactoryFiles, make);
