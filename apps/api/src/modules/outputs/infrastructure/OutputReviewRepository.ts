import {
  councilReviewSeatSchema,
  type CouncilReview,
  type CouncilReviewSeat,
  type CouncilReviewVerdict,
} from "@ngriffin_uk/polychat-schemas";
import { and, desc, eq, ne } from "drizzle-orm";
import z from "zod/v4";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { outputReview, type OutputReviewRow } from "~/infrastructure/database/schema";
import { isSame } from "~/infrastructure/database/sql";

const seatsSchema = z.array(councilReviewSeatSchema).catch([]);
const dissentSchema = z.array(z.string()).catch([]);

function formatReview(row: OutputReviewRow): CouncilReview {
  return {
    id: row.id,
    outputId: row.output_id,
    outputRevision: row.output_revision,
    verdict: row.verdict,
    brief: row.brief,
    dissent: dissentSchema.parse(row.dissent),
    seats: seatsSchema.parse(row.seats),
    createdAt: row.created_at,
  };
}

export class OutputReviewRepository extends BaseRepository {
  public async create(input: {
    id: string;
    outputId: string;
    outputRevision: number;
    outputKind: string;
    reviewedByUserId: number;
    projectId: string | null;
    verdict: CouncilReviewVerdict;
    brief: string;
    dissent: readonly string[];
    seats: readonly CouncilReviewSeat[];
  }): Promise<void> {
    await this.database.insert(outputReview).values({
      id: input.id,
      output_id: input.outputId,
      output_revision: input.outputRevision,
      output_kind: input.outputKind,
      reviewed_by_user_id: input.reviewedByUserId,
      project_id: input.projectId,
      verdict: input.verdict,
      brief: input.brief,
      dissent: [...input.dissent],
      seats: [...input.seats],
    });
  }

  public async getById(id: string): Promise<CouncilReview | null> {
    const row = await this.database
      .select()
      .from(outputReview)
      .where(eq(outputReview.id, id))
      .get();

    return row ? formatReview(row) : null;
  }

  public async listForOutput(outputId: string, limit: number): Promise<CouncilReview[]> {
    const rows = await this.database
      .select()
      .from(outputReview)
      .where(eq(outputReview.output_id, outputId))
      .orderBy(desc(outputReview.created_at), desc(outputReview.id))
      .limit(limit);

    return rows.map(formatReview);
  }

  public async listRecentBriefsForKind(params: {
    userId: number;
    projectId: string | null;
    outputKind: string;
    excludeOutputId: string;
    limit: number;
  }): Promise<string[]> {
    const rows = await this.database
      .select({ brief: outputReview.brief })
      .from(outputReview)
      .where(
        and(
          eq(outputReview.reviewed_by_user_id, params.userId),
          eq(outputReview.output_kind, params.outputKind),
          ne(outputReview.output_id, params.excludeOutputId),
          isSame(outputReview.project_id, params.projectId),
        ),
      )
      .orderBy(desc(outputReview.created_at), desc(outputReview.id))
      .limit(params.limit);

    return rows.map((row) => row.brief);
  }
}
