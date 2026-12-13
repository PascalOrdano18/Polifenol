// The factory's files as text: what they say, what is wrong with them, and how to change one
// entry while leaving a person's comments and every other line as they wrote them.
import {
  FACTORY_ENTRIES,
  FACTORY_KINDS,
  FactoryDefinitions,
  factoryFileName,
  type FactoryKind,
  type FactoryPlaceType,
  type FactoryProblem,
  type FactoryReference,
} from "@t3tools/contracts";
import * as Equal from "effect/Equal";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SchemaAST from "effect/SchemaAST";
import * as SchemaIssue from "effect/SchemaIssue";
import {
  type Document,
  isMap,
  isScalar,
  isSeq,
  LineCounter,
  type Pair,
  parseDocument,
  stringify,
  type YAMLMap,
} from "yaml";

/** The text of each file; one that does not exist is empty. */
export type FactoryTexts = Readonly<Record<FactoryKind, string>>;
type Entries = Readonly<Record<string, unknown>>;
type Path = ReadonlyArray<PropertyKey>;

const OPTIONS = { prettyErrors: false } as const;
// Long text stays on the line it was written on.
const STYLE = { lineWidth: 0 } as const;

const isRecord = (value: unknown): value is Entries =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const keyOf = (pair: Pair) => (isScalar(pair.key) ? pair.key.value : pair.key);
const startOf = (node: unknown) =>
  (node as { range?: [number, number, number] } | null)?.range?.[0];

/** The line `path` is on, or that of the closest thing around it when it is not there. */
const lineOf = (document: Document, lines: LineCounter, path: Path): number => {
  let node: unknown = document.contents;
  let offset = startOf(node) ?? 0;
  for (const segment of path) {
    if (isMap(node)) {
      const pair = node.items.find((candidate) => keyOf(candidate) === segment);
      if (pair === undefined) break;
      offset = startOf(pair.key) ?? offset;
      node = pair.value;
    } else if (isSeq(node)) {
      node = node.items[Number(segment)];
      offset = startOf(node) ?? offset;
    } else break;
  }
  return lines.linePos(offset).line;
};

const decoders = Object.fromEntries(
  FACTORY_KINDS.map((kind) => [
    kind,
    Schema.decodeUnknownResult(FactoryDefinitions.fields[kind] as Schema.Codec<Entries>, {
      onExcessProperty: "error",
      errors: "all",
    }),
  ]),
) as Record<FactoryKind, (value: unknown) => Result.Result<Entries, Schema.SchemaError>>;
const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1();

const said = (path: Path, message: string) =>
  path.length === 0 ? message : `${path.map(String).join(" > ")}: ${message}`;

interface ReadFile {
  readonly entries: Entries;
  readonly problems: ReadonlyArray<FactoryProblem>;
  readonly lineOf: (path: Path) => number;
}

const readFile = (kind: FactoryKind, text: string): ReadFile => {
  const file = factoryFileName(kind);
  const lines = new LineCounter();
  const document = parseDocument(text, { ...OPTIONS, lineCounter: lines });
  const at = (path: Path) => lineOf(document, lines, path);
  const broken = (problems: ReadonlyArray<FactoryProblem>) => ({
    entries: {},
    problems,
    lineOf: at,
  });
  if (document.errors.length > 0) {
    return broken(
      document.errors.map((error) => ({
        file,
        message: error.message,
        line: lines.linePos(error.pos[0]).line,
      })),
    );
  }
  let value: unknown;
  try {
    value = document.toJS() ?? {};
  } catch {
    // Aliases that expand without end, or that name nothing.
    return broken([{ file, message: "An alias in this file cannot be followed." }]);
  }
  const decoded = decoders[kind](value);
  if (Result.isSuccess(decoded)) return { entries: decoded.success, problems: [], lineOf: at };
  return broken(
    formatIssue(decoded.failure.issue).issues.map((issue) => {
      const path = (issue.path ?? []).map((segment) =>
        typeof segment === "object" ? segment.key : segment,
      );
      const message =
        issue.message !== "Expected no excess property"
          ? issue.message
          : path.length > 1
            ? "This is not a field here"
            : kind === "layout"
              ? "Expected team.<id>, agent.<id> or environment.<id>"
              : "An id takes lowercase letters, digits and dashes";
      return { file, message: said(path, message), line: at(path) };
    }),
  );
};

