import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";

import * as schema from "../src/infrastructure/database/schema.ts";

const migrationsDirectory = fileURLToPath(new URL("../migrations", import.meta.url));
const metaDirectory = path.join(migrationsDirectory, "meta");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function difference(left, right) {
  return left.filter((value) => !right.includes(value));
}

function checkJournal(tags, journalTags) {
  return [
    ...difference(tags, journalTags).map(
      (tag) => `${tag}.sql is missing from migrations/meta/_journal.json`,
    ),
    ...difference(journalTags, tags).map(
      (tag) => `migrations/meta/_journal.json lists ${tag}, which has no SQL file`,
    ),
  ];
}

async function checkSnapshot(latestTag, current) {
  const file = path.join(metaDirectory, `${latestTag.slice(0, 4)}_snapshot.json`);

  if (!fs.existsSync(file)) {
    return [`${latestTag}.sql has no snapshot in migrations/meta`];
  }

  const statements = await generateSQLiteMigration(readJson(file), current);

  return statements.map((statement) => `schema.ts has no migration for: ${statement}`);
}

function migrate(tags) {
  const database = new DatabaseSync(":memory:", { enableForeignKeyConstraints: false });

  for (const tag of tags) {
    database.exec(fs.readFileSync(path.join(migrationsDirectory, `${tag}.sql`), "utf8"));
  }

  return database;
}

function describeColumn(name, type, notNull) {
  return `${name} ${type.toLowerCase()}${notNull ? " not null" : ""}`;
}

function readMigratedTable(database, table) {
  const columns = database
    .prepare(`SELECT name, type, "notnull" AS required FROM pragma_table_xinfo(?)`)
    .all(table)
    .map((column) => describeColumn(column.name, column.type, column.required === 1));
  const indexes = database
    .prepare(`SELECT name, "unique" AS isUnique, origin FROM pragma_index_list(?)`)
    .all(table)
    .filter((index) => index.origin !== "pk")
    .map((index) =>
      index.origin === "u"
        ? `${table}_${database
            .prepare("SELECT name FROM pragma_index_info(?)")
            .all(index.name)
            .map((column) => column.name)
            .join("_")}_unique`
        : index.name,
    );

  return { columns, indexes };
}

function checkMigratedDatabase(database, current) {
  const migratedTables = database
    .prepare(
      `SELECT name FROM pragma_table_list
       WHERE schema = 'main' AND type = 'table' AND name NOT LIKE 'sqlite_%'`,
    )
    .all()
    .map((table) => table.name);
  const schemaTables = Object.keys(current.tables);
  const problems = [
    ...difference(migratedTables, schemaTables).map((table) => `schema.ts is missing ${table}`),
    ...difference(schemaTables, migratedTables).map((table) => `migrations never create ${table}`),
  ];

  for (const table of schemaTables.filter((name) => migratedTables.includes(name))) {
    const migrated = readMigratedTable(database, table);
    const expected = {
      columns: Object.values(current.tables[table].columns).map((column) =>
        describeColumn(column.name, column.type, column.notNull),
      ),
      indexes: Object.keys(current.tables[table].indexes),
    };

    for (const kind of ["columns", "indexes"]) {
      problems.push(
        ...difference(migrated[kind], expected[kind]).map(
          (value) => `schema.ts is missing ${table} ${kind}: ${value}`,
        ),
        ...difference(expected[kind], migrated[kind]).map(
          (value) => `migrations never create ${table} ${kind}: ${value}`,
        ),
      );
    }
  }

  return problems;
}

const tags = fs
  .readdirSync(migrationsDirectory)
  .filter((file) => file.endsWith(".sql"))
  .map((file) => path.basename(file, ".sql"))
  .sort();
const journalTags = readJson(path.join(metaDirectory, "_journal.json")).entries.map(
  (entry) => entry.tag,
);
const current = await generateSQLiteDrizzleJson(schema);
const problems = [
  ...checkJournal(tags, journalTags),
  ...(await checkSnapshot(tags.at(-1), current)),
  ...checkMigratedDatabase(migrate(tags), current),
];

if (problems.length > 0) {
  console.error(`Migrations have drifted from schema.ts:\n- ${problems.join("\n- ")}`);
  console.error(
    "Run `pnpm --filter @assistant/api db:generate` for schema changes, adding `--custom` for SQL that schema.ts cannot describe.",
  );
  process.exit(1);
}

console.log("Migrations match schema.ts.");
