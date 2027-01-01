import type { RegisterMobilePushDevice } from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { and, desc, eq, getTableColumns, isNull, sql } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { delivery, notificationEndpoint } from "~/infrastructure/database/schema";
import {
  currentTimestamp,
  excluded,
  keepValue,
  requiredColumn,
} from "~/infrastructure/database/sql";

const mobilePushDeviceColumns = {
  ...getTableColumns(notificationEndpoint),
  token: requiredColumn(notificationEndpoint.token),
  environment: requiredColumn(notificationEndpoint.environment),
  app_bundle_id: requiredColumn(notificationEndpoint.app_bundle_id),
  last_registered_at: requiredColumn(notificationEndpoint.last_registered_at),
};

export interface MobilePushDeviceRecord {
  id: string;
  user_id: number;
  token: string;
  environment: "sandbox" | "production";
  app_bundle_id: string;
  last_registered_at: string;
  invalidated_at: string | null;
  created_at: string;
}

export class MobilePushRepository extends BaseRepository {
  async register(userId: number, input: RegisterMobilePushDevice): Promise<void> {
    await this.database
      .insert(notificationEndpoint)
      .values({
        id: generateId(),
        user_id: userId,
        token: input.token.toLowerCase(),
        environment: input.environment,
        app_bundle_id: input.appBundleId,
        last_registered_at: currentTimestamp,
        invalidated_at: null,
      })
      .onConflictDoUpdate({
        target: notificationEndpoint.token,
        targetWhere: sql`token IS NOT NULL`,
        set: {
          user_id: excluded(notificationEndpoint.user_id),
          environment: excluded(notificationEndpoint.environment),
          app_bundle_id: excluded(notificationEndpoint.app_bundle_id),
          last_registered_at: currentTimestamp,
          invalidated_at: null,
          updated_at: keepValue(notificationEndpoint.updated_at),
        },
      });
  }

  async unregister(userId: number, token: string): Promise<void> {
    await this.database
      .delete(notificationEndpoint)
      .where(
        and(
          eq(notificationEndpoint.platform, "ios"),
          eq(notificationEndpoint.user_id, userId),
          eq(notificationEndpoint.token, token.toLowerCase()),
        ),
      );
  }

  async listActiveForUser(userId: number): Promise<MobilePushDeviceRecord[]> {
    return this.database
      .select(mobilePushDeviceColumns)
      .from(notificationEndpoint)
      .where(
        and(
          eq(notificationEndpoint.platform, "ios"),
          eq(notificationEndpoint.user_id, userId),
          isNull(notificationEndpoint.invalidated_at),
        ),
      )
      .orderBy(desc(notificationEndpoint.last_registered_at));
  }

  async claimDelivery(deliveryId: string, deviceId: string): Promise<boolean> {
    const result = await this.database
      .insert(delivery)
      .values({ delivery_type: "mobile", id: deliveryId, device_id: deviceId, status: "sending" })
      .onConflictDoUpdate({
        target: [delivery.delivery_type, delivery.id],
        set: { status: "sending", error_code: null },
        setWhere: and(eq(delivery.delivery_type, "mobile"), eq(delivery.status, "failed")),
      });

    return Boolean(result.meta?.changes);
  }

  async finishDelivery(
    deliveryId: string,
    status: "sent" | "failed",
    errorCode?: string,
  ): Promise<void> {
    await this.database
      .update(delivery)
      .set({ status: status, error_code: errorCode ?? null })
      .where(and(eq(delivery.delivery_type, "mobile"), eq(delivery.id, deliveryId)));
  }

  async invalidateDevice(deviceId: string, userId?: number): Promise<void> {
    await this.database
      .update(notificationEndpoint)
      .set({
        invalidated_at: currentTimestamp,
        updated_at: keepValue(notificationEndpoint.updated_at),
      })
      .where(
        and(
          eq(notificationEndpoint.platform, "ios"),
          eq(notificationEndpoint.id, deviceId),
          userId === undefined ? undefined : eq(notificationEndpoint.user_id, userId),
        ),
      );
  }
}
