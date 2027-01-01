export function escapeSqlLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

export function splitMigrationStatements(migration: string): string[] {
  const separator = migration.includes("--> statement-breakpoint")
    ? "--> statement-breakpoint"
    : ";";

  return migration
    .split(separator)
    .map((statement) => statement.trim())
    .filter(Boolean);
}