interface Reference {
  readonly to: FactoryReference;
  readonly value: string;
  readonly path: Path;
}

/** Every place in `value` that its schema says names something in another file. */
const referencesIn = (ast: SchemaAST.AST, value: unknown, path: Path): Array<Reference> => {
  if (value === undefined) return [];
  const to = SchemaAST.resolve(ast)?.factoryReference;
  if (to !== undefined) return [{ to, value: String(value), path }];
  if (SchemaAST.isObjects(ast) && isRecord(value)) {
    return [
      ...ast.propertySignatures.flatMap(({ name, type }) =>
        referencesIn(type, value[String(name)], [...path, name]),
      ),
      ...ast.indexSignatures.flatMap(({ type }) =>
        Object.entries(value).flatMap(([key, entry]) => referencesIn(type, entry, [...path, key])),
      ),
    ];
  }
  if (SchemaAST.isArrays(ast) && Array.isArray(value)) {
    const item = ast.rest[0];
    return item === undefined
      ? []
      : value.flatMap((entry, index) => referencesIn(item, entry, [...path, index]));
  }
  return [];
};

const permissionsOf = (definitions: FactoryDefinitions) =>
  Object.entries(definitions.services).flatMap(([service, { permissions }]) =>
    Object.keys(permissions ?? {}).map((permission) => `${service}.${permission}`),
  );

/** What the files say together, or everything that keeps them from holding together. */
export const readFactory = (
  texts: FactoryTexts,
): {
  readonly definitions: FactoryDefinitions;
  readonly problems: ReadonlyArray<FactoryProblem>;
} => {
  const files = Object.fromEntries(
    FACTORY_KINDS.map((kind) => [kind, readFile(kind, texts[kind])]),
  ) as Record<FactoryKind, ReadFile>;
  const definitions = Object.fromEntries(
    FACTORY_KINDS.map((kind) => [kind, files[kind].entries]),
  ) as FactoryDefinitions;
  const problems = FACTORY_KINDS.flatMap((kind) => files[kind].problems);
  // A file that could not be read has no entries, so everything that names one would be reported.
  if (problems.length > 0) return { definitions, problems };

  const problem = (kind: FactoryKind, path: Path, message: string): FactoryProblem => ({
    file: factoryFileName(kind),
    message: said(path, message),
    line: files[kind].lineOf(path),
  });
  const known: Record<FactoryReference, ReadonlySet<string>> = {
    people: new Set(Object.keys(definitions.people)),
    teams: new Set(Object.keys(definitions.teams)),
    environments: new Set(Object.keys(definitions.environments)),
    agents: new Set(Object.keys(definitions.agents)),
    permissions: new Set(permissionsOf(definitions)),
  };
  const dangling = FACTORY_KINDS.flatMap((kind) =>
    Object.entries(definitions[kind]).flatMap(([id, entry]) =>
      referencesIn(FACTORY_ENTRIES[kind].ast, entry, [id]).flatMap(({ to, value, path }) =>
        known[to].has(value)
          ? []
          : [
              problem(
                kind,
                path,
                to === "permissions"
                  ? `No service in services.yaml has the permission ${value}`
                  : `${value} is not in ${factoryFileName(to)}`,
              ),
            ],
      ),
    ),
  );
  const circular = Object.entries(definitions.flows).flatMap(([id, flow]) =>
    flow.from === flow.to ? [problem("flows", [id, "to"], "An arrow joins two agents")] : [],
  );
  /** The fields for one type of place, where the entry is not, or is not on, a place of that type. */
  const misplacedIn = (
    kind: "environments" | "agents",
    id: string,
    entry: Entries,
    type: FactoryPlaceType | undefined,
  ) =>
    FACTORY_ENTRIES[kind].ast.propertySignatures.flatMap(({ name, type: ast }) => {
      const field = String(name);
      const placeType = SchemaAST.resolve(ast)?.factoryPlaceType;
      const isFor = placeType === type;
      if (type === undefined || placeType === undefined || isFor === field in entry) return [];
      return isFor
        ? [
            problem(
              kind,
              [id],
              kind === "agents"
                ? `An agent on a ${type} place needs ${field}`
                : `A ${type} place needs ${field}`,
            ),
          ]
        : [problem(kind, [id, field], `This is only for ${placeType} places`)];
    });
  const mains = Object.entries(definitions.environments).filter(([, { main }]) => main === true);
  const unclear = mains.flatMap(([id, { type }], index) =>
    index > 0
      ? [problem("environments", [id, "main"], "Only one environment can be the main one")]
      : type === "t3"
        ? []
        : [problem("environments", [id, "main"], "The main environment is a t3 server")],
  );
  const { environments, agents } = definitions;
  const misplaced = [
    ...Object.entries(environments).flatMap(([id, entry]) =>
      misplacedIn("environments", id, entry, entry.type),
    ),
    ...Object.entries(agents).flatMap(([id, entry]) =>
      misplacedIn("agents", id, entry, environments[entry.runs_on]?.type),
    ),
  ];
  return { definitions, problems: [...dangling, ...circular, ...unclear, ...misplaced] };
};

