import {
  getTableColumns,
  type GetColumnData,
  type GetDecoderResult,
  type SQL,
  sql,
  type SQLWrapper,
} from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";

export const currentTimestamp = sql<string>`CURRENT_TIMESTAMP`;

export function excluded<TColumn extends SQLiteColumn>(
  column: TColumn,
): SQL<GetColumnData<TColumn>> {
  return sql<GetColumnData<TColumn>>`excluded.${sql.identifier(column.name)}`;
}

export function isSame(column: SQLWrapper, value: unknown): SQL {
  return sql`${column} IS ${value}`;
}

export function requiredColumn<TColumn extends SQLiteColumn>(
  column: TColumn,
): SQL.Aliased<GetDecoderResult<TColumn>> {
  return sql`${column}`.mapWith(column).as(column.name);
}

export function typedColumn<TValue>(column: SQLiteColumn): SQL.Aliased<TValue> {
  return sql<TValue>`${column}`.as(column.name);
}

export function keepValue<TColumn extends SQLiteColumn>(
  column: TColumn,
): SQL<GetColumnData<TColumn>> {
  return sql<GetColumnData<TColumn>>`${column}`;
}

export function precedes(columns: readonly SQLWrapper[], anchor: SQLWrapper): SQL {
  return sql`(${sql.join([...columns], sql`, `)}) < ${anchor}`;
}

export function follows(columns: readonly SQLWrapper[], anchor: SQLWrapper): SQL {
  return sql`(${sql.join([...columns], sql`, `)}) > ${anchor}`;
}

export function rawColumns<TName extends string>(
  table: Record<TName, SQLiteColumn>,
  names: readonly TName[],
): Record<string, SQL.Aliased<unknown>> {
  return Object.fromEntries(names.map((name) => [name, typedColumn<unknown>(table[name])]));
}

export function storedColumns(table: SQLiteTable): Record<string, SQL.Aliased<unknown>> {
  const columns = getTableColumns(table);

  return rawColumns(columns, Object.keys(columns));
}

export function isInList(column: SQLWrapper, values: readonly unknown[]): SQL {
  return sql`${column} IN (SELECT value FROM json_each(${JSON.stringify(values)}))`;
}
