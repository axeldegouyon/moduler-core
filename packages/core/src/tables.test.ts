import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "kysely";
import { expect, it } from "vitest";
import { openTestCore } from "./testing.js";

const FOLDER = import.meta.dirname;

interface Column {
  name: string;
  isNullable: boolean;
  /** Whether an insert may leave it out. */
  isOptional: boolean;
}

/** @param code Of the files of tables. @returns The columns of each interface, by its name. */
function interfacesOf(code: string): Map<string, Column[]> {
  const found = new Map<string, Column[]>();
  for (const [, name, body] of code.matchAll(/interface (\w+) \{\n(.*?)\n\}/gs)) {
    const fields = body!.replace(/\/\*\*.*?\*\//gs, "").matchAll(/^ {2}(\w+): (.*?);$/gms);
    const columns = [...fields].map(([, column, type]) => ({
      name: column!,
      isNullable: /\| null>?$/.test(type!) || type!.startsWith("NullableJson<"),
      isOptional: /\bDefault(Json)?</.test(type!) || type!.startsWith("Generated"),
    }));
    found.set(name!, columns);
  }
  return found;
}

it("describes the tables as the database has them", async () => {
  const files = readdirSync(FOLDER, { recursive: true, encoding: "utf8" }).filter((path) =>
    /(^|\/)tables\.ts$/.test(path),
  );
  const code = files.map((path) => readFileSync(join(FOLDER, path), "utf8")).join("\n");
  const interfaces = interfacesOf(code);
  const { core, close } = await openTestCore();
  const { rows } = await sql<Column & { table: string }>`
    select table_name as "table", column_name as name, is_nullable = 'YES' as "isNullable",
      column_default is not null or is_identity = 'YES' or is_generated = 'ALWAYS' as "isOptional"
    from information_schema.columns where table_schema = 'public'`.execute(core.db);
  await close();
  const problems: string[] = [];
  const all = Map.groupBy(rows, ({ table }) => table);
  const described = new Map(
    [...readFileSync(join(FOLDER, "tables.ts"), "utf8").matchAll(/^ {2}(\w+): (\w+);$/gm)].map(
      ([, table, name]) => [table!, name!] as const,
    ),
  );
  for (const [table, columns] of all) {
    // A day of the visits is described by the table that it belongs to.
    if (/^(schema_migration|browsing_event_\d)/.test(table)) continue;
    const known = interfaces.get(described.get(table) ?? "");
    if (!known) {
      problems.push(`${table}: not described`);
      continue;
    }
    for (const { name, isNullable, isOptional } of columns) {
      const field = known.find((one) => one.name === name);
      if (!field) problems.push(`${table}.${name}: not described`);
      else if (field.isNullable !== isNullable) problems.push(`${table}.${name}: null or not`);
      else if (!isNullable && field.isOptional !== isOptional) {
        problems.push(`${table}.${name}: with a default or not`);
      }
    }
    for (const { name } of known) {
      if (!columns.some((column) => column.name === name)) problems.push(`${table}.${name}: gone`);
    }
  }
  for (const table of described.keys()) if (!all.has(table)) problems.push(`${table}: gone`);
  expect(problems).toEqual([]);
});
