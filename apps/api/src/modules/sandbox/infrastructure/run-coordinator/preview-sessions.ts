import {
  sandboxPreviewSessionRecordSchema,
  type SandboxPreviewSessionRecord,
} from "@ngriffin_uk/polychat-schemas";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";

import { refuse, type DurableObjectRefusal } from "~/infrastructure/durable-objects/client";

const PREVIEW_SESSION_PREFIX = "preview-session:";
const MAX_ACTIVE_PREVIEW_SESSIONS = 16;

export type PreviewSessionResult =
  | { ok: true; session: SandboxPreviewSessionRecord }
  | DurableObjectRefusal;

function parseSession(raw: string | undefined): SandboxPreviewSessionRecord | null {
  const parsed = raw ? sandboxPreviewSessionRecordSchema.safeParse(safeParseJson(raw)) : null;

  return parsed?.success ? parsed.data : null;
}

function isActive(session: SandboxPreviewSessionRecord): boolean {
  return !session.revokedAt && Date.parse(session.expiresAt) > Date.now();
}

export class PreviewSessionStore {
  constructor(private readonly storage: DurableObjectStorage) {}

  private async save(session: SandboxPreviewSessionRecord): Promise<void> {
    await this.storage.put(
      `${PREVIEW_SESSION_PREFIX}${session.previewId}`,
      JSON.stringify(session),
    );
  }

  async read(previewId: string): Promise<SandboxPreviewSessionRecord | null> {
    return parseSession(await this.storage.get<string>(`${PREVIEW_SESSION_PREFIX}${previewId}`));
  }

  async create(session: SandboxPreviewSessionRecord): Promise<PreviewSessionResult> {
    if (await this.read(session.previewId)) {
      return refuse(409, "Preview session already exists");
    }

    const stored = await this.storage.list<string>({ prefix: PREVIEW_SESSION_PREFIX });
    let activeSessions = 0;

    for (const [key, raw] of stored) {
      const candidate = parseSession(raw);

      if (candidate && isActive(candidate)) {
        activeSessions += 1;
      } else {
        await this.storage.delete(key);
      }
    }

    if (activeSessions >= MAX_ACTIVE_PREVIEW_SESSIONS) {
      return refuse(429, "Preview session limit reached");
    }

    await this.save(session);

    return { ok: true, session };
  }

  async consume(previewId: string, bootstrapJti: string): Promise<PreviewSessionResult> {
    const session = await this.read(previewId);

    if (!session) {
      return refuse(404, "Preview session not found");
    }

    if (bootstrapJti !== session.bootstrapJti) {
      return refuse(401, "Preview bootstrap is invalid");
    }

    if (session.bootstrapConsumedAt) {
      return refuse(409, "Preview bootstrap was already used");
    }

    if (!isActive(session)) {
      return refuse(410, "Preview session expired");
    }

    const consumed = { ...session, bootstrapConsumedAt: new Date().toISOString() };

    await this.save(consumed);

    return { ok: true, session: consumed };
  }

  async revoke(previewId: string): Promise<void> {
    const session = await this.read(previewId);

    if (session && !session.revokedAt) {
      await this.save({ ...session, revokedAt: new Date().toISOString() });
    }
  }

  async revokeAll(serviceName?: string): Promise<void> {
    const stored = await this.storage.list<string>({ prefix: PREVIEW_SESSION_PREFIX });

    for (const raw of stored.values()) {
      const session = parseSession(raw);

      if (session && (!serviceName || session.serviceName === serviceName)) {
        await this.revoke(session.previewId);
      }
    }
  }
}