/** Turn `before` into `after` inside `document`, touching only what differs. */
const rewrite = (document: Document, path: Array<unknown>, before: unknown, after: unknown) => {
  if (Equal.equals(before, after)) return;
  if (isRecord(before) && isRecord(after)) {
    for (const key of Object.keys(before)) if (!(key in after)) document.deleteIn([...path, key]);
    for (const [key, value] of Object.entries(after)) {
      if (key in before) rewrite(document, [...path, key], before[key], value);
      else document.setIn([...path, key], document.createNode(value));
    }
    return;
  }
  const list = document.getIn(path, true);
  if (Array.isArray(before) && Array.isArray(after) && isSeq(list)) {
    // Items that stay keep their comments: only what lies between the common ends is replaced.
    const shortest = Math.min(before.length, after.length);
    let head = 0;
    while (head < shortest && Equal.equals(before[head], after[head])) head += 1;
    let tail = 0;
    while (
      tail < shortest - head &&
      Equal.equals(before[before.length - 1 - tail], after[after.length - 1 - tail])
    ) {
      tail += 1;
    }
    if (before.length === after.length) {
      for (let index = head; index < before.length - tail; index += 1) {
        rewrite(document, [...path, index], before[index], after[index]);
      }
      return;
    }
    list.items.splice(
      head,
      before.length - tail - head,
      ...after.slice(head, after.length - tail).map((item) => document.createNode(item)),
    );
    return;
  }
  document.setIn(
    path,
    isRecord(after) || Array.isArray(after) ? document.createNode(after) : after,
  );
};

/** An entry whose fields are all short, such as a position, fits on one line. */
const isCompact = (entry: unknown) =>
  isRecord(entry) && Object.values(entry).every((value) => typeof value === "number");

const written = (id: string, entry: unknown) => {
  const document = parseDocument("", OPTIONS);
  document.contents = document.createNode({ [id]: entry }) as never;
  const value = document.getIn([id], true);
  if (isMap(value)) value.flow = isCompact(entry);
  return document.toString(STYLE);
};

const isBlank = (line: string) => line.trim() === "";
const isComment = (line: string) => line.startsWith("#");

