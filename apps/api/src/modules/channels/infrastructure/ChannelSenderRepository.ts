import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { and, eq, exists, getTableColumns, isNull, or, sql } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import {
  authenticationToken,
  channelBinding,
  type ChannelBindingRow,
  channelSender,
  type ChannelSenderRow,
} from "~/infrastructure/database/schema";
import { currentTimestamp } from "~/infrastructure/database/sql";

import { channelAccess, channelAdminAccess } from "./channel-access";

const isUnexpiredToken = sql`julianday(${authenticationToken.expires_at}) > julianday('now')`;

function pairingToken(tokenHash: string) {
  return and(
    eq(authenticationToken.purpose, "channel_pairing"),
    eq(authenticationToken.token_hash, tokenHash),
  );
}

export class ChannelSenderRepository extends BaseRepository {
  async issueChallenge(
    bindingId: string,
    userId: number,
    tokenHash: string,
    expiresAt: string,
  ): Promise<boolean> {
    const binding = and(
      eq(channelBinding.id, bindingId),
      eq(channelBinding.enabled, true),
      channelAccess(this.database, userId),
    );
    const result = await this.database.run(sql`
      INSERT INTO ${authenticationToken} (purpose, token_hash, binding_id, user_id, expires_at)
      SELECT 'channel_pairing', ${tokenHash}, ${channelBinding.id}, ${userId}, ${expiresAt}
      FROM ${channelBinding} WHERE ${binding}
      ON CONFLICT(binding_id, user_id) WHERE purpose = 'channel_pairing'
      DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at`);

    return result.meta.changes === 1;
  }

  async consumeChallenge(
    bindingId: string,
    senderId: string,
    isDirect: boolean,
    tokenHash: string,
  ): Promise<ChannelSenderRow | null> {
    if (!isDirect) {
      return null;
    }

    const pairing = and(
      pairingToken(tokenHash),
      eq(channelBinding.id, bindingId),
      eq(channelBinding.enabled, true),
      isUnexpiredToken,
      channelAccess(this.database, authenticationToken.user_id),
    );
    const [paired] = await this.database.batch([
      this.database.run(sql`
        INSERT INTO ${channelSender} (id, binding_id, sender_id, user_id)
        SELECT ${generateId()}, ${channelBinding.id}, ${senderId}, ${authenticationToken.user_id}
        FROM ${authenticationToken}
        JOIN ${channelBinding} ON ${channelBinding.id} = ${authenticationToken.binding_id}
        WHERE ${pairing}
        ON CONFLICT(binding_id, sender_id)
        DO UPDATE SET revision = ${channelSender.revision} + 1, revoked_at = NULL
        WHERE ${channelSender.user_id} = excluded.user_id`),
      this.database
        .delete(authenticationToken)
        .where(and(pairingToken(tokenHash), sql`changes() = 1`)),
    ]);

    return paired.meta.changes === 1 ? this.getBySender(bindingId, senderId) : null;
  }

  async challengeBinding(tokenHash: string): Promise<ChannelBindingRow | null> {
    const row = await this.database
      .select(getTableColumns(channelBinding))
      .from(channelBinding)
      .innerJoin(authenticationToken, eq(authenticationToken.binding_id, channelBinding.id))
      .where(and(pairingToken(tokenHash), eq(channelBinding.enabled, true), isUnexpiredToken))
      .get();

    return row ?? null;
  }

  async discardChallenge(tokenHash: string): Promise<void> {
    await this.database.delete(authenticationToken).where(pairingToken(tokenHash));
  }

  async getBySender(bindingId: string, senderId: string): Promise<ChannelSenderRow | null> {
    const row = await this.database
      .select()
      .from(channelSender)
      .where(and(eq(channelSender.binding_id, bindingId), eq(channelSender.sender_id, senderId)))
      .get();

    return row ?? null;
  }

  async eligibleSender(
    bindingId: string,
    senderId: string,
    isDirect: boolean,
  ): Promise<ChannelSenderRow | null> {
    const row = await this.selectSenders()
      .where(
        and(
          eq(channelSender.binding_id, bindingId),
          eq(channelSender.sender_id, senderId),
          isNull(channelSender.revoked_at),
          eq(channelBinding.enabled, true),
          channelAccess(this.database, channelSender.user_id, {
            personalGuard: sql`${isDirect ? 1 : 0} = 1`,
          }),
        ),
      )
      .get();

    return row ?? null;
  }

  async validateMapping(
    bindingId: string,
    mappingId: string,
    revision: number,
    userId: number,
  ): Promise<ChannelSenderRow | null> {
    const row = await this.selectSenders()
      .where(
        and(
          eq(channelSender.binding_id, bindingId),
          eq(channelSender.id, mappingId),
          eq(channelSender.revision, revision),
          eq(channelSender.user_id, userId),
          isNull(channelSender.revoked_at),
          eq(channelBinding.enabled, true),
          channelAccess(this.database, userId),
        ),
      )
      .get();

    return row ?? null;
  }

  async list(bindingId: string, userId: number, canManage: boolean): Promise<ChannelSenderRow[]> {
    const ownSender = eq(channelSender.user_id, userId);

    return this.selectSenders()
      .where(
        and(
          eq(channelSender.binding_id, bindingId),
          channelAccess(this.database, userId),
          canManage ? or(ownSender, channelAdminAccess(this.database, userId)) : ownSender,
        ),
      )
      .orderBy(channelSender.created_at);
  }

  async revoke(
    bindingId: string,
    mappingId: string,
    revision: number,
    userId: number,
  ): Promise<boolean> {
    const accessibleBinding = this.database
      .select({ found: sql`1` })
      .from(channelBinding)
      .where(
        and(
          eq(channelBinding.id, channelSender.binding_id),
          channelAccess(this.database, userId),
          or(eq(channelSender.user_id, userId), channelAdminAccess(this.database, userId)),
        ),
      );
    const result = await this.database
      .update(channelSender)
      .set({ revoked_at: currentTimestamp, revision: sql`${channelSender.revision} + 1` })
      .where(
        and(
          eq(channelSender.binding_id, bindingId),
          eq(channelSender.id, mappingId),
          eq(channelSender.revision, revision),
          isNull(channelSender.revoked_at),
          exists(accessibleBinding),
        ),
      );

    return result.meta.changes === 1;
  }

  private selectSenders() {
    return this.database
      .select(getTableColumns(channelSender))
      .from(channelSender)
      .innerJoin(channelBinding, eq(channelBinding.id, channelSender.binding_id));
  }
}
