// Reads the form of an entry off its schema, so a field added there shows up here.
import { FACTORY_ENTRIES, type FactoryKind, type FactoryReference } from "@t3tools/contracts";
import * as SchemaAST from "effect/SchemaAST";

export type Field = { key: string; label: string; hint: string; optional: boolean } & (
  | { type: "text" | "boolean" }
  | { type: "choice"; options: string[] }
  | { type: "reference" | "references"; to: FactoryReference }
  | { type: "list" | "map"; fields: Field[] }
);

const sentence = (key: string) => (key[0]!.toUpperCase() + key.slice(1)).replaceAll("_", " ");

function typeOf(ast: SchemaAST.AST) {
  const to = SchemaAST.resolve(ast)?.factoryReference;
  if (to) return { type: "reference" as const, to };
  if (SchemaAST.isBoolean(ast)) return { type: "boolean" as const };
  if (SchemaAST.isUnion(ast))
    return {
      type: "choice" as const,
      options: ast.types.flatMap((type) => (SchemaAST.isLiteral(type) ? String(type.literal) : [])),
    };
  if (SchemaAST.isArrays(ast)) {
    const item = ast.rest[0]!;
    const named = SchemaAST.resolve(item)?.factoryReference;
    return named
      ? { type: "references" as const, to: named }
      : { type: "list" as const, fields: fieldsIn(item) };
  }
  if (SchemaAST.isObjects(ast) && ast.indexSignatures.length > 0)
    return { type: "map" as const, fields: fieldsIn(ast.indexSignatures[0]!.type) };
  return { type: "text" as const };
}

function fieldsIn(ast: SchemaAST.AST): Field[] {
  if (!SchemaAST.isObjects(ast)) return [];
  return ast.propertySignatures.map(({ name, type }) => ({
    key: String(name),
    label: sentence(String(name)),
    hint: String(SchemaAST.resolve(type)?.description ?? ""),
    optional: SchemaAST.isOptional(type),
    ...typeOf(type),
  }));
}

export const entryFields = Object.fromEntries(
  Object.entries(FACTORY_ENTRIES).map(([kind, schema]) => [kind, fieldsIn(schema.ast)]),
) as Record<FactoryKind, Field[]>;

/** What a person typed, without the fields they left empty. */
export function tidy(value: unknown): unknown {
  if (typeof value === "string") return value.trim() || undefined;
  if (Array.isArray(value)) {
    const items = value.map(tidy).filter((item) => item !== undefined);
    return items.length ? items : undefined;
  }
  if (value === null || typeof value !== "object") return value === false ? undefined : value;
  const entries = Object.entries(value)
    .map(([key, item]) => [key, tidy(item)] as const)
    .filter(([, item]) => item !== undefined);
  return entries.length ? Object.fromEntries(entries) : undefined;
}