/** Change the lines of one entry. Null when the file is not laid out one entry after another. */
const editLines = (
  text: string,
  contents: YAMLMap,
  id: string,
  before: unknown,
  after: unknown,
): string | null => {
  if (contents.flow) return null;
  const lines = text.split("\n");
  const starts: Array<number> = [];
  const counter = new LineCounter();
  parseDocument(text, { ...OPTIONS, lineCounter: counter });
  for (const pair of contents.items) {
    const position = counter.linePos(startOf(pair.key) ?? 0);
    if (position.col !== 1) return null;
    starts.push(position.line - 1);
  }
  const index = contents.items.findIndex((pair) => keyOf(pair) === id);
  const start = starts[index];
  if (start === undefined) return null;
  // Comments at the margin above the next entry are about that one.
  let end = starts[index + 1] ?? lines.length;
  while (end > start + 1 && (isBlank(lines[end - 1]!) || isComment(lines[end - 1]!))) end -= 1;

  if (after === null) {
    let from = start;
    // Those right above this one go with it, except at the top, where they are about the file.
    while (from > 0 && isComment(lines[from - 1]!)) from -= 1;
    if (from === 0) from = start;
    const rest = lines.slice(end);
    if (from === 0 || isBlank(lines[from - 1]!))
      while (rest[0] === "" && rest.length > 1) rest.shift();
    return [...lines.slice(0, from), ...rest].join("\n");
  }
  const entry = parseDocument(`${lines.slice(start, end).join("\n")}\n`, OPTIONS);
  if (entry.errors.length > 0) return null;
  rewrite(entry, [id], before, after);
  return [...lines.slice(0, start), entry.toString(STYLE).trimEnd(), ...lines.slice(end)].join(
    "\n",
  );
};

const append = (text: string, id: string, entry: unknown) => {
  const kept = text.trimEnd();
  if (kept === "") return written(id, entry);
  return `${kept}\n${isCompact(entry) ? "" : "\n"}${written(id, entry)}`;
};

const entriesOf = (text: string): Entries | null => {
  const document = parseDocument(text, OPTIONS);
  if (document.errors.length > 0) return null;
  const value: unknown = document.toJS() ?? {};
  return isRecord(value) ? value : null;
};

/**
 * `text` with the entry `id` set to `after`, or without it when that is null. Null when no edit
 * gives exactly that, as with an entry another one repeats through an alias.
 */
export const editEntry = (text: string, id: string, after: unknown): string | null => {
  const current = entriesOf(text);
  if (current === null) return null;
  const before = current[id] ?? null;
  if (Equal.equals(before, after)) return text;
  const { [id]: _replaced, ...others } = current;
  const wanted = after === null ? others : { ...others, [id]: after };
  const attempts = [
    () => {
      const { contents } = parseDocument(text, OPTIONS);
      if (before === null) return isMap(contents) && contents.flow ? null : append(text, id, after);
      return isMap(contents) ? editLines(text, contents, id, before, after) : null;
    },
    () => {
      const document = parseDocument(text, OPTIONS);
      if (after === null) document.deleteIn([id]);
      else document.setIn([id], document.createNode(after));
      return document.toString(STYLE);
    },
  ];
  for (const attempt of attempts) {
    try {
      const edited = attempt();
      if (edited !== null && Equal.equals(entriesOf(edited), wanted)) return edited;
    } catch {
      // An alias whose anchor the edit took away cannot be written; the next way may not need it.
    }
  }
  return null;
};

/** A file only the server writes: ids and their entries, below a line saying so. */
export const stringifyEntries = (heading: string, entries: Entries) =>
  `# ${heading}\n${Object.keys(entries).length === 0 ? "" : stringify(entries, STYLE)}`;

/** Beside the files, so an editor can offer fields and values without asking any server. */
export const editorSchemaPath = (kind: FactoryKind) => `.schemas/${kind}.json`;

/** What a file may say, in the form editors read. */
export const editorSchema = (kind: FactoryKind) => {
  const { schema, definitions } = Schema.toJsonSchemaDocument(FactoryDefinitions.fields[kind], {
    onExcessProperty: "error",
  });
  const document = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    ...schema,
    ...(Object.keys(definitions).length === 0 ? {} : { $defs: definitions }),
  };
  return `${JSON.stringify(document, null, 2)}\n`;
};

/** The first line of a file, which points editors at its schema. */
export const editorLine = (kind: FactoryKind) =>
  `# yaml-language-server: $schema=${editorSchemaPath(kind)}\n`;
