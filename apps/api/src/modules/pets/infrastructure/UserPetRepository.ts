import type { PetOrigin } from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { and, eq, inArray, desc } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { userPet } from "~/infrastructure/database/schema";
import { precedes } from "~/infrastructure/database/sql";

export interface UserPetRecord {
  id: string;
  user_id: number;
  name: string;
  description: string | null;
  origin: PetOrigin;
  sheet_key: string;
  layout_id: string;
  prompt: string | null;
  created_at: string;
}

const columns = {
  id: userPet.id,
  user_id: userPet.user_id,
  name: userPet.name,
  description: userPet.description,
  origin: userPet.origin,
  sheet_key: userPet.sheet_key,
  layout_id: userPet.layout_id,
  prompt: userPet.prompt,
  created_at: userPet.created_at,
};

export interface CreateUserPetInput {
  userId: number;
  name: string;
  description?: string | null;
  origin: PetOrigin;
  sheetKey: string;
  layoutId: string;
  prompt?: string | null;
}

export class UserPetRepository extends BaseRepository {
  public async listUserPets(
    userId: number,
    limit: number,
    after?: string,
  ): Promise<UserPetRecord[]> {
    return this.database
      .select(columns)
      .from(userPet)
      .where(
        and(
          eq(userPet.user_id, userId),
          after
            ? precedes(
                [userPet.created_at, userPet.id],
                this.database
                  .select({ created_at: userPet.created_at, id: userPet.id })
                  .from(userPet)
                  .where(and(eq(userPet.id, after), eq(userPet.user_id, userId))),
              )
            : undefined,
        ),
      )
      .orderBy(desc(userPet.created_at), desc(userPet.id))
      .limit(limit);
  }

  public async listOwnedPetIds(userId: number, petIds: readonly string[]): Promise<Set<string>> {
    if (petIds.length === 0) {
      return new Set();
    }

    const records = await this.database
      .select({ id: userPet.id })
      .from(userPet)
      .where(and(eq(userPet.user_id, userId), inArray(userPet.id, petIds)));

    return new Set(records.map((record) => record.id));
  }

  public async getUserPet(userId: number, petId: string): Promise<UserPetRecord | null> {
    return (
      (await this.database
        .select(columns)
        .from(userPet)
        .where(and(eq(userPet.id, petId), eq(userPet.user_id, userId)))
        .get()) ?? null
    );
  }

  public async createUserPet(input: CreateUserPetInput): Promise<UserPetRecord> {
    const created = await this.database
      .insert(userPet)
      .values({
        id: generateId(),
        user_id: input.userId,
        name: input.name,
        description: input.description ?? null,
        origin: input.origin,
        sheet_key: input.sheetKey,
        layout_id: input.layoutId,
        prompt: input.prompt ?? null,
      })
      .returning(columns)
      .get();

    if (!created) {
      throw new AssistantError("Failed to create pet", ErrorType.INTERNAL_ERROR);
    }

    return created;
  }

  public async deleteUserPet(userId: number, petId: string): Promise<void> {
    await this.database
      .delete(userPet)
      .where(and(eq(userPet.id, petId), eq(userPet.user_id, userId)));
  }
}
