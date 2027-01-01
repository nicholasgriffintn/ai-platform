import { getTableColumns } from "drizzle-orm";

import { user } from "~/infrastructure/database/schema";
import { requiredColumn } from "~/infrastructure/database/sql";

export const userColumns = {
  ...getTableColumns(user),
  updated_at: requiredColumn(user.updated_at),
  message_count: requiredColumn(user.message_count),
};
