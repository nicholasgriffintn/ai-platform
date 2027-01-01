import type {
  ChannelInteractionMode,
  ChannelReactionLevel,
  InboundChannelId,
} from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { and, desc, eq } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { channelBinding, type ChannelBindingRow } from "~/infrastructure/database/schema";

import { channelAccess, channelAdminAccess } from "./channel-access";

export interface CreateChannelBindingRecord {
  channel: InboundChannelId;
  scopeType: "personal" | "project";
  scopeId: string;
  externalId: string;
  label?: string | null;
  teammateId?: string | null;
  interactionMode: ChannelInteractionMode;
  reactionLevel: ChannelReactionLevel;
  createdByUserId: number;
}

export class ChannelBindingRepository extends BaseRepository {
  public async create(record: CreateChannelBindingRecord): Promise<ChannelBindingRow | null> {
    const id = generateId();

    await this.database.insert(channelBinding).values({
      id,
      channel: record.channel,
      scope_type: record.scopeType,
      scope_id: record.scopeId,
      external_id: record.externalId,
      label: record.label ?? null,
      teammate_id: record.teammateId ?? null,
      interaction_mode: record.interactionMode,
      reaction_level: record.reactionLevel,
      created_by: record.createdByUserId,
    });

    return this.getById(id);
  }

  public async getById(id: string): Promise<ChannelBindingRow | null> {
    const row = await this.database
      .select()
      .from(channelBinding)
      .where(eq(channelBinding.id, id))
      .get();

    return row ?? null;
  }

  public async getByExternalId(
    channel: InboundChannelId,
    externalId: string,
  ): Promise<ChannelBindingRow | null> {
    const row = await this.database
      .select()
      .from(channelBinding)
      .where(
        and(
          eq(channelBinding.channel, channel),
          eq(channelBinding.external_id, externalId),
          eq(channelBinding.enabled, true),
        ),
      )
      .get();

    return row ?? null;
  }

  public async listForUser(userId: number): Promise<ChannelBindingRow[]> {
    return this.database
      .select()
      .from(channelBinding)
      .where(channelAccess(this.database, userId))
      .orderBy(desc(channelBinding.created_at));
  }

  public async delete(id: string, userId: number): Promise<void> {
    await this.database
      .delete(channelBinding)
      .where(and(eq(channelBinding.id, id), channelAdminAccess(this.database, userId)));
  }
}
